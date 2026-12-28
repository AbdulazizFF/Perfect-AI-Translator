import { t } from '../../src/i18n/locale'
import type { Connection } from '../../src/core/config'

interface Provider extends Connection {
  id: string
  name: string
  local?: boolean
  hint?: string
}

// Editable starting points only. Credentials and grants never belong to a preset.
export const providers: Provider[] = [
  {
    id: 'opencode-go',
    name: 'OpenCode Go · DeepSeek',
    endpoint: 'https://opencode.ai/inference/go/openai/v1/chat/completions',
    model: 'deepseek-v4.1-flash',
    headers: [{ name: 'x-opencode-session', source: 'sessionId' }],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-6-luna',
    reasoningEffort: 'none',
  },
  {
    id: 'anthropic',
    name: 'Anthropic · Claude',
    adapter: 'claude-messages',
    endpoint: 'https://api.anthropic.com/v1/messages',
    model: 'claude-haiku-4-5-20251001',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-helium',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'openai/gpt-4.1-mini',
  },
  {
    id: 'groq',
    name: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'openai/gpt-oss-120b',
  },
  {
    id: 'zai',
    name: 'Z.ai · GLM API',
    endpoint: 'https://api.z.ai/api/paas/v4/chat/completions',
    model: '',
    hint: t(
      'أدخل اسم نموذج GLM المتاح لمفتاح API العام. قد يُخصم الاستخدام من رصيدك خارج اشتراك Coding Plan.',
    ),
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    model: '',
  },
  {
    id: 'grok',
    name: 'Grok · xAI',
    endpoint: 'https://api.grok.com/v1/responses',
    model: '',
    adapter: 'openai-responses',
  },
  {
    id: 'kimi',
    name: 'Kimi · Moonshot AI',
    endpoint: 'https://api.moonshot.ai/v1/chat/completions',
    model: '',
  },
  {
    id: 'qwen',
    name: 'Qwen · Alibaba Cloud',
    endpoint: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: '',
    hint: t('العنوان الدولي (سنغافورة). تحقّق من تطابق منطقة المفتاح مع العنوان وأدخل اسم النموذج.'),
  },
  {
    id: 'together',
    name: 'Together AI',
    endpoint: 'https://api.together.ai/v1/chat/completions',
    model: '',
  },
  {
    id: 'perplexity',
    name: 'Perplexity · Sonar',
    endpoint: 'https://api.perplexity.ai/chat/completions',
    model: 'sonar',
    hint: t('قد يستخدم Sonar البحث عبر الإنترنت. راجع خصوصية النص والتكلفة قبل الإرسال.'),
  },
  {
    id: 'lmstudio',
    name: t('LM Studio · محلي'),
    endpoint: 'http://127.0.0.1:1234/v1/chat/completions',
    model: '',
    local: true,
    hint: t('شغّل الخادم المحلي في LM Studio وأدخل المعرّف الذي يعرضه للنموذج المحمّل.'),
  },
  {
    id: 'ollama',
    name: t('Ollama · محلي'),
    endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    model: 'llama3.2',
    local: true,
  },
]
