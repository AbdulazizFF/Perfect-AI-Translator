import { expect, test } from 'vitest'
import { readChatStream } from '../../src/providers/stream'

test('accepts a complete stream with usage following stop', async () => {
  const stream = new Response(
    [
      ': heartbeat',
      'data: {"choices":[{"index":0,"delta":{"role":"assistant"}}]}',
      'data: {"choices":[{"index":0,"delta":{"content":"Hello"}}]}',
      'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
      'data: {"usage":{"prompt_tokens":21},"choices":[]}',
      'data: [DONE]',
      '',
    ].join('\r\n'),
  )
  expect(await readChatStream(stream)).toMatchObject({
    usage: { prompt_tokens: 21 },
    choices: [{ message: { content: 'Hello' } }],
  })
})

test.each([
  '',
  'data: [DONE]\n',
  'data: {"error":{"message":"PRIVATE"}}\n',
  'data: {"choices":[{"finish_reason":"length"}]}\ndata: [DONE]\n',
])('rejects incomplete responses without exposing the body %s', async (tail) => {
  const result = readChatStream(
    new Response('data: {"choices":[{"delta":{"content":"PRIVATE"}}]}\n' + tail),
  )
  await expect(result).rejects.toThrow('لم يكتمل رد البث')
  await expect(result).rejects.not.toThrow('PRIVATE')
})
