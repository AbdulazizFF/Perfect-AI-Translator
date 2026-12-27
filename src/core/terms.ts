import type { Plan } from './plan'
import { languageTag } from './reader.ts'
import { Problem } from './problem.ts'

export interface Term {
  source: string
  target: string
  phrase: string
  translation: string
}
export type Match = Pick<Term, 'phrase' | 'translation'>

export function validateTerms(host: string, terms: Term[]) {
  const path = '/hosts/' + host
  if (
    !host ||
    host.includes('*') ||
    !URL.canParse('https://' + host) ||
    new URL('https://' + host).hostname !== host
  )
    throw new Problem('تحقق من اسم المضيف في /hosts')
  const keys = new Set<string>()
  for (const [i, term] of terms.entries()) {
    const invalid = new Problem('مصطلح غير صالح أو مكرر في ' + path + '/terms/' + i)
    try {
      term.source = languageTag(term.source)
      term.target = languageTag(term.target)
    } catch {
      throw invalid
    }
    const key = JSON.stringify([term.source, term.target, term.phrase])
    if (term.source === term.target || keys.has(key)) throw invalid
    keys.add(key)
  }
}

// Compute boundaries on each whole paragraph. Chunk edges are not word boundaries.
export function termSpans(terms: Term[], language: string, target: string, texts: string[]) {
  const scoped = terms.filter((t) => t.source === language && t.target === target)
  const spans: { start: number; end: number; match: Match }[] = []
  if (!scoped.length) return spans
  const words = new Intl.Segmenter(language, { granularity: 'word' })
  for (const text of texts) {
    const boundaries = new Set([text.length])
    for (const { index } of words.segment(text)) boundaries.add(index)
    for (const { phrase, translation } of scoped) {
      for (let start = text.indexOf(phrase); start >= 0; start = text.indexOf(phrase, start + 1)) {
        const end = start + phrase.length
        if (boundaries.has(start) && boundaries.has(end))
          spans.push({ start, end, match: { phrase, translation } })
      }
    }
  }
  return spans
}

export function matchesIn(spans: ReturnType<typeof termSpans>, from = 0, to = Infinity): Match[] {
  const found = new Map<string, Match>()
  for (const { start, end, match } of spans)
    if (start >= from && end <= to) found.set(match.phrase, match)
  return [...found.values()]
}

export function matchingTerms(
  terms: Term[],
  { language, target, source, batch }: Pick<Plan, 'language' | 'target' | 'source' | 'batch'>,
): Match[] {
  return matchesIn(termSpans(terms, language, target, batch ?? [source]))
}

export function formatTerms(terms?: Match[]) {
  return terms?.map((item) => item.phrase + ' → ' + item.translation).join('\n') ?? ''
}
