import { t } from '../i18n/locale'
import { fontName, bundled } from './google-fonts'
import { active, resolve, presets, modes, colors, type Appearance, type Layout } from './engine'
import { bounds } from './import'
export function appearancePanel(
  dialog: HTMLDialogElement,
  main: HTMLElement,
  nav: HTMLElement,
  a: Appearance,
  progress: () => void,
) {
  const scheme = matchMedia('(prefers-color-scheme: dark)')
  const current = () => active(a, scheme.matches)
  const all = { ...presets, ...a.custom }
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '') {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  const trigger = el('button', nav, t('Aa  المظهر'))
  const panel = el('aside', dialog)
  for (const type of ['click', 'input', 'change'])
    panel.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) e.stopImmediatePropagation()
      },
      true,
    )
  panel.hidden = true
  panel.setAttribute('aria-label', t('تخصيص القراءة'))
  const top = el('div', panel)
  top.className = 'panel-head'
  el('b', top, t('تخصيص القراءة'))
  const close = el('button', top, '×')
  close.setAttribute('aria-label', t('إغلاق المظهر'))
  const body = el('div', panel)
  const cards = el('div', body)
  cards.className = 'themes'
  const controls = el('div', body)
  const notice = el('small', panel)
  notice.role = 'status'
  const buttons = new Map<string, HTMLButtonElement>()
  function paint(id = current()) {
    const { style: s, palette: p, type } = resolve(a, id)
    const anchor = Array.from(main.children).find((c) => c.getBoundingClientRect().bottom > 90)
    const before = anchor?.getBoundingClientRect().top ?? 0
    dialog.style.colorScheme = type
    for (const k of colors) dialog.style.setProperty('--' + k.slice(7), p[k])
    for (const key of [
      'maxWidth',
      'padding',
      'paragraphSpacing',
      'fontSize',
      'mediaRadius',
    ] as const)
      dialog.style.setProperty('--' + key, s[key] + 'px')
    dialog.style.setProperty('--mediaWidth', s.mediaWidth + '%')
    dialog.style.setProperty('--brightness', String(1 - s.dim / 100))
    dialog.style.setProperty('--arabic', JSON.stringify(fontName(s.arabicFont)))
    main.style.fontFamily =
      '"' + fontName(s.latinFont) + '","' + fontName(s.arabicFont) + '", sans-serif'
    main.style.lineHeight = String(s.lineHeight)
    main.style.textAlign = s.alignment
    main.dataset.mode = a.mode
    const toggle = nav.querySelector('button')!
    toggle.textContent = a.mode === 'solo' ? t('عرض الأصل') : t('إخفاء الأصل')
    toggle.setAttribute('aria-pressed', String(a.mode !== 'solo'))
    for (const pair of main.querySelectorAll<HTMLElement>('section'))
      pair.tabIndex = a.mode === 'hover' ? 0 : -1
    if (anchor && dialog.scrollTop > 0)
      dialog.scrollTop += anchor.getBoundingClientRect().top - before
    progress()
  }
  function save(rebuild = false) {
    paint()
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === a.selected))
    if (rebuild) form()
    void chrome.runtime
      .sendMessage({ kind: 'saveAppearance', appearance: a })
      .then((ok) => {
        notice.textContent = ok ? '' : t('تعذّر حفظ المظهر. أعد فتح القارئ.')
      })
      .catch(() => (notice.textContent = t('تعذّر حفظ المظهر. أعد فتح القارئ.')))
  }
  function pick(id: string) {
    a.selected = id
    save(true)
  }
  const auto = el('button', cards, t('◐   حسب النظام'))
  auto.className = 'auto'
  buttons.set('auto', auto)
  auto.onclick = () => pick('auto')
  function swatch(id: string) {
    const b = buttons.get(id)!
    const p = resolve(a, id).palette
    b.style.background = p['reader.background']
    b.style.color = p['reader.foreground']
    b.querySelector('b')!.style.color = p['reader.heading']
    b.querySelector('code')!.style.color = p['reader.accent']
  }
  for (const [id, theme] of Object.entries(all)) {
    const b = el('button', cards)
    buttons.set(id, b)
    el('b', b, t('فنّ القراءة'))
    el('code', b, '{ Aa }').dir = 'ltr'
    el('span', b, theme.name)
    swatch(id)
    b.onpointerenter = b.onfocus = () => paint(id)
    b.onpointerleave = b.onblur = () => paint()
    b.onclick = () => pick(id)
  }
  function group(name: string, open = false) {
    const g = el('details', controls)
    g.open = open
    el('summary', g, name)
    return g
  }
  function select(
    parent: HTMLElement,
    title: string,
    items: Record<string, string>,
    value: string,
    change: (v: string) => void,
  ) {
    const label = el('label', parent, title),
      input = el('select', label)
    for (const [v, name] of Object.entries(items))
      el('option', input, items === modes ? t(name) : name).value = v
    input.value = value
    input.onchange = () => {
      if (Object.hasOwn(items, input.value)) change(input.value)
    }
  }
  const names = Object.fromEntries(Object.entries(all).map(([id, t]) => [id, t.name]))
  function changeStyle(diff: Partial<Layout>) {
    const id = current()
    a.tweaks[id] = { ...a.tweaks[id], ...diff }
    save()
  }
  function form() {
    const opened = [...controls.querySelectorAll('details[open]')].map(
      (d) => d.firstChild?.textContent,
    )
    controls.replaceChildren()
    if (a.selected === 'auto') {
      const system = group(t('نهار وليل'))
      for (const when of ['day', 'night'] as const)
        select(system, when === 'day' ? t('نهارًا') : t('ليلًا'), names, a[when], (v) => {
          a[when] = v
          save(true)
        })
    }
    const id = current(),
      { style: s, palette: p } = resolve(a, id)
    select(controls, t('عرض النص'), modes, a.mode, (v) => {
      a.mode = v as Appearance['mode']
      save()
    })
    el('button', controls, t('الخط الافتراضي لكل لغة ↗')).onclick = () =>
      void chrome.runtime.sendMessage({ kind: 'themeSettings', fonts: true })
    const text = group(t('خط الثيم وتخطيط المقال'))
    for (const key of ['arabicFont', 'latinFont'] as const) {
      const fonts =
        key === 'arabicFont'
          ? [
              'Tahoma',
              'Arial',
              ...Object.keys(bundled),
              'IBM Plex Sans Arabic',
              'Amiri',
              'Noto Sans Arabic',
            ]
          : ['Arial', 'Georgia', 'Inter', 'Verdana', 'Times New Roman']
      select(
        text,
        key === 'arabicFont' ? t('العربية') : t('اللاتينية'),
        Object.fromEntries([...fonts, s[key]].map((f) => [f, f])),
        s[key],
        (v) => changeStyle({ [key]: v }),
      )
    }
    el('small', text, t('الخط الافتراضي للغة له الأولوية على خط الثيم.'))
    select(
      text,
      t('المحاذاة'),
      { start: t('البداية'), center: t('الوسط'), justify: t('ضبط'), end: t('النهاية') },
      s.alignment,
      (v) => changeStyle({ alignment: v }),
    )
    const media = group(t('الصور والفيديو'))
    const titles = {
      fontSize: t('حجم الخط'),
      lineHeight: t('تباعد السطور'),
      paragraphSpacing: t('تباعد الفقرات'),
      maxWidth: t('عرض المقال'),
      padding: t('الهوامش'),
      mediaWidth: t('عرض الوسائط ٪'),
      mediaRadius: t('استدارة الحواف'),
      dim: t('تعتيم الصور ٪'),
    }
    for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) {
      const label = el(
        'label',
        ['dim', 'mediaWidth', 'mediaRadius'].includes(key) ? media : text,
        titles[key],
      )
      const output = el('output', label, String(s[key])),
        range = el('input', label)
      range.type = 'range'
      range.dir = 'ltr'
      const [min, max, step] = bounds[key]
      Object.assign(range, { min, max, step, value: s[key] })
      range.oninput = () => {
        if (
          !Number.isFinite(Number(range.value)) ||
          Number(range.value) < min ||
          Number(range.value) > max
        )
          return
        output.value = range.value
        changeStyle({ [key]: Number(range.value) })
      }
    }
    const edit = group(t('تخصيص الألوان'))
    const labels = [
      t('الخلفية'),
      t('النص'),
      t('العناوين'),
      t('الترجمة'),
      t('الأصل'),
      t('الروابط'),
      t('التحديد'),
      t('التمييز'),
      t('الشريط'),
      t('الحدود'),
      t('خلفية الكود'),
    ]
    colors.forEach((k, i) => {
      const input = el('input', el('label', edit, labels[i]))
      input.type = 'color'
      input.value = p[k]
      input.oninput = () => {
        if (!/^#[a-f0-9]{6}$/i.test(input.value)) return
        a.overrides[id] = { ...a.overrides[id], [k]: input.value }
        swatch(id)
        save()
      }
    })
    el('button', controls, t('استعادة إعدادات الثيم')).onclick = () => {
      delete a.tweaks[id]
      delete a.overrides[id]
      swatch(id)
      save(true)
    }
    el('button', controls, t('استيراد وتصدير الثيمات ↗')).onclick = () =>
      void chrome.runtime.sendMessage({ kind: 'themeSettings' })
    controls
      .querySelectorAll('details')
      .forEach((g) => (g.open = opened.includes(g.firstChild?.textContent)))
  }
  function toggle(open: boolean) {
    const anchor = Array.from(main.children).find((el) => el.getBoundingClientRect().bottom > 90)
    const top = anchor?.getBoundingClientRect().top ?? 0
    panel.hidden = !open
    if (anchor && dialog.scrollTop > 0) dialog.scrollTop += anchor.getBoundingClientRect().top - top
    trigger.setAttribute('aria-expanded', String(open))
    if (open) {
      form()
      close.focus()
    } else {
      paint()
      trigger.focus()
    }
  }
  trigger.onclick = () => toggle(!!panel.hidden)
  close.onclick = () => toggle(false)
  const systemChange = () => {
    paint()
    if (!panel.hidden) form()
  }
  scheme.addEventListener('change', systemChange)
  for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === a.selected))
  paint()
  return {
    paint,
    dispose: () => scheme.removeEventListener('change', systemChange),
    escape: () => {
      if (panel.hidden) return false
      toggle(false)
      return true
    },
    resize: (by: number) => {
      changeStyle({
        fontSize: Math.max(16, Math.min(32, resolve(a, current()).style.fontSize + by)),
      })
      form()
    },
    toggleSource: () => {
      a.mode = a.mode === 'solo' ? 'both' : 'solo'
      save(true)
    },
  }
}
