import type { Connection } from '../core/config'
import type { Plan } from '../core/plan'
import { Problem } from '../core/problem'
import { chat, decode } from './openai-chat'

export function requestBody({ adapter, model, reasoningEffort }: Connection, segment?: Plan) {
  const body = chat(model, segment)
  const instructions = body.messages.find((message) => message.role === 'system')?.content
  const user = body.messages.at(-1)!
  switch (adapter) {
    case 'claude-messages':
      return { model, system: instructions, messages: [user], max_tokens: 4096 }
    case 'openai-responses':
      return {
        model,
        instructions,
        input: user.content,
        store: false,
        ...(reasoningEffort && { reasoning: { effort: reasoningEffort } }),
      }
    default:
      return reasoningEffort ? { ...body, reasoning_effort: reasoningEffort } : body
  }
}
interface Block {
  type?: string
  text?: unknown
  status?: string
  content?: Block[]
}
function textBlocks(blocks: Block[] | undefined, type: string) {
  if (
    !Array.isArray(blocks) ||
    !blocks.length ||
    blocks.some((block) => block?.type !== type || typeof block.text !== 'string')
  )
    throw new Problem('الرد غير مكتمل. راجع النموذج.')
  return blocks.map((block) => block.text).join('')
}
export function decodeResult(adapter: Connection['adapter'], response: unknown, batch = false) {
  const body = response as {
    stop_reason?: string
    content?: Block[]
    status?: string
    output?: Block[]
  }
  const invalid = new Problem('الرد غير مكتمل. راجع النموذج.')
  let content: string
  if (adapter === 'claude-messages') {
    if (body?.stop_reason !== 'end_turn' && body?.stop_reason !== 'stop_sequence') throw invalid
    content = textBlocks(body.content, 'text')
  } else if (adapter === 'openai-responses') {
    if (body?.status !== 'completed' || !Array.isArray(body.output)) throw invalid
    const messages = body.output.filter((item) => item?.type !== 'reasoning')
    const message = messages[0]
    if (
      messages.length !== 1 ||
      message?.type !== 'message' ||
      (message.status && message.status !== 'completed')
    )
      throw invalid
    content = textBlocks(message.content, 'output_text')
  } else return decode(response, batch)
  return decode({ choices: [{ message: { content } }] }, batch)
}
