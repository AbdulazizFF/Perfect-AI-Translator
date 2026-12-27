import { Problem } from '../core/problem'
import { unknownOutcome } from '../core/reader'

// An OpenAI stream can split a UTF-8 character, line or event across network reads.
// Only return a completed assistant message. Never render reasoning or partial JSON.
export async function readChatStream(response: Response) {
  const invalid = new Problem('لم يكتمل رد البث من الخدمة. ' + unknownOutcome)
  if (!response.body) throw invalid
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let content = ''
  let finish = ''
  let usage: unknown
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw invalid
      size += value.length
      if (size > 2_000_000) throw invalid
      buffer += value
      let end
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end).trim()
        buffer = buffer.slice(end + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data) continue
        if (data === '[DONE]') {
          if (finish !== 'stop' || !content.trim()) throw invalid
          return { choices: [{ message: { content }, finish_reason: finish }], usage }
        }
        const event = JSON.parse(data)
        if (!event || event.error) throw invalid
        if (event.usage) usage = event.usage
        for (const choice of event.choices ?? []) {
          if (choice.index != null && choice.index !== 0) throw invalid
          const text = choice.delta?.content
          if (text != null) {
            if (typeof text !== 'string' || (finish && text)) throw invalid
            content += text
          }
          if (choice.finish_reason) finish = choice.finish_reason
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}
