import { expect, test } from 'vitest'
import { initial, update, siteState, updateSite } from '../../src/core/config'
import { matchingTerms } from '../../src/core/terms'
import { chat } from '../../src/providers/openai-chat'

const term = { source: 'en', target: 'ar', phrase: 'port', translation: 'المنفذ' }
const save = (terms: unknown[], host = 'docs.example') =>
  update(initial, 0, { ...initial.active, hosts: { [host]: { terms } } })

test('host glossary round trips, with canonical languages and literal matching', () => {
  const saved = save([{ ...term, source: 'EN' }])
  const terms = saved.active.hosts['docs.example']!.terms!
  expect(terms).toEqual([term])
  expect(save(JSON.parse(JSON.stringify(terms)))).toEqual(saved)
  const sample = { source: 'The port.', context: '', language: 'en', target: 'ar' }
  const matches = matchingTerms(terms, sample)
  expect(matches).toEqual([{ phrase: 'port', translation: 'المنفذ' }])
  for (const override of [{ language: 'fr' }, { target: 'ja' }, { source: 'airport' }])
    expect(matchingTerms(terms, { ...sample, ...override })).toEqual([])
  const batch = { ...sample, source: 'Other', batch: ['Other', 'The port.'] }
  expect(matchingTerms(terms, batch)).toEqual(matches)
  for (const plan of [batch, sample]) {
    const [system, user] = chat('small', { ...plan, terms: matches }).messages
    expect(user!.content).toContain('المنفذ')
    expect(user!.content).not.toContain('docs.example')
    expect(system!.content).not.toContain('المنفذ')
  }
})
test.each([
  { ...term, phrase: ' ' },
  { ...term, translation: 4 },
  { ...term, translation: 'a\nb' },
  { ...term, source: 'auto' },
  { ...term, target: 'en' },
  { ...term, source: 'EN', translation: 'other' },
  { ...term, regex: true },
])('rejects invalid or conflicting rule %o', (invalid) => {
  expect(() => save([term, invalid])).toThrow('/hosts/docs.example/terms')
})
test.each(['*.example.org', 'docs.example:80', 'user@example.org', 'example.org/path', 'ABC', ''])(
  'requires canonical exact host %s',
  (host) => expect(() => save([term], host)).toThrow(),
)

test('site edits preserve glossary and sibling overrides, reset only the chosen layer', () => {
  const base = save([term])
  const host = 'docs.example'
  base.active.user.profile = 'deep'
  const custom = updateSite(base, 1, host, { profile: 'economy' })
  const blocked = updateSite(custom, 2, host, { blocked: true })
  expect(siteState(blocked.active, host).effective).toMatchObject({
    profile: 'economy',
    blocked: true,
  })
  expect(siteState(blocked.active, 'sub.docs.example').effective).toMatchObject({
    profile: 'deep',
    blocked: false,
  })
  expect(() => updateSite(blocked, 1, host, { blocked: false })).toThrow()
  const reset = updateSite(blocked, 3, host, { profile: null })
  expect(siteState(reset.active, host).effective).toMatchObject({ profile: 'deep', blocked: true })
  expect(updateSite(reset, 4, host, { blocked: false }).active).toEqual(base.active)
})
