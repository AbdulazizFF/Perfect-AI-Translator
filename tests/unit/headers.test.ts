import { expect, test } from 'vitest'
import { initial, validateConfig } from '../../src/core/config'
import { portable, replacement } from '../../src/core/transfer'
import { requestHeaders } from '../../src/core/headers'

const endpoint = 'https://example.org/v1'
const secret = {
  name: 'Authorization',
  source: 'secret',
  prefix: 'Bearer ',
  override: true,
} as const
const session = { name: 'x-opencode-session', source: 'sessionId' } as const
const literal = { name: 'x-locale', source: 'public', value: 'ar' } as const
const disabled = { ...literal, name: 'x-off', enabled: false }
const connection = {
  endpoint,
  adapter: 'claude-messages' as const,
  model: 'free/model',
  headers: [secret, session, literal, disabled],
}
const active = { ...initial.active, connection }
test('manual credentials explicitly replace defaults, disabled rows and secrets never travel', () => {
  const headers = requestHeaders(
    connection,
    { 'header:authorization': 'demo', bearer: 'wrong' },
    'session1',
  )
  expect(Object.fromEntries(headers)).toEqual({
    'content-type': 'application/json',
    'anthropic-version': '2023-06-01',
    authorization: 'Bearer demo',
    'x-locale': 'ar',
    'x-opencode-session': 'session1',
  })
  const config = portable({ ...active, connection: { ...connection, binding: 'private' } })
  expect(config.connection?.headers).toEqual([secret, session, literal])
  const restored = replacement({ active, revision: 0 }, 0, JSON.stringify(config))
  expect(restored.needsApproval).toBe(true)
  expect(() => requestHeaders(restored.active.connection!, {}, 'session2')).toThrow()
  expect(restored.active.connection?.binding).toBeUndefined()
})
test.each([
  { ...literal, name: 'X-LOCALE' },
  { ...literal, name: 'host' },
  { ...literal, name: 'Content-type' },
  { ...literal, name: 'x-api-key' },
  { ...literal, name: 'Sec-Example' },
  { ...literal, name: 'proxy-auth' },
  { ...literal, name: 'Cookie' },
  { ...literal, name: 'x-bad\n' },
  { ...literal, name: 'x-header', value: 'a\rb' },
  { ...secret, value: 'private' },
  { ...secret, override: false },
  { ...secret, name: 'X-Access-Token', override: false },
  { ...literal, name: 'X-HTTP-Method-Override', value: 'TRACE' },
  { ...secret, prefix: 'abc\n' },
  { ...session, value: 'private' },
  { ...session, enabled: 'false' },
])('rejects unsafe header #%#', (bad) => {
  const read = () =>
    validateConfig({ ...active, connection: { ...connection, headers: [literal, bad] } })
  expect(read).toThrow('/connection/headers/1')
  expect(read).not.toThrow('private')
})
