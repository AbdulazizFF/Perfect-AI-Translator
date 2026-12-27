import { t, translatedMessage } from '../../src/i18n/locale'
import { active, exportTheme, initial, presets, type Appearance } from '../../src/themes/engine'
import { importTheme } from '../../src/themes/import'
import { field } from '../../src/platform/ui'
const panel = document.querySelector<HTMLDetailsElement>('#themes')!
const select = document.querySelector<HTMLSelectElement>('#themeList')!
const status = field('themeStatus')
async function load() {
  const { appearance, theme } = await chrome.storage.local.get(['appearance', 'theme'])
  return (appearance as Appearance) ?? initial(String(theme))
}
async function show() {
  const a = await load()
  select.replaceChildren()
  for (const [id, t] of Object.entries({ ...presets, ...a.custom }))
    select.add(new Option(t.name, id))
  select.value = active(a, matchMedia('(prefers-color-scheme: dark)').matches)
  field('syncTheme').checked = a.sync
  select.onchange = () => {
    field('removeTheme').disabled = !Object.hasOwn(a.custom, select.value)
  }
  select.dispatchEvent(new Event('change'))
}
async function save(a: Appearance) {
  await chrome.storage.local.set({ appearance: a })
  await show()
  status.textContent = t('تم الحفظ. يُطبّق المظهر عند فتح القارئ.')
}
panel.ontoggle = () => {
  if (panel.open) void show()
}
if (location.hash === '#themes') {
  panel.open = true
  panel.scrollIntoView()
}
field('themeFile').onchange = async () => {
  const input = field('themeFile'),
    file = input.files?.[0]
  if (!file) return
  try {
    if (file.size > 1000000) throw Error(t('الحجم الأقصى 1 ميغابايت.'))
    const theme = importTheme(await file.text()),
      a = await load()
    if (Object.keys(a.custom).length >= 30) throw Error(t('احذف ثيمًا مستوردًا قبل إضافة المزيد.'))
    a.selected = 'custom-' + crypto.randomUUID()
    a.custom[a.selected] = theme
    await save(a)
  } catch (error) {
    status.textContent =
      error instanceof Error ? translatedMessage(error.message) : t('تعذّر استيراد الثيم.')
  } finally {
    input.value = ''
  }
}
field('applyTheme').onclick = async () => {
  const a = await load()
  a.selected = select.value
  await save(a)
}
field('syncTheme').onchange = async () => {
  const a = await load()
  a.sync = field('syncTheme').checked
  await save(a)
}
field('removeTheme').onclick = async () => {
  const a = await load(),
    id = select.value
  if (!Object.hasOwn(a.custom, id)) return
  delete a.custom[id]
  delete a.tweaks[id]
  delete a.overrides[id]
  if (a.selected === id) a.selected = 'auto'
  if (a.day === id) a.day = 'paper'
  if (a.night === id) a.night = 'github-dark'
  await save(a)
}
field('downloadTheme').onclick = async () => {
  const theme = exportTheme(await load(), select.value)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' }),
  )
  link.download = 'reader-theme.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
