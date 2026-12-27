import { test, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { plan } from '../../src/core/plan'
import { chat } from '../../src/providers/openai-chat'
test('all 60 synthetic pairs preserve source and change only the topic', () => {
  const pairs = JSON.parse(readFileSync('evaluation/reusable/pairs.json', 'utf8'))
  for (const language of ['en', 'fr', 'ja']) {
    expect(pairs.filter((row: { language: string }) => row.language === language)).toHaveLength(20)
  }
  for (const { text, language, variants } of pairs) {
    expect(variants).toHaveLength(2)
    expect(variants[0].title).not.toEqual(variants[1].title)
    for (const { title } of variants)
      for (const profile of ['economy', 'balanced'] as const) {
        const input = chat(
          'tiny',
          plan({ text, language, clues: [title] }, { target: 'ar', profile }),
        ).messages[1]?.content
        expect(input).toBe(
          (profile === 'economy' ? '' : 'Topic: ' + title + '\n') + 'Text: ' + text,
        )
      }
  }
})
test('missing usage stays unknown and truncated replies are counted', () => {
  const input = [-1, 0, 1]
    .map((side) =>
      JSON.stringify({
        id: 'en01',
        kind: 'compact',
        side,
        output: side === 1 ? '' : 'منفذ',
        finish: side === 1 ? 'length' : 'stop',
        usage: side === 1 ? undefined : { prompt_tokens: 100 },
        ms: 1,
      }),
    )
    .join('\n')
  const scores = execFileSync(process.execPath, ['evaluation/reusable/score.mjs', '-'], {
    input,
    encoding: 'utf8',
  })
  const rows = scores
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(rows[0].tokens).toBe(100)
  expect(rows[1]).toMatchObject({ tokens: null, empty: 1, truncated: 1 })
})
