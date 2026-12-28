import { Problem } from '../core/config'
import { firstResult, limit } from '../core/reader'

export class PageLimit extends Problem {}

interface Attempt {
  id: string
  profile: string
  tokens: number | null
  pending: boolean
}
interface Ledger {
  attempts: Attempt[]
  warning?: string
}
export async function ledger(documentId: string): Promise<Ledger> {
  const key = 'reader:' + documentId
  return ((await chrome.storage.session.get(key))[key] as Ledger) ?? { attempts: [] }
}

function edit(documentId: string, change: (record: Ledger) => void) {
  const key = 'reader:' + documentId
  return navigator.locks.request(key, async () => {
    const record = await ledger(documentId)
    change(record)
    await chrome.storage.session.set({ [key]: record })
  })
}

export async function reserve(
  documentId: string,
  profile: string,
  signal: AbortSignal,
  maximum: number = limit,
  approvedOffset = 0,
) {
  const id = crypto.randomUUID()
  await edit(documentId, (record) => {
    signal.throwIfAborted()
    if (record.attempts.length >= approvedOffset + Math.min(limit, maximum))
      throw new PageLimit('وصلت إلى حد الصفحة (' + maximum + ' محاولة).')
    delete record.warning
    record.attempts.push({ id, profile, pending: true, tokens: null })
  })
  return (tokens: number | null, warning?: string) =>
    edit(documentId, (record) => {
      const attempt = record.attempts.find((entry) => entry.id === id)!
      attempt.pending = false
      attempt.tokens = tokens
      if (warning) record.warning = warning
    })
}

export async function recordResult() {
  const now = Date.now()
  await navigator.locks.request('journey', async () => {
    const data = await chrome.storage.session.get(['startedAt', 'firstResult'])
    if (typeof data.startedAt === 'number' && !data.firstResult)
      await chrome.storage.session.set({ firstResult: firstResult(data.startedAt, now) })
  })
}

// The extension has one active connection. Include all tabs and connection probes.
let slot = 0
export function withSlot<T>(task: () => Promise<T>, signal?: AbortSignal) {
  return navigator.locks.request('network:' + (slot++ % 2), { signal }, task)
}
