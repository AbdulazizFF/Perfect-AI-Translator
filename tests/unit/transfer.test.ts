import { destination, initial, update, updateSite } from '../../src/core/config'
import { expect, test } from 'vitest'
import { maxBytes, portable, replacement } from '../../src/core/transfer'

test('only public settings leave the device, including rules, context and glossary', () => {
  const connection = { endpoint: 'https://example.org/v1', model: 'demo' }
  const user = { batchSize: 2, instructions: 'Keep names' }
  const hosts = {
    'docs.example.org': {
      blocked: true,
      preferences: { contextLimit: 75 },
      terms: [{ phrase: 'port', translation: 'منفذ', source: 'en', target: 'ar' }],
    },
  }
  const local = {
    version: 1 as const,
    connection: { ...connection, binding: 'private', token: 'dummy', session: 'private' },
    hosts,
    user,
    session: 'private',
  }
  expect(portable(local)).toEqual({ version: 1, connection, hosts, user })
  expect(local.connection.binding).toBe('private')
})

const connection = { endpoint: 'https://example.org/model', model: 'small' }
const current = {
  active: {
    ...initial.active,
    hosts: { private: { blocked: true } },
    connection: { ...connection, binding: 'private-binding' },
  },
  revision: 9,
}

test('rollback after an explicit reconnect keeps the union of blocks and no authorization', () => {
  const file = {
    ...initial.active,
    connection,
    user: { profile: 'deep', target: 'fr' },
    hosts: { private: { blocked: false }, another: { blocked: true } },
  }
  const snapshot = replacement(current, 9, JSON.stringify(file))
  expect(snapshot.needsApproval).toBe(true)
  expect(JSON.stringify(snapshot)).not.toContain('private-binding')
  expect(snapshot.active.hosts.private?.blocked).toBe(true)
  const changed = updateSite(snapshot, 10, 'other', { blocked: true })
  expect(changed.needsApproval).toBe(true)
  const connected = update(changed, 11, changed.active)
  delete connected.needsApproval
  connected.active.connection!.binding = 'reconnected'
  const back = replacement(connected, 12)
  expect(back.needsApproval).toBe(true)
  expect(back.active.user).toEqual({})
  expect(JSON.stringify(back)).not.toContain('binding')
  expect(back.active.hosts).toEqual({
    private: { blocked: true },
    another: { blocked: true },
    other: { blocked: true },
  })
  expect(() => replacement(back, 13)).toThrow()
  expect(() => replacement(back, 12, JSON.stringify(file))).toThrow()
})

test.each([
  ['{"version":1,', 'JSON'],
  ['{"version":1,"user":{},"hosts":{"abc":{},"a\\u0062c":{}}}', 'مكرر'],
  [' '.repeat(maxBytes + 1), 'ميبيبايت'],
  [JSON.stringify({ ...initial.active, version: '1' }), '/version'],
  [JSON.stringify({ ...initial.active, version: 2 }), '/version'],
  [JSON.stringify(current.active), '/connection'],
  [JSON.stringify({ ...initial.active, user: { target: 'bad tag' } }), '/user/target'],
  [JSON.stringify({ ...initial.active, user: { requestLimit: '1' } }), '/user/requestLimit'],
  [JSON.stringify({ ...initial.active, hosts: { a: { blocked: 0 } } }), '/hosts/a/blocked'],
  [
    JSON.stringify({
      ...initial.active,
      connection: { ...connection, endpoint: 'https://example.org/?key=private-binding' },
    }),
    '/connection/endpoint',
  ],
  [
    JSON.stringify({
      ...initial.active,
      connection: { ...connection, headers: { authorization: 'private-binding' } },
    }),
    '/connection',
  ],
  [
    JSON.stringify({
      ...initial.active,
      hosts: {
        site: {
          terms: Array(2).fill({ phrase: 'port', translation: 'منفذ', source: 'en', target: 'ar' }),
        },
      },
    }),
    '/hosts/site/terms/1',
  ],
])('rejects invalid transfer #%#', (input, path) => {
  const original = structuredClone(current)
  const action = () => replacement(current, 9, input)
  expect(action).toThrow(path)
  expect(action).not.toThrow('private-binding')
  expect(current).toEqual(original)
})

test.each(['*', '*.example.org', '%2a.example.org'])(
  'rejects wildcard authority %s before permission or import',
  (host) => {
    const endpoint = 'https://' + host + '/v1'
    const input = { ...initial.active, connection: { ...connection, endpoint } }
    expect.soft(() => destination(endpoint)).toThrow('/connection/endpoint')
    expect(() => replacement(current, 9, JSON.stringify(input))).toThrow('/connection/endpoint')
  },
)

test('rollback preserves disabled header definitions locally without authorization', () => {
  const headers = [{ name: 'X-Device', source: 'public' as const, enabled: false, value: 'local' }]
  const active = { ...initial.active, connection: { ...current.active.connection, headers } }
  expect(portable(active).connection).toEqual(connection)
  const imported = replacement({ active, revision: 9 }, 9, JSON.stringify(initial.active))
  expect(imported.previous?.connection).toEqual({ ...connection, headers })
  expect(replacement(imported, 10).active.connection).toEqual({ ...connection, headers })
})

test('pasted Go URLs tolerate surrounding clipboard marks but reject embedded breaks', () => {
  const endpoint = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
  const load = (value: string) => replacement(current, 9, JSON.stringify({
    ...initial.active, connection: { ...connection, endpoint: value },
  })).active.connection?.endpoint
  expect(load(' \u200fHTTPS://' + endpoint.slice(8) + '\n')).toBe(endpoint)
  expect(() => load(endpoint.replace('/go/', '/go/\n'))).toThrow('/connection/endpoint')
  expect(() => load('opencode.ai')).toThrow('https://')
})
