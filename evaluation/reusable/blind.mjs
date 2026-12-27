// Keep the key private until reviewers finish.
import { randomInt } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const pairs = JSON.parse(readFileSync(new URL('./pairs.json', import.meta.url)))
const rows = readFileSync(process.argv[2], 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
const index = new Map(rows.map((row) => [[row.kind, row.id, row.side].join('/'), row.output]))
if (index.size !== rows.length) throw Error('Duplicate observations')
const kind = process.argv[3]
const cases = []
for (const { id, language, text, variants } of pairs) {
  for (const profile of ['economy', 'balanced']) {
    for (const [side, variant] of variants.entries()) {
      const output = index.get([kind, id, profile === 'economy' ? -1 : side].join('/'))
      if (typeof output !== 'string') throw Error('Expected full results for ' + kind)
      cases.push({
        key: { kind, id, side, profile },
        review: {
          language,
          text,
          title: variant.title,
          output,
          correct: null,
          omission: null,
          notes: '',
        },
      })
    }
  }
}
for (let i = cases.length - 1; i > 0; i--) {
  const j = randomInt(i + 1)
  const temp = cases[j]
  cases[j] = cases[i]
  cases[i] = temp
}
function serialize(field) {
  return cases.map((item, i) => JSON.stringify({ row: i + 1, ...item[field] })).join('\n') + '\n'
}
writeFileSync(process.argv[4], serialize('key'), { flag: 'wx', mode: 0o600 })
process.stdout.write(serialize('review'))
