import { deviceKey } from './device-key'
import { validValue } from '../core/headers'
import { Problem, type Connection } from '../core/config'

interface Metadata {
  version: 1
  id: string
  salt: number[]
  iterations: number
}
export interface Envelope extends Metadata {
  iv: number[]
  ciphertext: number[]
}
interface Contents {
  adapter?: Connection['adapter']
  binding: string
  endpoint: string
  secrets: Record<string, string>
}
interface Session {
  local: boolean
  metadata: Metadata
  key: CryptoKey
  contents: Contents
}
const bytes = new TextEncoder()
const iterations = 600_000
function validBytes(input: number[], length: number) {
  return (
    Array.isArray(input) &&
    input.length === length &&
    input.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
}
const random = (length: number) => Array.from(crypto.getRandomValues(new Uint8Array(length)))
const locked = new Problem('الخزنة مقفلة. افتح الخزنة ثم أعد المعاينة.')
const rebind = new Problem('أعد ربط المفتاح بالوجهة الكاملة من الإعدادات.')

async function derive(metadata: Metadata, password: string, exportable = false) {
  const material = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: new Uint8Array(metadata.salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    exportable,
    ['encrypt', 'decrypt'],
  )
}

function parameters(metadata: Metadata, iv: number[]) {
  return {
    name: 'AES-GCM',
    iv: new Uint8Array(iv),
    additionalData: bytes.encode(JSON.stringify(metadata)),
  }
}

export type VaultState = 'empty' | 'locked' | 'open' | 'local'
export interface Access {
  signal: AbortSignal
  check(): void
  secrets(connection: Connection): Record<string, string>
}

// Only explicit unlock consent allows a derived key in trusted browser-session memory.
const sessionKey = 'vaultSessionKey'
export class Vault {
  private session?: Session
  private remembered = false
  private lifetime = new AbortController()
  private deadline = 0
  private timer?: ReturnType<typeof setTimeout>

  constructor(private onLock: () => void) {}

  lock() {
    clearTimeout(this.timer)
    if (this.remembered) void chrome.storage.session.remove(sessionKey)
    this.remembered = false
    this.session = undefined
    this.deadline = 0
    this.lifetime.abort()
    this.lifetime = new AbortController()
    this.onLock()
  }

  private expire() {
    if (this.deadline && Date.now() >= this.deadline) this.lock()
  }

  interact() {
    this.expire()
    if (!this.session || this.session.local || this.remembered) return
    clearTimeout(this.timer)
    this.deadline = Date.now() + 900_000
    this.timer = setTimeout(() => this.lock(), 900_000)
  }

  state(exists: boolean): VaultState {
    this.expire()
    return this.session?.local ? 'local' : this.session ? 'open' : exists ? 'locked' : 'empty'
  }

  private guard(signal = this.lifetime.signal) {
    this.expire()
    if (signal.aborted) throw locked
  }

  // Capture before queueing behind another settings operation.
  checkpoint() {
    const { signal } = this.lifetime
    return () => this.guard(signal)
  }

  async resume(record?: Envelope) {
    if (record) {
      const key = await deviceKey(record.id).catch(() => undefined)
      if (key) {
        await this.open(record, '', false, undefined, key).catch(() => {})
        return
      }
    }
    const saved = (await chrome.storage.session.get(sessionKey))[sessionKey] as
      { id: string; key: number[] } | undefined
    if (!saved) return
    try {
      if (!record || saved.id !== record.id || !validBytes(saved.key, 32)) throw locked
      await this.open(record, '', true, saved.key)
    } catch {
      await chrome.storage.session.remove(sessionKey)
    }
  }

  unlock(record: Envelope, password: string, remember = false, local = false) {
    return this.open(record, password, remember && !local, undefined, undefined, local)
  }

  private async open(
    record: Envelope,
    password: string,
    remember: boolean,
    saved?: number[],
    device?: CryptoKey,
    persist = false,
  ) {
    const { signal } = this.lifetime
    let session: Session
    try {
      const { version, id, salt, iterations: cost, iv, ciphertext } = record
      if (
        version !== 1 ||
        cost !== iterations ||
        !validBytes(salt, 16) ||
        !validBytes(iv, 12) ||
        !validBytes(ciphertext, ciphertext.length)
      )
        throw locked
      const metadata: Metadata = { version, id, salt, iterations: cost }
      const key =
        device ??
        (saved
          ? await crypto.subtle.importKey('raw', new Uint8Array(saved), 'AES-GCM', false, [
              'encrypt',
              'decrypt',
            ])
          : await derive(metadata, password, remember))
      const data = await crypto.subtle.decrypt(
        parameters(metadata, iv),
        key,
        new Uint8Array(ciphertext),
      )
      session = {
        local: !!device || persist,
        metadata,
        key,
        contents: JSON.parse(new TextDecoder().decode(data)),
      }
    } catch {
      throw new Problem('تعذر فتح الخزنة. راجع عبارة المرور وأعد المحاولة. لم تتغير بياناتك.')
    }
    this.guard(signal)
    if (persist) {
      await deviceKey(record.id, session.key)
      this.guard(signal)
    }
    if (remember && !saved) {
      const key = Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', session.key)))
      this.guard(signal)
      this.remembered = true
      await chrome.storage.session.set({ [sessionKey]: { id: record.id, key } })
      this.guard(signal)
    }
    clearTimeout(this.timer)
    this.deadline = 0
    this.remembered = remember
    this.session = session
    this.interact()
  }

  private accessFor(contents: Contents): Access {
    const { signal } = this.lifetime
    const check = () => this.guard(signal)
    return {
      signal,
      check,
      secrets(connection) {
        check()
        if (
          (connection.adapter ?? 'openai-chat') !== (contents.adapter ?? 'openai-chat') ||
          connection.binding !== contents.binding ||
          connection.endpoint !== contents.endpoint
        )
          throw rebind
        return contents.secrets
      },
    }
  }

  memoryKey() {
    this.guard()
    if (!this.session) throw locked
    return this.session.key
  }

  access(connection: Connection) {
    if (!connection.binding) return undefined
    this.guard()
    if (!this.session) throw locked
    const access = this.accessFor(this.session.contents)
    access.secrets(connection)
    return access
  }

  // Stage a replacement. Activate it only after a successful probe and atomic config + vault write.
  async prepare(
    endpoint: string,
    token: string | Record<string, string>,
    exists: boolean,
    password?: string,
    confirmation?: string,
    adapter?: Connection['adapter'],
    binding: string = crypto.randomUUID(),
    local = false,
  ) {
    this.guard()
    const { signal } = this.lifetime
    const secrets = typeof token === 'string' ? { bearer: token } : token
    if (
      !Object.keys(secrets).length ||
      Object.values(secrets).some((value) => !validValue(value)) ||
      (secrets.bearer && secrets.bearer.includes(' '))
    )
      throw new Problem('أدخل مفتاحًا صالحًا دون مسافات أو أسطر.')
    const current = this.session
    if (exists && !current) throw locked
    if (!current && !local && (!password?.trim() || password !== confirmation))
      throw new Problem('أدخل عبارة مرور وأكّدها بالعبارة نفسها.')
    const metadata: Metadata = current?.metadata ?? {
      version: 1,
      id: crypto.randomUUID(),
      salt: random(16),
      iterations,
    }
    const device = current?.local ?? local
    const key =
      current?.key ??
      (device
        ? await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
            'encrypt',
            'decrypt',
          ])
        : await derive(metadata, password!))
    this.guard(signal)
    const contents = { binding, endpoint, adapter, secrets }
    const iv = random(12)
    const data = await crypto.subtle.encrypt(
      parameters(metadata, iv),
      key,
      bytes.encode(JSON.stringify(contents)),
    )
    this.guard(signal)
    const record: Envelope = { ...metadata, iv, ciphertext: Array.from(new Uint8Array(data)) }
    return {
      record,
      binding: contents.binding,
      access: this.accessFor(contents),
      persist: async () => {
        this.guard(signal)
        if (!current && device) await deviceKey(metadata.id, key)
        this.guard(signal)
      },
      activate: () => {
        this.guard(signal)
        this.lock()
        this.session = { local: device, metadata, key, contents }
        this.interact()
      },
    }
  }
}
