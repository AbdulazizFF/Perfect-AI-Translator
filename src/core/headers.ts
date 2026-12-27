import type { Connection } from './config'
import { Problem } from './problem'

export interface Header {
  name: string
  source: 'secret' | 'public' | 'sessionId'
  value?: string
  prefix?: string
  enabled?: boolean
  override?: boolean
}
const forbidden = new Set(
  'accept-charset accept-encoding access-control-request-headers access-control-request-method connection content-length cookie cookie2 date dnt expect host keep-alive origin permissions-policy referer set-cookie te trailer transfer-encoding upgrade user-agent via'.split(
    ' ',
  ),
)
const credentials = /auth|token|key|secret|credential|signature|password|session(?!-?id)/i
const automatic = /^(authorization|(?:x-)?(?:api[-_]?key|auth(?:[-_]token)?|access[-_]token))$/i
export function validValue(value: string) {
  return typeof value === 'string' && /^[!-~](?:[ -~]*[!-~])?$/.test(value)
}
export const secretKey = (name: string) => 'header:' + name.toLowerCase()
export function isManual(header: Header) {
  return (
    header.enabled !== false &&
    header.source === 'secret' &&
    header.override === true &&
    !/^(content-type|anthropic-version)$/i.test(header.name)
  )
}
export function validateHeaders({ headers = [], adapter }: Connection) {
  const seen = new Set<string>()
  for (const [i, row] of headers.entries()) {
    const name = row.name.toLowerCase()
    const fail = (message: string) => {
      throw new Problem(message + ' في /connection/headers/' + i)
    }
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(row.name)) fail('اسم ترويسة غير صالح')
    if (seen.has(name)) fail('اسم ترويسة مكرر')
    seen.add(name)
    if (forbidden.has(name) || /^(sec-|proxy-)/.test(name)) fail('يتحكم المتصفح بهذه الترويسة')
    if (row.source === 'public') {
      if (
        !validValue(row.value ?? '') ||
        credentials.test(name) ||
        /^(bearer |basic |sk-|eyJ)/i.test(row.value!)
      )
        fail('تحقق من النص العام، واجعل بيانات الاعتماد سرية')
    } else if (row.value !== undefined) fail('لا يُسمح بقيمة محفوظة لهذا النوع')
    if (row.prefix !== undefined && (row.source !== 'secret' || !/^[!-~][ -~]*$/.test(row.prefix)))
      fail('بادئة غير صالحة')
    if (
      /^(x-http-method|x-http-method-override|x-method-override)$/.test(name) &&
      (row.source !== 'public' ||
        row.value?.split(',').some((method) => /^(connect|trace|track)$/i.test(method.trim())))
    )
      fail('طريقة طلب محجوزة')
    if (automatic.test(name) && row.source !== 'secret') fail('المصادقة تتطلب سرًا')
    if (
      row.enabled !== false &&
      !row.override &&
      (automatic.test(name) ||
        name === 'content-type' ||
        (adapter === 'claude-messages' && name === 'anthropic-version'))
    )
      fail('أكّد استبدال الترويسة التلقائية')
  }
}
export function requestHeaders(
  connection: Connection,
  secrets: Record<string, string>,
  session: string,
) {
  validateHeaders(connection)
  const { headers = [], adapter } = connection
  const result = new Headers({ 'Content-Type': 'application/json' })
  const claude = adapter === 'claude-messages'
  if (claude) result.set('anthropic-version', '2023-06-01')
  if (secrets.bearer && !headers.some(isManual)) {
    if (claude) result.set('x-api-key', secrets.bearer)
    else result.set('Authorization', 'Bearer ' + secrets.bearer)
  }
  for (const row of headers) {
    if (row.enabled === false) continue
    const value =
      row.source === 'secret'
        ? secrets[secretKey(row.name)]
        : row.source === 'public'
          ? row.value
          : session
    if (!value || !validValue(value)) throw new Problem('أعد ربط الترويسات السرية دون فواصل أسطر.')
    result.set(row.name, (row.prefix ?? '') + value)
  }
  return result
}
