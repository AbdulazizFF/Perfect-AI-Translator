import { t, locale } from '../i18n/locale'
import { fontFor, type FontMap } from '../themes/fonts'
import { detect } from '../core/reader'
import { direction } from '../core/direction'
import { appearancePanel } from '../themes/panel'
import type { Appearance } from '../themes/engine'
import css from '../themes/reader.css?inline'
import {
  projectCode,
  copyButton,
  toMarkdown,
  formatInline,
  fragments,
  type Fragment,
} from './markdown'
interface Output {
  inline?: Fragment[]
  text: string
  output: HTMLElement
  target: string
  original: string
  stale: boolean
  partial: boolean
}

type Read = (element: HTMLElement) => string

// A projection of visible content. Never clone page markup, event handlers or remote frames.
export function readingLayer(
  outputs: ReadonlyMap<HTMLElement, Output>,
  blocks: string,
  excluded: string,
  read: Read,
  smart: () => boolean,
  fonts: () => FontMap,
) {
  let article: HTMLElement | undefined
  let close: (() => void) | undefined
  let refresh: (() => void) | undefined

  function open(appearance: Appearance) {
    if (close) {
      close()
      return false
    }
    const host = document.createElement('div')
    host.dataset.translatorReader = ''
    const root = host.attachShadow({ mode: 'open' })
    function make<K extends keyof HTMLElementTagNameMap>(tag: K, parent: Node, text?: string) {
      const el = document.createElement(tag)
      if (text !== undefined) el.textContent = text
      parent.appendChild(el)
      return el
    }
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [sheet]
    const dialog = make('dialog', root)
    dialog.dir = locale() === 'ar' ? 'rtl' : 'ltr'
    dialog.lang = locale()
    dialog.setAttribute('aria-label', t('وضع القراءة'))

    const header = make('header', dialog)
    const nav = make('nav', header)
    make('strong', nav, t('وضع القراءة'))
    const bar = make('progress', header)
    bar.max = 1
    bar.setAttribute('aria-label', t('تقدّم القراءة'))
    const main = make('main', dialog)

    const source = make('small', main, location.hostname)
    source.style.cssText =
      'text-align:right;letter-spacing:.05em;color:var(--accent);font-weight:bold'
    source.dir = 'ltr'
    const hint = make('small', main)

    function button(label: string, action: () => void, parent: HTMLElement = nav) {
      const b = make('button', parent, label)
      b.onclick = action
      return b
    }
    const toggle = button(t('عرض الأصل'), () => panel.toggleSource())
    button('−', () => panel.resize(-2)).setAttribute('aria-label', t('تصغير الخط'))
    button('+', () => panel.resize(2)).setAttribute('aria-label', t('تكبير الخط'))
    const panel = appearancePanel(dialog, main, nav, appearance, progress)
    copyButton(nav, t('نسخ Markdown'), () => toMarkdown(main))
    button(t('إغلاق ×'), () => close?.())
    function progress() {
      bar.value = dialog.scrollTop / Math.max(1, dialog.scrollHeight - dialog.clientHeight)
    }
    dialog.onscroll = progress
    dialog.addEventListener('load', progress, true)
    const restoreMedia: (() => void)[] = []
    const rows = new Map<HTMLElement, { pair: HTMLElement; value: string }>()
    const scope =
      document.querySelector<HTMLElement>(
        'article.markdown-body, .markdown-body, [itemprop="articleBody"]',
      ) ??
      document.querySelector<HTMLElement>('main,[role=main]') ??
      (document.querySelectorAll('article').length === 1
        ? document.querySelector<HTMLElement>('article')
        : null) ??
      document.body
    article = scope
    const candidates = [
      scope,
      ...scope.querySelectorAll<HTMLElement>(blocks + ',img,video,iframe,pre'),
    ]
    const tables = new Map<Element, HTMLElement>()
    const media: [HTMLElement, HTMLElement][] = []
    for (const el of candidates) {
      if (el.closest('nav,aside,footer,[role=navigation],[data-ai-translation]')) continue
      if (el.matches('pre')) {
        if (
          !el.parentElement?.closest(excluded) &&
          !el.matches('[hidden],[inert],[aria-hidden=true],[contenteditable]') &&
          el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          projectCode(main, el)
        continue
      }
      if (el.matches('img,video,iframe')) {
        if (
          el.parentElement?.closest(excluded) ||
          el.hidden ||
          !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          continue
        if (el instanceof HTMLImageElement && el.width < 64 && el.height < 64) continue
        const figure = make('figure', main)
        if (
          el instanceof HTMLImageElement &&
          el.currentSrc &&
          /^(https?:|blob:|data:image\/)/i.test(el.currentSrc)
        ) {
          const image = make('img', figure)
          image.alt = el.alt
          image.referrerPolicy = 'no-referrer'
          image.loading = 'lazy'
          image.src = el.currentSrc
        } else if (el instanceof HTMLVideoElement && 'moveBefore' in figure)
          media.push([el, figure])
        else
          button(
            t('عرض الوسائط في الصفحة'),
            () => {
              close?.()
              el.scrollIntoView({ block: 'center' })
            },
            figure,
          )
        continue
      }
      const item = outputs.get(el)
      if (!item && el.closest(excluded)) continue
      const text = item && !item.partial ? item.text : read(el)
      const inline =
        !text &&
        Array.from(el.querySelectorAll<HTMLElement>('code,kbd,samp')).some(
          (c) =>
            c.parentElement?.closest(blocks) === el &&
            !c.parentElement?.closest(excluded) &&
            c.checkVisibility(),
        )
      if (!text && !inline) continue
      let parent: HTMLElement = main
      const cell = el.closest('th,td'),
        table = cell?.closest('table'),
        tr = cell?.closest('tr')
      if (cell && table && tr) {
        if (!tables.has(table)) tables.set(table, make('table', main))
        if (!tables.has(tr)) tables.set(tr, make('tr', tables.get(table)!))
        if (!tables.has(cell))
          tables.set(cell, make(cell.matches('td') ? 'td' : 'th', tables.get(tr)!))
        parent = tables.get(cell)!
      }
      const pair = make('section', parent)
      if (el.closest('blockquote')) pair.classList.add('quote')
      if (el.matches('li') || el.matches('li>p:first-child')) pair.classList.add('bullet')
      rows.set(el, { pair, value: '' })
    }
    document.documentElement.append(host)
    for (const [el, figure] of media) {
      const marker = document.createComment('reader')
      const controls = el.hasAttribute('controls')
      el.before(marker)
      try {
        figure.moveBefore(el, null)
        el.setAttribute('controls', '')
        restoreMedia.push(() => {
          if (!controls) el.removeAttribute('controls')
          if (marker.parentElement && el.parentElement === figure) {
            try {
              marker.parentElement.moveBefore(el, marker)
            } catch {
              marker.before(el)
            }
          }
          marker.remove()
        })
      } catch {
        marker.remove()
        button(
          t('عرض الفيديو في الصفحة'),
          () => {
            close?.()
            el.scrollIntoView({ block: 'center' })
          },
          figure,
        )
      }
    }
    refresh = () => {
      const map = fonts()
      dialog.style.setProperty('--ui-font', fontFor(map, locale()) || 'system-ui,sans-serif')
      for (const part of main.querySelectorAll<HTMLElement>(
        'article :is(p,h1,h2,h3,h4,h5,h6,li,td,th)',
      )) {
        const lang = detect(part.textContent ?? '')
        part.style.fontFamily = fontFor(map, lang)
        part.dir = direction(part.textContent ?? '', lang, smart())
      }
      let translated = 0
      for (const [el, row] of rows) {
        const entry = outputs.get(el)
        const item =
          entry &&
          !entry.stale &&
          entry.output.isConnected &&
          el.isConnected &&
          el.textContent === entry.original
            ? entry
            : undefined
        const text = item?.text ?? (el.isConnected ? read(el) : '')
        const value = item?.output.textContent ?? ''
        if (value) translated++
        const originalLanguage = detect(text, el.closest('[lang]')?.getAttribute('lang'))
        const font = fontFor(fonts(), item?.target ?? originalLanguage)
        const originalFont = fontFor(fonts(), originalLanguage)
        const key = JSON.stringify([text, value, smart(), font, originalFont])
        if (row.value === key) continue
        row.value = key
        row.pair.replaceChildren()
        const tag = /^H[1-6]$/.test(el.tagName) ? (el.tagName.toLowerCase() as 'h1') : 'p'
        const title = make(tag, row.pair)
        const pieces = item?.inline ?? fragments(el, blocks, excluded)
        formatInline(pieces, title, value || text, !!value)
        title.dir = direction(value || text, item?.target ?? '', smart())
        row.pair.dir = title.dir
        row.pair.tabIndex = appearance.mode === 'hover' ? 0 : -1
        title.style.fontFamily = font
        if (item) title.lang = item.target
        else if (originalLanguage === 'ar') title.dataset.arabic = ''
        if (value) {
          const original = make('p', row.pair)
          formatInline(pieces, original, text, false)
          original.className = 'source'
          original.style.fontFamily = originalFont
          original.dir = direction(text, '', smart())
        }
      }
      toggle.hidden = !translated
      hint.textContent = translated ? '' : t('لإظهار الترجمة، افتح الإضافة واختر ترجمة الصفحة.')
      progress()
    }
    close = () => {
      panel.dispose()
      article = undefined
      close = undefined
      refresh = undefined
      for (const restore of restoreMedia) restore()
      removal.disconnect()
      dialog.close()
      host.remove()
    }
    const removal = new MutationObserver(() => {
      if (!host.isConnected) close?.()
    })
    removal.observe(document.documentElement, { childList: true })
    dialog.oncancel = (e) => {
      e.preventDefault()
      if (!panel.escape()) close?.()
    }
    refresh()
    dialog.showModal()
    progress()
    return true
  }
  return { open, article: () => article, close: () => close?.(), update: () => refresh?.() }
}
