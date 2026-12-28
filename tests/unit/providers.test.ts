import { expect, test } from 'vitest'
import { requestBody, decodeResult } from '../../src/providers/protocol'
import { initial, update } from '../../src/core/config'
import { portable } from '../../src/core/transfer'
import { plan } from '../../src/core/plan'

const model = 'demo/Model 1'
const connection = {
  endpoint: 'https://example.org/path?v=2',
  model,
  adapter: 'claude-messages' as const,
}
const sample = plan(
  { text: 'Hello', language: 'en', clues: [] },
  { target: 'ar', profile: 'balanced' },
)
test('protocol selection is portable and cannot inherit an existing grant', () => {
  const active = { ...initial.active, connection: { ...connection, binding: 'private' } }
  expect(portable(active).connection).toEqual(connection)
  expect(() =>
    update({ active, revision: 1 }, 1, {
      ...active,
      connection: { ...active.connection, adapter: 'openai-chat' },
    }),
  ).toThrow()
})
test('messages and responses use separate instruction and text fields', () => {
  expect(requestBody(connection, sample)).toMatchObject({
    model,
    system: expect.stringContaining('Arabic'),
    messages: [{ role: 'user', content: 'Text: Hello' }],
    max_tokens: 4096,
  })
  expect(requestBody({ ...connection, adapter: 'openai-responses' }, sample)).toMatchObject({
    model,
    store: false,
    instructions: expect.stringContaining('Arabic'),
    input: 'Text: Hello',
  })
  expect(
    decodeResult('claude-messages', {
      content: [{ type: 'text', text: 'مرحبا' }],
      stop_reason: 'end_turn',
    }),
  ).toEqual('مرحبا')
  expect(
    decodeResult('openai-responses', {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'مرحبا' }] }],
    }),
  ).toEqual('مرحبا')
  expect(() =>
    decodeResult('claude-messages', {
      content: [{ type: 'text', text: 'partial' }],
      stop_reason: 'max_tokens',
    }),
  ).toThrow()
  expect(() =>
    decodeResult('openai-responses', {
      status: 'incomplete',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'partial' }] }],
    }),
  ).toThrow()
})

test('reasoning effort is portable and adapter-specific for probes and translations', () => {
  for (const effort of ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const) {
    const c = { endpoint: connection.endpoint, model: 'gpt-6-luna', reasoningEffort: effort }
    expect(portable({ ...initial.active, connection: c }).connection).toEqual(c)
    for (const part of [undefined, sample]) {
      const chat = requestBody(c, part)
      expect(chat).toMatchObject({ reasoning_effort: effort })
      expect(chat).not.toHaveProperty('reasoning')
      const response = requestBody({ ...c, adapter: 'openai-responses' }, part)
      expect(response).toMatchObject({ reasoning: { effort } })
      expect(response).not.toHaveProperty('reasoning_effort')
      expect(requestBody({ ...connection, reasoningEffort: effort }, part)).toEqual(
        requestBody(connection, part),
      )
    }
  }
  expect(requestBody({ endpoint: connection.endpoint, model: 'gpt-6-luna' })).not.toHaveProperty(
    'reasoning_effort',
  )
  expect(() =>
    portable({
      ...initial.active,
      connection: { ...connection, reasoningEffort: 'invalid' as never },
    }),
  ).toThrow()
})
