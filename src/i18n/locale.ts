import english from './en.json'
export type Locale = 'ar' | 'en'
export function resolveLocale(value: unknown, language: string): Locale {
  return value === 'en' || value === 'ar' ? value : /^ar(?:-|$)/i.test(language) ? 'ar' : 'en'
}
const extension =
  typeof location !== 'undefined' &&
  location.protocol === 'chrome-extension:' &&
  typeof document !== 'undefined'
let current: Locale = extension
  ? resolveLocale(localStorage.getItem('uiLanguage'), navigator.language)
  : 'ar'
export const locale = () => current
export function setLocale(language: Locale) {
  current = language
}
const dictionary: Record<string, string> = english
export function t(value: string) {
  if (current === 'ar') return value
  const key = value.trim().replace(/\s+/g, ' ')
  return Object.hasOwn(dictionary, key)
    ? value.replace(value.trim(), () => dictionary[key]!)
    : value
}
// Only internal errors and progress messages use composed phrases.
const parts = Object.keys(dictionary).sort((a, b) => b.length - a.length)
export function translatedMessage(message: string) {
  if (current === 'ar') return message
  for (const key of parts)
    if (message.includes(key)) message = message.replaceAll(key, dictionary[key]!)
  return message
}
