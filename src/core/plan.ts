import { matchesIn, termSpans, type Match, type Term } from './terms.ts'
import { Problem } from './problem.ts'
import type { Preferences } from './config'

export interface Segment {
  text: string
  article?: boolean
  clues: string[]
  distant?: string[]
  following?: string[]
  language: string
  manual?: boolean
}
export interface Plan {
  source: string
  context: string
  language: string
  manual?: boolean
  target: string
  instructions?: string
  batch?: string[]
  terms?: Match[]
  summary?: boolean
}

const clusters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export function prefix(text: string, limit: number) {
  if (text.length <= limit) return text
  let end = 0
  for (const { index, segment } of clusters.segment(text)) {
    if (index + segment.length > limit) break
    end = index + segment.length
  }
  return text.slice(0, end)
}

export function sourceCap(preferences: Preferences) {
  return Math.min(preferences.sourceLimit ?? 300, preferences.inputLimit ?? 1900)
}

function chunk(
  segment: Segment,
  preferences: Preferences,
  summary: string,
  spans: ReturnType<typeof termSpans>,
  offset: number,
): Plan {
  const { target, profile, instructions } = preferences
  const deep = profile === 'deep'
  const clues = deep ? [...segment.clues, ...(segment.distant ?? [])] : segment.clues
  const cap = sourceCap(preferences)
  let source = prefix(segment.text.slice(offset), cap)
  // A batch already fits in one request. Otherwise leave room for whole phrases.
  if (!segment.following?.length && source.length + offset < segment.text.length) {
    // Prefer the last complete sentence or word without wasting most of a request.
    const minimum = Math.ceil(source.length * 0.65)
    const sentence = [...source.matchAll(/[.!?。！？؟]+(?:\s+|$)/gu)].at(-1)
    const word = [...source.matchAll(/\s+/gu)].at(-1)
    for (const boundary of [sentence, word]) {
      if (!boundary) continue
      const end = boundary.index! + boundary[0].length
      if (
        end < minimum ||
        spans.some(
          (s) => s.start <= offset && s.end > offset + end && s.end <= offset + source.length,
        )
      )
        continue
      source = prefix(source, end)
      break
    }
    const crossing = spans.filter(
      (span) =>
        span.start > offset && span.start < offset + source.length && span.end - span.start <= cap,
    )
    for (const { start, end } of crossing.sort((a, b) => b.start - a.start)) {
      const cut = offset + source.length
      if (start < cut && end > cut) source = prefix(source, start - offset)
    }
  }
  const matches = segment.following?.length
    ? matchesIn(spans)
    : matchesIn(spans, offset, offset + source.length)
  const budget = clueBudget(segment, preferences, source)
  return {
    source,
    ...(matches.length && { terms: matches }),
    context: prefix([...clues, summary].filter(Boolean).join('\n'), budget),
    language: segment.language,
    target,
    ...(segment.manual && { manual: true }),
    ...(instructions && { instructions }),
    ...(segment.following?.length && { batch: [source, ...segment.following] }),
  }
}

export function plan(
  segment: Segment,
  preferences: Preferences,
  summary = '',
  terms: Term[] = [],
): Plan {
  return chunk(segment, preferences, summary, spansFor(segment, preferences, terms), 0)
}

function spansFor(segment: Segment, preferences: Preferences, terms: Term[]) {
  return termSpans(terms, segment.language, preferences.target, [
    segment.text,
    ...(segment.following ?? []),
  ])
}

// Unknown capacity uses a single plain-text source per request.
export function* parts(
  segment: Segment,
  preferences: Preferences,
  summary = '',
  terms: Term[] = [],
) {
  const spans = spansFor(segment, preferences, terms)
  let offset = 0
  while (offset < segment.text.length) {
    const sample = chunk(segment, preferences, summary, spans, offset)
    if (!sample.source) throw new Problem('يتجاوز حرف مركّب حد المقطع. حدّد نصًا أقصر.')
    yield sample
    offset += sample.source.length
  }
}

export function clueBudget(segment: Segment, preferences: Preferences, source: string) {
  const { profile } = preferences
  const deep = profile === 'deep'
  const length =
    source.length + (segment.following ?? []).reduce((total, text) => total + text.length, 0)
  return profile === 'economy'
    ? 0
    : Math.min(
        (preferences.inputLimit ?? 1900) - length,
        preferences.contextLimit ?? (deep ? 400 : 100),
        deep ? 900 : 400,
      )
}
