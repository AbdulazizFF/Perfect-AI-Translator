import paper from './presets/paper.json'
import github from './presets/github-dark.json'
import one from './presets/one-dark.json'
import dracula from './presets/dracula.json'
import tokyo from './presets/tokyo-night.json'
import cat from './presets/catppuccin.json'
import nord from './presets/nord.json'
import gruvbox from './presets/gruvbox.json'
import solar from './presets/solarized-light.json'
import amoled from './presets/amoled.json'

export const presets: Record<string, Theme> = {
  paper,
  'solarized-light': solar,
  'github-dark': github,
  'one-dark': one,
  dracula,
  'tokyo-night': tokyo,
  catppuccin: cat,
  nord,
  gruvbox,
  amoled,
}
export type Color = keyof typeof paper.colors
export const colors = Object.keys(paper.colors) as Color[]
export const defaults = {
  arabicFont: 'Noto Sans Arabic',
  latinFont: 'Arial',
  fontSize: 20,
  lineHeight: 2,
  paragraphSpacing: 24,
  alignment: 'start',
  maxWidth: 740,
  mediaRadius: 12,
  mediaWidth: 100,
  padding: 24,
  dim: 0,
}
export type Layout = typeof defaults
export type Theme = {
  name: string
  type: string
  colors: Record<Color, string>
  typography?: Partial<Layout>
  layout?: Partial<Layout>
}
export const modes = {
  solo: 'الترجمة فقط',
  both: 'الترجمة ثم الأصل',
  first: 'الأصل ثم الترجمة',
  columns: 'عمودان',
  hover: 'الأصل عند المرور أو التركيز',
}
export interface Appearance {
  selected: string
  day: string
  night: string
  mode: keyof typeof modes
  sync: boolean
  custom: Record<string, Theme>
  tweaks: Record<string, Partial<Layout>>
  overrides: Record<string, Partial<Theme['colors']>>
}
export function initial(theme = 'auto'): Appearance {
  return {
    selected: theme === 'dark' ? 'github-dark' : theme === 'light' ? 'paper' : 'auto',
    day: 'paper',
    night: 'github-dark',
    mode: 'solo',
    sync: false,
    custom: {},
    tweaks: {},
    overrides: {},
  }
}
export function active(a: Appearance, dark: boolean) {
  return a.selected === 'auto' ? (dark ? a.night : a.day) : a.selected
}
export function resolve(a: Appearance, id: string) {
  const t: Theme = a.custom[id] ?? presets[id] ?? paper
  const style = { ...defaults, ...t.typography, ...t.layout, ...a.tweaks[id] }
  const palette = { ...t.colors, ...a.overrides[id] }
  return { style, palette, name: t.name, type: t.type }
}
export function exportTheme(a: Appearance, id: string) {
  const { style, palette: colors, name, type } = resolve(a, id)
  const { maxWidth, mediaRadius, mediaWidth, padding, dim, ...typography } = style
  return {
    version: 1,
    name,
    type,
    colors,
    typography,
    layout: { maxWidth, mediaRadius, mediaWidth, padding, dim },
  }
}
export function applyUI(a: Appearance, dark: boolean) {
  const el = document.documentElement
  const { palette: p, type } = resolve(a, active(a, dark))
  const vars = {
    card: 'toolbar',
    paper: 'background',
    ink: 'foreground',
    muted: 'original',
    line: 'border',
    green: 'accent',
    preview: 'codeBackground',
  }
  for (const [key, value] of Object.entries(vars)) {
    if (a.sync) el.style.setProperty('--' + key, p[('reader.' + value) as Color])
    else el.style.removeProperty('--' + key)
  }
  if (a.sync) el.style.colorScheme = type
}
