import { readChatStream } from '../providers/stream'
import { requestHeaders } from '../core/headers'
import { destination, Problem, type Connection } from '../core/config'
import { requestBody, decodeResult } from '../providers/protocol'
import { ordered } from '../providers/openai-chat'
import type { Plan } from '../core/plan'
import type { Access } from './vault'

import { TransientFailure, ProviderFailure, retryDelay, unknownOutcome } from '../core/reader'
const revoked = new Set<string>()
const rebind = new Problem('تعذر الاتصال. راجع الوجهة وأعد ربط المفتاح من الإعدادات.')

export async function authorize(connection: Connection, access?: Access) {
  const { endpoint, origin } = destination(connection.endpoint)
  if (
    endpoint !== connection.endpoint ||
    !(await chrome.permissions.contains({ origins: [origin] }))
  ) {
    throw new Problem('لم يُمنح إذن الاتصال بهذه الوجهة. افتح الإعدادات واختبر الاتصال.')
  }
  if (connection.binding) {
    const key = 'revoked:' + connection.binding
    if (!access || (await chrome.storage.local.get(key))[key] || revoked.has(key)) throw rebind
    access.secrets(connection)
  }
}

export async function send(
  connection: Connection,
  segment?: Plan,
  signal?: AbortSignal,
  access?: Access,
  session: string = crypto.randomUUID(),
) {
  await authorize(connection, access)
  const streaming =
    (connection.adapter ?? 'openai-chat') === 'openai-chat' &&
    connection.endpoint === 'https://opencode.ai/inference/go/openai/v1/chat/completions' &&
    /^deepseek-v4/i.test(connection.model)
  const timeout = AbortSignal.timeout(streaming ? 100_000 : 25_000)
  const signals = [timeout]
  const waiting = new AbortController()
  signals.push(waiting.signal)
  if (signal) signals.push(signal)
  if (access) signals.push(access.signal)
  const combined = AbortSignal.any(signals)
  const secrets = access?.secrets(connection)
  if (connection.binding && (!secrets || revoked.has('revoked:' + connection.binding))) throw rebind
  const headers = requestHeaders(connection, secrets ?? {}, session)
  let timer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  try {
    if (streaming) timer = setTimeout(() => waiting.abort(), 25_000)
    combined.throwIfAborted()
    const response = await fetch(connection.endpoint, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'manual',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers,
      body: JSON.stringify({
        ...requestBody(connection, segment),
        ...(streaming && { stream: true }),
      }),
      signal: combined,
    })
    clearTimeout(timer)
    if (
      response.type === 'opaqueredirect' ||
      (response.status >= 300 && response.status < 400) ||
      (connection.binding && [401, 403].includes(response.status))
    ) {
      if (connection.binding) {
        const key = 'revoked:' + connection.binding
        revoked.add(key)
        await chrome.storage.local.set({ [key]: true })
        if (response.status === 401)
          throw new Problem('رفضت الخدمة الاعتماد (HTTP 401). تحقق من المفتاح وصيغة المصادقة وأعد الربط.')
        if (response.status === 403)
          throw new Problem('منعت الخدمة الوصول (HTTP 403). راجع صلاحيات النموذج وسياسة الخدمة وأعد الربط.')
        throw rebind
      }
      throw new Problem('تعذر الاتصال بسبب تحويل. راجع العنوان.')
    }
    if (response.status === 429 || response.status === 503)
      throw new TransientFailure(response.status, retryDelay(response.headers.get('Retry-After')))
    if (response.status === 401)
      throw new Problem('رفضت الخدمة الاعتماد (HTTP 401). راجع المفتاح وصيغة المصادقة.')
    if (response.status === 403)
      throw new Problem('منعت الخدمة الوصول (HTTP 403). راجع صلاحيات النموذج وسياسة الخدمة.')
    if (response.status === 404)
      throw new Problem('لم تجد الخدمة المسار أو النموذج (HTTP 404). راجع العنوان ومعرّف النموذج.')
    if (response.status === 504)
      throw new ProviderFailure('انتهت مهلة بوابة الخدمة (HTTP 504). ' + unknownOutcome)
    if (!response.ok)
      throw new Problem('رفضت الخدمة الطلب (HTTP ' + response.status + '). راجع العنوان والنموذج.')
    // Chrome can suspend an idle worker while an already-open stream is read.
    if (streaming)
      heartbeat = setInterval(() => {
        void chrome.storage.session.get('startedAt').catch(() => {})
      }, 20_000)
    const body = response.headers.get('content-type')?.includes('text/event-stream')
      ? await readChatStream(response)
      : await response.json()
    const translation = decodeResult(connection.adapter, body, !!segment?.batch)
    const rows = segment?.batch ? ordered(translation, segment.batch.length) : [translation]
    const tokens = body?.usage?.prompt_tokens ?? body?.usage?.input_tokens
    combined.throwIfAborted()
    access?.check()
    if (
      secrets &&
      Object.values(secrets).some((secret) => rows.some((row) => row.includes(secret)))
    )
      throw new Problem('حُجب الرد لحماية المفتاح.')
    return {
      translation,
      rows,
      tokens: Number.isSafeInteger(tokens) && tokens >= 0 ? (tokens as number) : null,
    }
  } catch (error) {
    access?.check()
    if (error instanceof Problem) throw error
    const reason = waiting.signal.aborted
      ? 'لم تبدأ الخدمة بالرد خلال 25 ثانية.'
      : timeout.aborted
        ? streaming
          ? 'لم يكتمل الرد خلال 100 ثانية.'
          : 'انتهت مهلة 25 ثانية.'
        : error instanceof SyntaxError
          ? 'وصل رد غير صالح بصيغة JSON.'
          : 'تعذر إكمال الاتصال بالخدمة. تحقق من الشبكة وإذن المضيف.'
    throw new ProviderFailure(reason + ' ' + unknownOutcome)
  } finally {
    clearTimeout(timer)
    clearInterval(heartbeat)
  }
}
