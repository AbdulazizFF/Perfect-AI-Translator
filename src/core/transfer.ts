import { Problem, validateConfig, type Snapshot, type Config, type Connection } from './config'

// Only public connection fields cross the device boundary. Never serialize a snapshot.
function publicConnection({ endpoint, model, adapter, headers, reasoningEffort }: Connection) {
  const rows = headers
    ?.filter((row) => row.enabled !== false)
    .map(({ name, source, prefix, value, override }) => ({
      name,
      source,
      ...(override && { override }),
      ...(source === 'public' && { value }),
      ...(source === 'secret' && prefix && { prefix }),
    }))
  return {
    endpoint,
    model,
    ...(adapter && { adapter }),
    ...(reasoningEffort && { reasoningEffort }),
    ...(rows?.length && { headers: rows }),
  }
}

export function portable({ version, connection, hosts, user }: Config): Config {
  return validateConfig({
    version,
    ...(connection && { connection: publicConnection(connection) }),
    hosts,
    user,
  })
}

// A local rollback retains disabled rows, but must never revive a vault grant.
function unbound(config: Config) {
  const copy = structuredClone(config)
  if (copy.connection) delete copy.connection.binding
  return validateConfig(copy)
}

export const maxBytes = 4 * 1024 * 1024
export const oversized = new Problem('يتجاوز الملف حد النقل البالغ ٤ ميبيبايت.')

function parse(text: string) {
  if (new TextEncoder().encode(text).length > maxBytes) throw oversized
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch (error) {
    const offset = error instanceof SyntaxError && /position (\d+)/.exec(error.message)?.[1]
    throw new Problem('صيغة JSON غير صالحة' + (offset ? ' عند الموضع ' + offset : ' في /'))
  }
  // JSON.parse silently keeps the final value of duplicate keys. Scan only valid JSON,
  // skipping quoted values and decoding escapes before comparing member names.
  const scopes: Set<string>[] = []
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    const token = match[0]
    if (token === '{') {
      if (scopes.length >= 16) throw new Problem('تداخل زائد عند الموضع ' + match.index)
      scopes.push(new Set())
    } else if (token === '}') scopes.pop()
    else if (/^\s*:/.test(text.slice(match.index + token.length))) {
      const names = scopes.at(-1)!
      const name = JSON.parse(token)
      if (names.has(name)) throw new Problem('حقل مكرر عند الموضع ' + match.index)
      names.add(name)
    }
  }
  return validateConfig(input)
}

// Both preview and the single writer compute the same replacement from the same revision.
export function replacement(current: Snapshot, revision: number, text?: string): Snapshot {
  if (revision !== current.revision) throw new Problem('تغيّرت الإعدادات. أعد المعاينة.')
  const rollback = text === undefined
  const active = rollback
    ? current.canRollback && current.previous && unbound(current.previous)
    : parse(text)
  if (!active) throw new Problem('لا توجد نسخة سابقة للتراجع.')
  for (const [host, rule] of Object.entries(current.active.hosts)) {
    if (!rule.blocked) continue
    const incoming = Object.hasOwn(active.hosts, host) ? active.hosts[host] : undefined
    Object.defineProperty(active.hosts, host, {
      value: { ...incoming, blocked: true },
      enumerable: true,
      configurable: true,
      writable: true,
    })
  }
  return {
    revision: revision + 1,
    active,
    previous: unbound(current.active),
    canRollback: !rollback,
    needsApproval: !!active.connection,
  }
}
