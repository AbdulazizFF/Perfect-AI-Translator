import { expect, test, vi, afterEach } from 'vitest'
import { Vault } from '../../src/platform/vault'
import { send } from '../../src/platform/transport'

const endpoint = 'https://localhost:4000/v1/chat?q=1'
const token = 'dummy-sample-key'
const password = 'this is a sample passphrase'
const create = (vault: Vault) => vault.prepare(endpoint, token, false, password, password)
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('confirmation, authenticated metadata and ciphertext fail closed, preserving the record', async () => {
  const vault = new Vault(() => {})
  await expect(vault.prepare(endpoint, token, false, password, 'other')).rejects.toThrow()
  const { record, binding } = await create(vault)
  expect(record.iterations).toBe(600000)
  expect(record.iv).toHaveLength(12)
  expect(JSON.stringify(record)).not.toContain(token)
  const before = structuredClone(record)
  for (const change of [
    { id: crypto.randomUUID() },
    { version: 2 },
    { iterations: 1 },
    { ciphertext: record.ciphertext.slice(1) },
  ]) {
    await expect(vault.unlock({ ...record, ...change } as typeof record, password)).rejects.toThrow()
  }
  await expect(vault.unlock(record, 'wrong')).rejects.toThrow()
  expect(record).toEqual(before)
  expect(vault.state(true)).toBe('locked')
  await vault.unlock(record, password)
  const connection = { endpoint, binding, model: 'demo' }
  expect(vault.access(connection)?.secrets(connection)).toEqual({ bearer: token })
  const replacement = await vault.prepare(endpoint, 'other', true)
  expect(replacement.record.iv).not.toEqual(record.iv)
  expect(replacement.record.salt).toEqual(record.salt)
  for (const other of [
    'http://localhost:4000/v1/chat?q=1',
    'https://localhost:4001/v1/chat?q=1',
    endpoint + '0',
    endpoint.replace('chat', 'other'),
  ])
    expect(() => vault.access({ ...connection, endpoint: other })).toThrow()
  expect(() => vault.access({ ...connection, binding: 'other' })).toThrow()
  vault.lock()
})

test('activity extends access, a sleeping clock expires on use, and old work stays canceled across unlock', async () => {
  vi.useFakeTimers()
  const vault = new Vault(() => {})
  const prepared = await create(vault)
  prepared.activate()
  const connection = { endpoint, binding: prepared.binding, model: 'demo' }
  const access = vault.access(connection)!
  vi.advanceTimersByTime(899999)
  vault.interact()
  vi.advanceTimersByTime(899999)
  access.check()
  vi.setSystemTime(Date.now() + 1)
  expect(() => access.check()).toThrow()
  expect(access.signal.aborted).toBe(true)
  expect(vault.access({ endpoint, model: 'demo' })).toBeUndefined()
  await vault.unlock(prepared.record, password)
  expect(() => access.check()).toThrow()
  vi.advanceTimersByTime(900000)
  expect(vault.state(true)).toBe('locked')
})

test('lock aborts in-flight fetch and blocks late responses even when fetch ignores the signal', async () => {
  const vault = new Vault(() => {})
  const prepared = await create(vault)
  prepared.activate()
  const connection = { endpoint, binding: prepared.binding, model: 'demo' }
  vi.stubGlobal('chrome', {
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({}) } },
  })
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    vault.lock()
    expect(init.signal?.aborted).toBe(true)
    return Response.json({ choices: [{ message: { content: 'late' } }] })
  })
  vi.stubGlobal('fetch', fetch)
  await expect(send(connection, undefined, undefined, vault.access(connection))).rejects.toThrow('مقفلة')
  await expect(send(connection)).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(1)
})
