import { test, expect, vi } from 'vitest'
import { parts } from '../../src/core/plan'
import {
  detect,
  firstResult,
  languageTag,
  retryOnce,
  retryDelay,
  RateLimit,
} from '../../src/core/reader'
import { decode } from '../../src/providers/openai-chat'
import { initial, update } from '../../src/core/config'

test('preserves all graphemes across parts and refuses oversize graphemes', () => {
  const text = 'x'.repeat(299) + '👨‍👦' + 'é'.repeat(200)
  const split = (text: string) =>
    [...parts({ text, clues: [], language: 'en' }, { target: 'ar', profile: 'balanced' })].map(
      (p) => p.source,
    )
  const result = split(text)
  expect(result.join('')).toBe(text)
  expect(result[1]).toMatch(/^👨‍👦/)
  expect(result.every((part) => part.length <= 300)).toBe(true)
  expect(() => split('x' + '́'.repeat(301))).toThrow()
})

test('per-block language hints and validated manual tags', () => {
  expect(detect('The port is blocked.', 'ar')).toBe('en')
  expect(detect('العربية', 'en')).toBe('ar')
  expect(detect('こんにちは', 'en')).toBe('ja')
  expect(languageTag('pt-br')).toBe('pt-BR')
  for (const target of ['ar_US', 'auto', ' en', 'ar\n', 'en-1234-1234', []]) {
    expect(() => update(initial, 0, { ...initial.active, user: { target } })).toThrow()
  }
})
test('rejects duplicated and missing ids in an unexpected batch reply', () => {
  for (const payload of [[{ id: '1' }, { id: '1' }], { translations: [{ text: 'missing' }] }])
    expect(() => decode({ choices: [{ message: { content: JSON.stringify(payload) } }] })).toThrow()
})
test('first result uses the full journey', () => {
  expect(firstResult(23000, 322000)).toEqual({ elapsedMs: 299000, withinFiveMinutes: true })
  expect(firstResult(23000, 324000)).toEqual({ elapsedMs: 301000, withinFiveMinutes: false })
})
test('one retry waits for 5s, respects cancellation and terminal refusals', async () => {
  vi.useFakeTimers()
  try {
    const attempt = vi.fn(async () => {
      throw new RateLimit(retryDelay('5'))
    })
    const controller = new AbortController()
    const pending = expect(retryOnce(attempt, controller.signal)).rejects.toThrow(RateLimit)
    await vi.advanceTimersByTimeAsync(4999)
    expect(attempt).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(attempt).toHaveBeenCalledTimes(2)
    const cancelled = expect(retryOnce(attempt, controller.signal)).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10)
    controller.abort()
    await vi.advanceTimersByTimeAsync(6000)
    await cancelled
    expect(attempt).toHaveBeenCalledTimes(3)
    const unauthorized = vi.fn(async () => {
      throw new Error('401')
    })
    await expect(retryOnce(unauthorized, new AbortController().signal)).rejects.toThrow('401')
    expect(unauthorized).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

test('unknown 25s timeout never retries and suppresses transport details', async () => {
  const { send } = await import('../../src/platform/transport')
  const { unknownOutcome } = await import('../../src/core/reader')
  vi.useFakeTimers()
  try {
    vi.stubGlobal('chrome', { permissions: { contains: async () => true } })
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(), ms)
      return controller.signal
    })
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(new Error('private')))
        }),
    )
    vi.stubGlobal('fetch', fetch)
    const result = expect(
      retryOnce(
        () => send({ endpoint: 'http://localhost/', model: 'test' }),
        new AbortController().signal,
      ),
    ).rejects.toThrow(unknownOutcome)
    await vi.advanceTimersByTimeAsync(24999)
    expect(fetch.mock.calls[0]![1].signal!.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await result
    expect(fetch).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
