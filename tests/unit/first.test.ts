import { test, expect } from 'vitest'
import { destination, initial, resolve, update } from '../../src/core/config'
import { plan } from '../../src/core/plan'
import { chat, decode } from '../../src/providers/openai-chat'

test('rules keep block above tab, host, user and defaults', () => {
  const { active } = update(initial, 0, {
    version: 1,
    user: { target: 'en' },
    hosts: {
      site: { blocked: true, preferences: { target: 'ar', profile: 'economy' } },
      open: { preferences: { target: 'ar' } },
    },
  })
  expect(resolve(active, 'site', { target: 'fr' })).toEqual({
    blocked: true,
    target: 'fr',
    profile: 'economy',
  })
  expect(resolve(active, 'open', { target: 'fr' }).target).toBe('fr')
  expect(resolve(active, 'open').target).toBe('ar')
  expect(resolve(active, 'elsewhere')).toEqual({ target: 'en', profile: 'balanced', blocked: false })
  expect(active.hosts.site?.preferences?.profile).toBe('economy')
})

test('rejects unknown versions, invalid fields and stale edits atomically', () => {
  const current = update(initial, 0, { ...initial.active, user: { target: 'en' } })
  for (const version of [2, '1'])
    expect(() => update(current, 1, { ...initial.active, version })).toThrow('/version')
  expect(() => update(current, 1, { ...initial.active, user: { profile: 'unknown' } })).toThrow(
    '/user/profile',
  )
  expect(() => update(current, 1, { ...initial.active, permissions: ['*'] })).toThrow()
  expect(() => update(current, 0, initial.active)).toThrow()
  expect(current).toEqual({
    revision: 1,
    active: { version: 1, user: { target: 'en' }, hosts: {} },
    previous: initial.active,
  })
})

test.each([
  'http://127.1',
  'http://0x7f000001',
  'http://127.0.0.01',
  'http://localhost.evil',
  'http://127.0.0.1:0',
  'http://localhost:65536',
  'http://local\\host',
  'http://192.168.1.1',
  'https://u:p@host',
  'https://host#',
  'https://host?api%5fkey=x',
  'http://[0:0:0:0:0:0:0:1]',
  'file:///tmp',
  ' http://localhost',
])('rejects %s', (raw) => {
  expect(() => destination(raw)).toThrow()
})
test.each(['http://localhost:8000/path', 'http://[::1]:8888/custom', 'https://example.org/route?v=1'])(
  'keeps %s',
  (raw) => {
    expect(destination(raw).endpoint).toBe(raw)
  },
)

test('unknown capacity preserves grapheme boundaries', () => {
  const segment = { text: 'x'.repeat(299) + '👨‍👦more', clues: ['a'.repeat(99) + 'émore'], language: 'en' }
  const sample = plan(segment, { target: 'ar', profile: 'balanced' })
  expect(sample.source).toBe('x'.repeat(299))
  expect(sample.context).toBe('a'.repeat(99))
  expect(Object.keys(chat('small', sample))).toEqual(['model', 'messages'])
})
test('paired synthetic evaluation changes only context', () => {
  const segment = {
    text: 'The port is blocked.',
    clues: ['Firewall rules', 'Check TCP.'],
    language: 'en',
  }
  const control = plan(segment, { target: 'ar', profile: 'economy' })
  expect(control.context).toBe('')
  const trial = plan(segment, { target: 'ar', profile: 'balanced' })
  expect(chat('small', trial)).toEqual(
    chat('small', { ...control, context: 'Firewall rules\nCheck TCP.' }),
  )
})
test('invalid provider choices leave no displayable result', () => {
  const one = { message: { content: 'text' } }
  for (const choices of [
    [],
    [one, one],
    [{ ...one, finish_reason: 'length' }],
    [{ message: { content: [] } }],
  ]) {
    expect(() => decode({ choices })).toThrow()
  }
})
