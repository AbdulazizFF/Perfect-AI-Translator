import '../i18n/page'
import { t, locale, translatedMessage } from '../i18n/locale'
import { fontFor, type FontMap } from '../themes/fonts'
import { applyUI, type Appearance } from '../themes/engine'
import type { Command } from '../contracts/messages'
import { Problem } from '../core/config'

export const field = (name: string) => document.getElementById(name) as HTMLInputElement

export async function call<T>(command: Command): Promise<T> {
  const response = await chrome.runtime.sendMessage(command)
  if (response.error) throw new Problem(response.error)
  return response.value
}

export async function run(action: () => Promise<void>) {
  const status = field('status')
  status.textContent = ''
  status.className = ''
  try {
    await action()
  } catch (error) {
    status.className = 'error'
    status.textContent =
      error instanceof Problem
        ? translatedMessage(error.message)
        : t('تعذر إتمام العملية. أعد فتح الإضافة.')
  }
}

const theme = field('theme')
if (theme) {
  function apply(value: unknown) {
    theme.value = value === 'dark' || value === 'light' ? value : 'auto'
    document.documentElement.style.colorScheme = theme.value === 'auto' ? 'light dark' : theme.value
  }
  const scheme = matchMedia('(prefers-color-scheme: dark)')
  async function update() {
    const data = await chrome.storage.local.get(['theme', 'appearance', 'languageFonts'])
    apply(data.theme)
    document.body.style.fontFamily =
      fontFor((data.languageFonts as FontMap) ?? {}, locale()) ||
      (locale() === 'ar' ? 'TajawalUI, system-ui, sans-serif' : 'system-ui,sans-serif')
    const a = data.appearance as Appearance | undefined
    theme.disabled = !!a?.sync
    if (a) applyUI(a, scheme.matches)
  }
  void update()
  scheme.addEventListener('change', update)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.theme || changes.appearance || changes.languageFonts))
      void update()
  })
  theme.onchange = () => void chrome.storage.local.set({ theme: theme.value })
}
