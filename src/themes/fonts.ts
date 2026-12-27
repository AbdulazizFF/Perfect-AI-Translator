import { fontName } from './google-fonts'
export type FontMap = Record<string, string>
export function language(value: string) {
  try {
    return new Intl.Locale(value.trim()).language ?? ''
  } catch {
    return ''
  }
}
export function family(value: string | undefined) {
  if (!value) return ''
  if (['system-ui', 'sans-serif', 'serif', 'monospace'].includes(value)) return value
  return JSON.stringify(fontName(value)) + ', system-ui, sans-serif'
}
export function fontFor(fonts: FontMap, tag: string) {
  return family(fonts[language(tag)])
}
export const generic = {
  'system-ui': 'خط النظام',
  'sans-serif': 'خط المتصفح العادي',
  serif: 'خط المتصفح الكلاسيكي',
  monospace: 'ثابت العرض',
}
