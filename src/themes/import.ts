import { parse, type ParseError } from 'jsonc-parser'
import { colors, presets, type Theme, type Color } from './engine'
export const bounds = {
  fontSize: [16, 32, 1],
  lineHeight: [1.3, 2.8, 0.1],
  paragraphSpacing: [0, 64, 2],
  maxWidth: [480, 1440, 20],
  padding: [8, 80, 2],
  mediaWidth: [40, 100, 5],
  mediaRadius: [0, 40, 1],
  dim: [0, 70, 5],
} as const
const vscode = [
  'editor.background',
  'editor.foreground',
  'titleBar.activeForeground',
  'editor.foreground',
  'descriptionForeground',
  'textLink.foreground',
  'editor.selectionBackground',
  'focusBorder',
  'sideBar.background',
  'panel.border',
  'textCodeBlock.background',
]
function invalid(): never {
  throw Error('تحقق من ملف الثيم والألوان والقيم المدعومة.')
}
function color(value: string) {
  if (typeof value !== 'string' || !/^#([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value))
    invalid()
  return (
    value.length < 6
      ? '#' +
        value
          .slice(1)
          .split('')
          .map((x) => x + x)
          .join('')
      : value
  ).slice(0, 7)
}
const object = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v)
export function importTheme(text: string): Theme {
  if (text.length > 1000000) invalid()
  const errors: ParseError[] = []
  const data = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || !object(data)) invalid()
  const vs =
    data.version !== 1 && object(data.colors) && vscode.some((k) => Object.hasOwn(data.colors, k))
  const name = data.name ?? (vs ? 'VS Code' : '')
  if (typeof name !== 'string' || !name.trim() || name.length > 64) invalid()
  if (
    !vs &&
    (data.version !== 1 ||
      Object.keys(data).some(
        (k) =>
          ![
            'version',
            'name',
            'type',
            'extends',
            'colors',
            'typography',
            'layout',
            '$schema',
          ].includes(k),
      ))
  )
    invalid()
  const base = vs ? undefined : data.extends
  if (base !== undefined && (typeof base !== 'string' || !Object.hasOwn(presets, base))) invalid()
  const source = data.colors ?? {}
  if (!object(source)) invalid()
  const bg = vs ? source['editor.background'] : source['reader.background']
  const light =
    bg &&
    [1, 3, 5].reduce(
      (n, i, j) => n + parseInt(color(bg).slice(i, i + 2), 16) * [0.299, 0.587, 0.114][j]!,
      0,
    ) > 140
  const type = data.type ?? (base ? presets[base]!.type : light ? 'light' : 'dark')
  if (!['dark', 'light'].includes(type)) invalid()
  const t: Theme = {
    name,
    type,
    colors: { ...presets[base ?? (type === 'light' ? 'paper' : 'github-dark')]!.colors },
  }
  if (vs) {
    colors.forEach((k, i) => {
      const value = source[vscode[i]!]
      if (value != null) t.colors[k] = color(value)
    })
    return t
  }
  for (const [key, v] of Object.entries(source)) {
    if (!colors.includes(key as Color)) invalid()
    t.colors[key as Color] = color(v as string)
  }
  for (const group of ['typography', 'layout'] as const) {
    const values = data[group] ?? {}
    if (!object(values)) invalid()
    for (const [k, v] of Object.entries(values)) {
      if (
        ['maxWidth', 'padding', 'dim', 'mediaRadius', 'mediaWidth'].includes(k) !==
        (group === 'layout')
      )
        invalid()
      if (k === 'alignment') {
        if (!['start', 'center', 'justify', 'end'].includes(String(v)) || typeof v !== 'string')
          invalid()
      } else if (k === 'arabicFont' || k === 'latinFont') {
        if (typeof v !== 'string' || !/^[-\p{L} 0-9]{1,50}$/u.test(v)) invalid()
      } else {
        if (!Object.hasOwn(bounds, k)) invalid()
        const [min, max] = bounds[k as keyof typeof bounds]
        if (typeof v !== 'number' || v < min || v > max) invalid()
      }
    }
    t[group] = values
  }
  return t
}
