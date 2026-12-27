import { expect, test } from 'vitest'
import { resolveLocale, setLocale, t } from '../../src/i18n/locale'
import { fontFiles } from '../../src/themes/google-fonts'

test('automatic locale follows browser language, with English fallback and explicit overrides', () => {
  expect(resolveLocale('auto', 'ar-SA')).toBe('ar')
  expect(resolveLocale(undefined, 'fr-FR')).toBe('en')
  expect(resolveLocale('ar', 'en-GB')).toBe('ar')
  expect(resolveLocale('en', 'ar')).toBe('en')
})

test('localization preserves whitespace and unknown text', () => {
  setLocale('en')
  try {
    expect(t('  مترجم الصفحات\n')).toBe('  Page Translator\n')
    expect(t('مترجم الصفحات 123')).toBe('مترجم الصفحات 123')
  } finally {
    setLocale('ar')
  }
  expect(t('مترجم الصفحات')).toBe('مترجم الصفحات')
})

test('only bundled font names can request extension resources', async () => {
  for (const name of ['../manifest.json', 'constructor', '__proto__', 'Custom'])
    expect(await fontFiles(name)).toEqual([])
})
