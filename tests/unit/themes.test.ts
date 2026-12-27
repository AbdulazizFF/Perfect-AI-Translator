import { expect, test } from 'vitest'
import { active, initial, presets, exportTheme } from '../../src/themes/engine'
import { importTheme } from '../../src/themes/import'
import { direction } from '../../src/core/direction'
test('presets and overrides roundtrip separately from credentials', () => {
  const a = initial()
  expect(active(a, true)).toBe('github-dark')
  expect(active(a, false)).toBe('paper')
  expect(Object.keys(presets)).toHaveLength(10)
  for (const id of Object.keys(presets)) {
    const theme = exportTheme(a, id)
    expect(importTheme(JSON.stringify(theme))).toMatchObject({
      name: theme.name,
      colors: theme.colors,
    })
  }
  expect(
    importTheme('{"version":1,"name":"X","extends":"dracula","layout":{"maxWidth":900}}').colors,
  ).toEqual(presets.dracula!.colors)
})
test('VS Code JSONC colors use local fallbacks, reject executable styles', () => {
  const theme = importTheme(
    '{"name":"My Code",//custom\n"colors":{"editor.foreground":"#abc","editor.background":"#fff",},}',
  )
  expect(theme.type).toBe('light')
  expect(theme.colors['reader.translation']).toBe('#aabbcc')
  for (const item of [
    { extends: '__proto__' },
    { colors: { 'reader.background': 'url(https://bad)' } },
    { layout: { maxWidth: 0 } },
    { typography: { latinFont: ';url(x)' } },
    { javascript: 'bad' },
  ])
    expect(() => importTheme(JSON.stringify({ version: 1, name: 'test', ...item }))).toThrow()
})
test('direction uses Arabic dominance and ignores URLs and numeric noise', () => {
  expect(direction('Info: يتوفر تحديث جديد https://verylongwebsite.example.org', 'en', true)).toBe(
    'rtl',
  )
  expect(direction('Use the API for testing عربي', 'ar', true)).toBe('ltr')
  expect(direction('English', 'ar', false)).toBe('rtl')
})
