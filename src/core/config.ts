import { validateHeaders, type Header } from './headers'
import { validateTerms, type Term } from './terms'
import { Problem } from './problem'
import { languageTag } from './reader'
import validate from '../contracts/generated.cjs'

export interface Connection {
  adapter?: 'openai-chat' | 'claude-messages' | 'openai-responses'
  endpoint: string
  model: string
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  headers?: Header[]
  binding?: string
}
export interface Preferences {
  target: string
  profile: 'economy' | 'balanced' | 'deep'
  inputLimit?: number
  sourceLimit?: number
  contextLimit?: number
  requestLimit?: number
  batchSize?: number
  instructions?: string
}
export interface Config {
  version: 1
  connection?: Connection
  user: Partial<Preferences>
  hosts: Record<string, { terms?: Term[]; blocked?: boolean; preferences?: Partial<Preferences> }>
}
export interface Snapshot {
  active: Config
  revision: number
  previous?: Config
  canRollback?: boolean
  needsApproval?: boolean
  headerOnly?: boolean
}
export const initial: Snapshot = { active: { version: 1, user: {}, hosts: {} }, revision: 0 }

export function resolve(config: Config, host: string, tab: Partial<Preferences> = {}) {
  const rule = Object.hasOwn(config.hosts, host) ? config.hosts[host] : undefined
  const preferences: Preferences = {
    target: 'ar',
    profile: 'balanced',
    ...config.user,
    ...rule?.preferences,
    ...tab,
  }
  return { ...preferences, blocked: rule?.blocked === true }
}

export function siteState(config: Config, host: string) {
  const rule = Object.hasOwn(config.hosts, host) ? config.hosts[host] : undefined
  const profile = rule?.preferences?.profile
  return {
    profile,
    effective: resolve(config, host),
    source: profile ? 'قاعدة الموقع' : config.user.profile ? 'تفضيلات المستخدم' : 'النمط الافتراضي',
  }
}

export function updateSite(
  current: Snapshot,
  revision: number,
  host: string,
  change: { blocked: boolean } | { profile: Preferences['profile'] | null },
) {
  const hosts = { ...current.active.hosts }
  const rule = Object.hasOwn(hosts, host) ? { ...hosts[host] } : {}
  if ('blocked' in change) {
    if (change.blocked) rule.blocked = true
    else delete rule.blocked
  } else {
    const preferences = { ...rule.preferences }
    if (change.profile === null) delete preferences.profile
    else preferences.profile = change.profile
    if (Object.keys(preferences).length) rule.preferences = preferences
    else delete rule.preferences
  }
  if (!Object.keys(rule).length) delete hosts[host]
  else Object.defineProperty(hosts, host, { value: rule, enumerable: true })
  return update(current, revision, { ...current.active, hosts })
}

export { Problem }

// Normalize only the edges of pasted input. Transport and binding checks stay exact.
export function pastedEndpoint(value: string) {
  const edge = /[\s\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/u
  let start = 0
  let end = value.length
  while (start < end && edge.test(value[start]!)) start++
  while (end > start && edge.test(value[end - 1]!)) end--
  return value.slice(start, end).replace(/^https?:\/\//i, scheme => scheme.toLowerCase())
}

export function destination(raw: string) {
  const invalid = new Problem(
    'تحقق من /connection/endpoint واستخدم HTTPS خارج هذا الجهاز. لا تضع أسرارًا في العنوان.',
  )
  if (/[\s\\#\u0000-\u001f\u007f]/u.test(raw) || !URL.canParse(raw)) throw invalid
  const url = new URL(raw)
  if (url.hostname.includes('*')) throw invalid
  const authority = /^https?:\/\/([^/?]+)/.exec(raw)?.[1]
  if (!authority || authority.includes('@') || authority.endsWith(':') || url.port === '0')
    throw invalid
  if (
    url.protocol === 'http:' &&
    !/^(localhost|127\.0\.0\.1|\[::1\])(:[1-9]\d{0,4})?$/.test(authority)
  )
    throw invalid
  for (const [key, value] of url.searchParams) {
    if (
      !/^[\w.-]+$/.test(key) ||
      /key|auth|token|secret|pass|signature|credential|^sig$/i.test(key) ||
      /^(bearer |sk-|eyJ)/i.test(value)
    )
      throw invalid
  }
  return { endpoint: url.href, origin: url.protocol + '//' + url.hostname + '/*' }
}

// Validate the release schema before processing any local authorization state.
export function validateConfig(input: unknown): Config {
  const connection = (input as Config | null)?.connection
  if (typeof connection?.endpoint === 'string' && !Array.isArray(input) && !Array.isArray(connection)) {
    input = { ...(input as Config), connection: { ...connection, endpoint: pastedEndpoint(connection.endpoint) } }
  }
  if (!validate(input)) {
    const error = (validate as import('ajv').ValidateFunction).errors?.[0]
    if (error?.instancePath === '/connection/endpoint')
      throw new Problem('أدخل عنوان الطلب الكامل في /connection/endpoint بدءًا من https:// وليس مفتاح الخدمة.')
    const cause =
      error?.keyword === 'additionalProperties'
        ? 'حقل غير معروف'
        : error?.keyword === 'required'
          ? 'حقل مطلوب مفقود'
          : error?.instancePath === '/version'
            ? 'الإصدار غير مدعوم'
            : 'قيمة غير صالحة'
    const path = error?.instancePath || '/'
    const missing = error?.keyword === 'required' ? error.params.missingProperty : ''
    throw new Problem(cause + ' في ' + path + (missing ? (path === '/' ? '' : '/') + missing : ''))
  }
  const active = structuredClone(input) as Config
  function normalize(prefs: Partial<Preferences> | undefined, path: string) {
    if (prefs?.target === undefined) return
    try {
      prefs.target = languageTag(prefs.target)
    } catch {
      throw new Problem('وسم لغة غير صالح في ' + path + '/target')
    }
  }
  normalize(active.user, '/user')
  for (const [host, rule] of Object.entries(active.hosts)) {
    validateTerms(host, rule.terms ?? [])
    normalize(rule.preferences, '/hosts/' + host + '/preferences')
  }
  if (active.connection) validateHeaders(active.connection)
  if (active.connection)
    active.connection.endpoint = destination(active.connection.endpoint).endpoint
  return active
}

export function update(current: Snapshot, revision: number, input: unknown): Snapshot {
  if (current.revision !== revision) throw new Problem('تغيّرت الإعدادات. أعد فتح النافذة.')
  // Only an existing grant for this exact destination may survive an ordinary settings edit.
  const saved = current.active.connection
  const connection = (input as Config | null)?.connection
  const keep =
    saved?.binding &&
    connection?.binding === saved.binding &&
    connection.endpoint === saved.endpoint &&
    (connection.adapter ?? 'openai-chat') === (saved.adapter ?? 'openai-chat')
  if (keep) {
    const copy = { ...connection }
    delete copy.binding
    input = { ...(input as Config), connection: copy }
  }
  const active = validateConfig(input)
  if (keep) active.connection!.binding = saved.binding
  return {
    ...current,
    active,
    previous: current.canRollback ? current.previous : current.active,
    revision: revision + 1,
  }
}
