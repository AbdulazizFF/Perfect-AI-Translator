import { Problem } from '../core/problem'

export interface Policy {
  enabled: boolean
  days: number
}
export interface MemoryStatus extends Policy {
  count: number
  bytes: number
}
export type MemoryAction = { policy: Policy } | { clear: string }
export const alarm = 'translation-memory'
const day = 86400000
const cap = 100 * 1024 * 1024
const encoder = new TextEncoder()
const encode = (data: unknown) => encoder.encode(JSON.stringify(data))
interface Entry {
  id: string
  host: string
  created: number
  bytes: number
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
}
function valid(p: Policy) {
  return p && typeof p.enabled === 'boolean' && [1, 7, 30, 90].includes(p.days)
}
export async function policy(): Promise<Policy> {
  const { memory } = await chrome.storage.local.get('memory')
  return valid(memory as Policy) ? (memory as Policy) : { enabled: memory === undefined, days: 30 }
}
function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
async function database() {
  const open = indexedDB.open(alarm, 1)
  open.onupgradeneeded = () => {
    open.result.createObjectStore('keys')
    open.result.createObjectStore('entries', { keyPath: 'id' }).createIndex('created', 'created')
  }
  return result(open)
}
function locked<T>(fn: (db: IDBDatabase) => Promise<T>) {
  return navigator.locks.request(alarm, async () => {
    const db = await database()
    try {
      return await fn(db)
    } finally {
      db.close()
    }
  })
}
async function key(db: IDBDatabase, name: 'index' | 'device') {
  const saved = await result(db.transaction('keys').objectStore('keys').get(name))
  if (saved) return saved as CryptoKey
  const value =
    name === 'index'
      ? await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      : await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
          'encrypt',
          'decrypt',
        ])
  const tx = db.transaction('keys', 'readwrite')
  tx.objectStore('keys').put(value, name)
  await done(tx)
  return value
}
async function tag(secret: CryptoKey, data: unknown) {
  const bytes = await crypto.subtle.sign('HMAC', secret, encode(data))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

// Each mutation updates the size counter and evicts oldest entries in the same transaction.
async function mutate(db: IDBDatabase, p: Policy, entry?: Entry, clear?: string) {
  const host = clear ? await tag(await key(db, 'index'), ['host', clear]) : undefined
  const tx = db.transaction(['keys', 'entries'], 'readwrite')
  const keys = tx.objectStore('keys'),
    entries = tx.objectStore('entries')
  const cutoff = Date.now() - p.days * day
  if (!p.enabled || clear === '') {
    entries.clear()
    keys.clear()
  } else {
    const total = keys.get('bytes')
    const old = entry ? entries.get(entry.id) : undefined
    if (entry) entries.put(entry)
    const cursor = entries.index('created').openCursor()
    let bytes: number | undefined
    cursor.onsuccess = () => {
      bytes ??= (total.result ?? 0) + (entry?.bytes ?? 0) - (old?.result?.bytes ?? 0)
      const row = cursor.result
      if (row) {
        const value: Entry = row.value
        if (value.created <= cutoff || bytes > cap || value.host === host) {
          bytes -= value.bytes
          row.delete()
        } else if (!host) {
          keys.put(bytes, 'bytes')
          return
        }
        row.continue()
      } else keys.put(bytes, 'bytes')
    }
  }
  await done(tx)
}
export async function maintain(action?: MemoryAction): Promise<MemoryStatus> {
  return locked(async (db) => {
    const p = action && 'policy' in action ? action.policy : await policy()
    if (!valid(p)) throw new Problem('تحقق من مدة حفظ الترجمة.')
    const clear = action && 'clear' in action ? action.clear : undefined
    if (clear && new URL('https://' + clear).hostname !== clear)
      throw new Problem('أدخل اسم الموقع فقط.')
    if (action && 'policy' in action) await chrome.storage.local.set({ memory: p })
    await mutate(db, p, undefined, clear)
    if (!p.enabled) await chrome.alarms.clear(alarm)
    else if (!(await chrome.alarms.get(alarm)))
      await chrome.alarms.create(alarm, { periodInMinutes: 60 })
    const tx = db.transaction(['keys', 'entries'])
    const [count, bytes] = await Promise.all([
      result(tx.objectStore('entries').count()),
      result(tx.objectStore('keys').get('bytes')),
    ])
    return { ...p, count, bytes: bytes ?? 0 }
  })
}
export async function memoryFor(url: string, vaultKey?: CryptoKey) {
  return locked(async (db) => {
    if (!(await policy()).enabled) return
    const index = await key(db, 'index')
    const encryption = vaultKey ?? (await key(db, 'device'))
    const page = await tag(index, ['page', url])
    const host = await tag(index, ['host', new URL(url).hostname])
    function params({ id, created, iv }: Pick<Entry, 'id' | 'created' | 'iv'>) {
      return {
        name: 'AES-GCM',
        iv,
        additionalData: encode(['translation-memory-v1', host, id, created]),
      }
    }
    return {
      page,
      identify: (input: unknown) => tag(index, ['plan-v1', page, input]),
      async read(id: string) {
        const entry = await locked(async (db) => {
          const p = await policy()
          if (!p.enabled) return
          const value: Entry | undefined = await result(
            db.transaction('entries').objectStore('entries').get(id),
          )
          if (value && value.host === host && value.created > Date.now() - p.days * day)
            return value
        })
        if (!entry) return
        const data = await crypto.subtle.decrypt(params(entry), encryption, entry.ciphertext)
        return JSON.parse(new TextDecoder().decode(data)) as string[]
      },
      async write(id: string, rows: string[], signal: AbortSignal) {
        const meta = {
          id,
          host,
          created: Date.now(),
          iv: crypto.getRandomValues(new Uint8Array(12)),
        }
        const ciphertext = await crypto.subtle.encrypt(params(meta), encryption, encode(rows))
        await locked(async (db) => {
          const p = await policy()
          if (signal.aborted || !p.enabled) return
          await mutate(db, p, { ...meta, ciphertext, bytes: ciphertext.byteLength + 256 })
        })
      },
    }
  })
}
