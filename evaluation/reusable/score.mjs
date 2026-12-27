// Vocabulary hits are diagnostic only. Human bilingual reviewers must judge semantic accuracy.
import { readFileSync } from 'node:fs'
const pairs = JSON.parse(readFileSync(new URL('./pairs.json', import.meta.url)))
const rows = readFileSync(process.argv[2] === '-' ? 0 : process.argv[2], 'utf8')
  .trim()
  .split('\n')
  .map((row) => JSON.parse(row))
const norm = (s) => s.normalize('NFD').replace(/[\p{M}ـ]/gu, '')
const hasTerm = (output, accept) =>
  accept.some((term) =>
    new RegExp(
      '(?:^|[^\\p{L}])(?:[وفبكل]?ال|[وفبكل]?|لل)' + norm(term) + '(?=$|[^\\p{L}])',
      'u',
    ).test(norm(output)),
  )
const plain = (r) =>
  r.finish === 'stop' && /[\u0621-\u064A]/u.test(r.output) && !/[{}\[\]`]/u.test(r.output)
const hit = (r, p, i) =>
  plain(r) &&
  hasTerm(r.output, p.variants[i].accept) &&
  !hasTerm(r.output, p.variants[1 - i].accept)
for (const kind of new Set(rows.map((row) => row.kind)))
  for (const language of ['en', 'fr', 'ja', 'all']) {
    const cases = pairs
      .filter((p) => language === 'all' || p.language === language)
      .map((p) => {
        const list = rows.filter((r) => r.id === p.id && r.kind === kind)
        return {
          p,
          eco: list.find((r) => r.side === -1),
          a: list.find((r) => r.side === 0),
          b: list.find((r) => r.side === 1),
        }
      })
      .filter(({ eco, a, b }) => eco && a && b)
    if (!cases.length) continue
    for (const mode of ['economy', 'balanced']) {
      const n = cases.length
      const current = cases.map(({ p, eco, a, b }) => ({
        p,
        out: mode === 'economy' ? [eco, eco] : [a, b],
      }))
      const both = current
        .filter(({ p, out }) => out.every((r, i) => hit(r, p, i)))
        .map(({ p }) => p.id)
      const data = current.flatMap(({ out }) => (mode === 'economy' ? [out[0]] : out))
      console.log(
        JSON.stringify({
          kind,
          language,
          mode,
          pairs: n,
          both,
          hits: current.reduce(
            (sum, { p, out }) => sum + out.filter((r, i) => hit(r, p, i)).length,
            0,
          ),
          valid: data.filter(plain).length,
          calls: data.length,
          empty: data.filter((r) => !r.output.trim()).length,
          truncated: data.filter((r) => r.finish !== 'stop').length,
          tokens: data.every(
            (r) => Number.isSafeInteger(r.usage?.prompt_tokens) && r.usage.prompt_tokens >= 0,
          )
            ? data.reduce((sum, r) => sum + r.usage.prompt_tokens, 0)
            : null,
          medianMs: data.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(data.length / 2)],
        }),
      )
    }
  }
