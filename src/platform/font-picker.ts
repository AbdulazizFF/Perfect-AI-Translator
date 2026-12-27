import { t, locale } from '../i18n/locale'
import { bundled } from '../themes/google-fonts'
import { language, family, generic, type FontMap } from '../themes/fonts'
import { field, run } from './ui'
const container = document.querySelector<HTMLDetailsElement>('#fonts')!
const picker = document.querySelector<HTMLSelectElement>('#languageFont')!
const target = field('fontLanguage') ?? field('target')
const sample = field('fontSample')
const status = field('fontStatus')
const list = field('listFonts')
const manual = field('fontName')
const names = new Intl.DisplayNames([locale()], { type: 'language' })
let installed: string[] = []
const examples: Record<string, string> = {
  ar: 'القراءةُ رحلةٌ بين الكلمات، والترجمةُ جسرٌ بين اللغات.',
  en: 'A quiet place to read and explore.',
  ja: '自分に合った書体で読みましょう。',
  fr: 'Chaque mot ouvre un nouveau monde.',
  es: 'Cada palabra abre un mundo nuevo.',
  zh: '选择适合阅读的字体。',
  fa: 'هر واژه دری به جهان تازه است.',
  he: 'בחרו גופן לקריאה נוחה.',
  de: 'Jedes Wort eröffnet eine neue Welt.',
}
async function load() {
  const { languageFonts } = await chrome.storage.local.get('languageFonts')
  return (languageFonts as FontMap | undefined) ?? {}
}
function preview(font: string) {
  const tag = language(target.value)
  sample.lang = tag
  sample.textContent =
    examples[tag] ?? (tag ? names.of(tag) + ' · Aa 123' : t('أدخل رمز لغة مثل ar'))
  sample.style.fontFamily = family(font) || 'system-ui'
}
async function refresh() {
  const tag = language(target.value)
  const current = (await load())[tag] ?? ''
  picker.disabled = !tag
  field('fontLabel').textContent = tag
    ? t('الخط الافتراضي للغة ') + names.of(tag)
    : t('اختر لغة أولًا')
  picker.replaceChildren(new Option(t('تلقائي · حسب الثيم أو الصفحة'), ''))
  const group = document.createElement('optgroup')
  group.label = t('Google Fonts · متاحة دون إنترنت')
  for (const [font, label] of Object.entries(bundled))
    group.append(new Option(locale() === 'ar' ? label + ' · ' + font : font, font))
  picker.add(group)
  for (const [key, value] of Object.entries(generic)) picker.add(new Option(t(value), key))
  if (
    current &&
    !Object.hasOwn(generic, current) &&
    !Object.hasOwn(bundled, current) &&
    !installed.includes(current)
  )
    picker.add(new Option(current, current))
  for (const font of installed)
    if (!Object.hasOwn(bundled, font)) picker.add(new Option(font, font))
  picker.value = current
  manual.value = ''
  preview(current)
}
async function save(value: string) {
  const tag = language(target.value)
  if (!tag || value.length > 120 || /[\x00-\x1f]/.test(value)) return
  await navigator.locks.request('languageFonts', async () => {
    const fonts = await load()
    if (value) fonts[tag] = value
    else delete fonts[tag]
    await chrome.storage.local.set({ languageFonts: fonts })
  })
  await refresh()
  status.textContent = t('تم حفظ اختيارك لهذه اللغة على الجهاز.')
}
const browser = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
async function discover() {
  if (!browser.queryLocalFonts) {
    status.textContent = t('هذا المتصفح لا يعرض قائمة الخطوط. اكتب اسم الخط المثبّت يدويًا.')
    return
  }
  try {
    const fonts = await browser.queryLocalFonts()
    if (!fonts.length) throw Error()
    installed = Array.from(new Set(fonts.map((f) => f.family).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b),
    )
    list.hidden = true
    await refresh()
    status.textContent = t('اختر من ') + installed.length + t(' عائلة خطوط متاحة.')
  } catch {
    status.textContent = t('تعذّر عرض القائمة. يمكنك كتابة اسم الخط المثبّت يدويًا.')
  }
}
list.onclick = () => void discover()
picker.onchange = () => {
  preview(picker.value)
  void run(() => save(picker.value))
}
manual.oninput = () => preview(manual.value.trim())
field('saveFont').onclick = () =>
  run(async () => {
    if (manual.value.trim()) await save(manual.value.trim())
  })
container.ontoggle = () => {
  if (container.open)
    void run(async () => {
      await refresh()
    })
}
target.addEventListener('input', () => {
  if (container.open) void refresh()
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (changes.languageFonts && area === 'local' && container.open) void refresh()
})
if (location.hash === '#fonts') {
  container.open = true
  container.scrollIntoView()
}
