import { Problem } from './problem.ts'

export type Scope = 'passage' | 'page' | 'selection'
export interface Reading {
  scope: Scope
  fast?: boolean
  source?: string
  target: string
}

export function languageTag(value: string) {
  try {
    if (typeof value === 'string' && value !== 'auto') return new Intl.Locale(value).toString()
  } catch {}
  throw new Problem('تحقق من وسم اللغة مثل ar أو en-US.')
}

export function detect(text: string, hint?: string | null) {
  let lang = ''
  if (hint) {
    try {
      lang = languageTag(hint)
    } catch {}
  }
  const letters = text.match(/\p{Letter}/gu)?.length ?? 0
  const dominant = (pattern: RegExp) => (text.match(pattern)?.length ?? 0) > letters / 2
  if (dominant(/\p{Script=Arabic}/gu)) return /^(fa|ur|ps|ar)\b/.test(lang) ? lang : 'ar'
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja'
  if (dominant(/\p{Script=Han}/gu)) return lang.startsWith('ja') ? lang : 'zh'
  if (dominant(/\p{Script=Hangul}/gu)) return 'ko'
  if (dominant(/\p{Script=Hebrew}/gu)) return 'he'
  if (dominant(/\p{Script=Latin}/gu)) {
    if (/\b(the|this|is|and|are|of|with|you|for|that|hello)\b/i.test(text)) return 'en'
    if (/\b(les|est|une|dans|des|pour|bonjour|avec)\b/i.test(text)) return 'fr'
    if (/\b(los|las|una|para|hola)\b/i.test(text)) return 'es'
    if (/^(ar|ja|zh|ko|he)\b/.test(lang)) return 'auto'
  }
  return lang || 'auto'
}

export function firstResult(start: number, now: number) {
  const elapsedMs = now - start
  return { elapsedMs, withinFiveMinutes: elapsedMs >= 0 && elapsedMs <= 300000 }
}

export const unknownOutcome = 'قد يكون الطلب احتُسب. لم نُعد إرساله.'
export const limit = 30
export class ProviderFailure extends Problem {}
export class TransientFailure extends ProviderFailure {
  constructor(readonly status: 429 | 503, readonly delay: number) {
    super(status === 503
      ? 'الخدمة غير متاحة مؤقتًا (HTTP 503). حاول لاحقًا.'
      : 'تجاوزت حدّ الطلبات مؤقتًا (HTTP 429). حاول لاحقًا.')
  }
}
export function retryDelay(raw: string | null, now = Date.now()) {
  if (!raw) return 1000
  if (/^\d+$/.test(raw)) return Number(raw) * 1000
  if (raw.endsWith(' GMT')) return Math.max(0, Date.parse(raw) - now)
  return NaN
}

export interface RetryWait {
  status: 429 | 503
  until: number
}

export async function retryTransient<T>(
  attempt: () => Promise<T>,
  signal: AbortSignal,
  waiting?: (wait?: RetryWait) => void,
) {
  for (let retries = 0; ; retries++) {
    signal.throwIfAborted()
    try {
      return await attempt()
    } catch (error) {
      if (!(error instanceof TransientFailure)) throw error
      if (retries >= (error.status === 503 ? 2 : 1)) throw error
      const delay = error.status === 503 ? Math.max(1000 * 2 ** retries, error.delay) : error.delay
      // Never shorten a long Retry-After or keep a dormant MV3 worker waiting indefinitely.
      if (!Number.isFinite(delay) || delay < 0 || delay > 20_000) throw error
      signal.throwIfAborted()
      waiting?.({ status: error.status, until: Date.now() + delay })
      try {
        await new Promise<void>((resolve, reject) => {
          const abort = () => {
            clearTimeout(timer)
            reject(signal.reason)
          }
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', abort)
            resolve()
          }, delay)
          signal.addEventListener('abort', abort, { once: true })
        })
      } finally {
        waiting?.()
      }
    }
  }
}
