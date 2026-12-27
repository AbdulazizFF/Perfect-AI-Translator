import { t, setLocale } from '../src/i18n/locale'
import { fontFor, type FontMap } from '../src/themes/fonts'
import { fragments, type Fragment } from '../src/platform/markdown'
import { direction } from '../src/core/direction'
import { readingLayer } from '../src/platform/reading-layer'
import type { Match } from '../src/core/terms'
import { detect, type Reading } from '../src/core/reader'
import type { ReaderCommand } from '../src/contracts/messages'
import type { Segment } from '../src/core/plan'

const excluded = [
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'form',
  'pre',
  'code',
  'kbd',
  'samp',
  'script',
  'style',
  'template',
  'noscript',
  'svg',
  'canvas',
  'video',
  'audio',
  'iframe',
  '[hidden]',
  '[inert]',
  '[aria-hidden="true" i]',
  '[contenteditable]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[data-ai-translation]',
  '[data-translator-reader]',
].join(',')

type Geometry = Map<Element, { style: CSSStyleDeclaration; box?: DOMRect }>
function visible(node: Text, geometry: Geometry) {
  const parent = node.parentElement
  if (!parent || parent.closest(excluded) || parent.isContentEditable) return false
  const range = document.createRange()
  range.selectNodeContents(node)
  const rect = range.getBoundingClientRect()
  if (!rect.width || !rect.height || rect.right <= 0 || rect.bottom + scrollY <= 0) return false
  for (let el: Element | null = parent; el; el = el.parentElement) {
    let metrics = geometry.get(el)
    if (!metrics) {
      metrics = { style: getComputedStyle(el) }
      geometry.set(el, metrics)
    }
    const { style } = metrics
    if (
      style.visibility !== 'visible' ||
      style.opacity === '0' ||
      style.contentVisibility === 'hidden' ||
      // Ranges can include the invisible suffix of a truncated line.
      style.textOverflow === 'ellipsis' ||
      style.webkitLineClamp !== 'none' ||
      style.clip !== 'auto' ||
      style.clipPath !== 'none' ||
      style.fontSize === '0px' ||
      [style.color, style.webkitTextFillColor].some(
        (c) => c.startsWith('rgba(') && c.endsWith(', 0)'),
      )
    )
      return false
    if (style.overflow !== 'visible' && style.overflow !== 'auto') {
      const box = (metrics.box ??= el.getBoundingClientRect())
      if (
        box.width <= 1 ||
        box.height <= 1 ||
        rect.right <= box.left ||
        rect.left >= box.right ||
        rect.top >= box.bottom ||
        rect.bottom <= box.top
      )
        return false
    }
  }
  return true
}

const blocks =
  'h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,figcaption,td,th,div,section,article,main,body'
const distractions = 'nav,aside,footer,[role=navigation]'
function read(
  element: Element,
  range?: Range,
  geometry: Geometry = new Map(),
  articleOnly = false,
) {
  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node instanceof Element)
          return node.matches(excluded) ||
            (articleOnly && node.matches(distractions)) ||
            (!range && node.matches(blocks))
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP
        return NodeFilter.FILTER_ACCEPT
      },
    },
  )
  let text = ''
  for (let node = walker.nextNode() as Text; node; node = walker.nextNode() as Text) {
    if (!node.data.trim() && !text) continue
    if (range && !range.intersectsNode(node)) continue
    if (!visible(node, geometry)) continue
    text += node.data.slice(
      range?.startContainer === node ? range.startOffset : 0,
      range?.endContainer === node ? range.endOffset : undefined,
    )
  }
  return text.replace(/\s+/gu, ' ').trim()
}

interface Candidate {
  element: HTMLElement
  segment: Segment
  range?: Range
}

function selection(reading: Reading): Candidate | undefined {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0).cloneRange()
  const common = range.commonAncestorContainer
  const element = (common instanceof Element ? common : common.parentElement)?.closest<HTMLElement>(
    blocks,
  )
  if (!element) return
  const text = read(element, range)
  const language = reading.source || detect(text, element.closest('[lang]')?.getAttribute('lang'))
  if (text && language.split('-')[0] !== reading.target.split('-')[0])
    return { element, segment: { text, language, clues: [] }, range }
}

const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
type Scan = Extract<ReaderCommand, { kind: 'scan' }>
function scan(
  options: Scan,
  seen: WeakMap<HTMLElement, string>,
  outputs: ReadonlyMap<HTMLElement, { hidden: boolean; original: string; text: string }>,
  retry?: HTMLElement,
  article?: HTMLElement,
): Candidate[] {
  const { reading, batchSize, sourceLimit } = options
  if (reading.scope === 'selection') {
    const candidate = selection(reading)
    return candidate ? [candidate] : []
  }
  const geometry: Geometry = new Map()
  let heading = '',
    headingLanguage = ''
  let prior: string[] = []
  let fallback: Candidate | undefined
  const selected: Candidate[] = []
  const after: string[] = []
  let total = 0
  const elements = article
    ? [article, ...article.querySelectorAll<HTMLElement>(blocks)]
    : document.querySelectorAll<HTMLElement>(blocks)
  for (const element of elements) {
    if (article && element.closest(distractions)) continue
    // Reuse only the approved, filtered source when our own view hides it.
    const item = outputs.get(element)
    const cached =
      item?.hidden &&
      (element.hidden || element.firstElementChild?.hasAttribute('data-ai-original')) &&
      item.original === element.textContent
    if (cached ? element.parentElement?.closest(excluded) : element.closest(excluded)) continue
    const title = /^H[1-6]$/.test(element.tagName)
    if (reading.scope === 'passage' && !title && element.tagName !== 'P' && !retry) continue
    const text = cached ? item.text : read(element, undefined, geometry, !!article)
    if (!text) continue
    const translated = !!item || seen.get(element) === text
    const language = reading.source || detect(text, element.closest('[lang]')?.getAttribute('lang'))
    const candidate = { element, segment: { text, language, clues: [] } }
    if (title && reading.fast && translated && !selected.length) {
      heading = text
      headingLanguage = language
      prior = []
      continue
    }
    if (title && !reading.fast) {
      if (selected.length) break
      heading = text
      headingLanguage = language
      prior = []
      if (retry === element) return [candidate]
      if (
        !retry &&
        !translated &&
        reading.scope === 'page' &&
        language.split('-')[0] !== reading.target.split('-')[0]
      )
        fallback ??= candidate
      continue
    }
    if (selected.length && selected[0]!.segment.language !== language) break
    if (language !== headingLanguage) {
      heading = ''
      headingLanguage = language
      prior = []
    }
    if (
      !selected.length &&
      (retry
        ? element !== retry
        : translated || language.split('-')[0] === reading.target.split('-')[0])
    ) {
      for (const sentence of sentences.segment(text)) {
        prior.push(sentence.segment.trim())
        if (prior.length > 3) prior.shift()
      }
      continue
    }
    if (
      !selected.length ||
      (!after.length &&
        !translated &&
        selected.length < batchSize &&
        total + text.length <= sourceLimit)
    ) {
      selected.push(candidate)
      total += text.length
    } else {
      for (const sentence of sentences.segment(text)) {
        after.push(sentence.segment.trim())
        if (after.length === 3) break
      }
      if (after.length === 3) break
    }
  }
  if (!selected.length) return fallback ? [fallback] : []
  const segment = selected[0]!.segment
  segment.clues = [heading, prior.at(-1) ?? '', after[0] ?? '']
  segment.distant = [...prior.slice(0, -1).reverse(), ...after.slice(1)]
  if (selected.length > 1) segment.following = selected.slice(1).map((c) => c.segment.text)
  return selected
}

export default defineContentScript({
  registration: 'runtime',
  main() {
    const world = globalThis as typeof globalThis & { readerReady?: boolean }
    if (world.readerReady) return
    world.readerReady = true
    let selected: Candidate[] = []
    let options: Scan
    let retry: HTMLElement | undefined
    let preferred = ''
    let id = '',
      url = '',
      only = false

    let seen = new WeakMap<HTMLElement, string>()
    const outputs = new Map<
      HTMLElement,
      {
        inline?: Fragment[]
        output: HTMLElement
        original: string
        hidden: boolean
        partial: boolean
        terms: Match[]
        stale: boolean
        key: string
        contexts: string[]
        text: string
        profile: string
        language: string
        target: string
      }
    >()
    let fonts: FontMap = {}
    let smart = false
    const layer = readingLayer(
      outputs,
      blocks,
      excluded,
      (el) => read(el, undefined, new Map(), true),
      () => smart,
      () => fonts,
    )
    let timer: ReturnType<typeof setTimeout> | undefined
    // Keep the page layout untouched until all reviewed batches are ready.
    const pending = new Map<HTMLElement, () => (() => void) | undefined>()
    let article: HTMLElement | undefined
    let watchingPage = false
    function stop() {
      for (const element of pending.keys()) seen.delete(element)
      pending.clear()
      watchingPage = false
      if (!outputs.size) observer.disconnect()
      removeEventListener('scroll', schedule, true)
      clearTimeout(timer)
      timer = undefined
      selected = []
      retry = undefined
      id = ''
    }
    function schedule() {
      if (timer || !id || !watchingPage) return
      timer = setTimeout(async () => {
        timer = undefined
        const current = id
        const active = await chrome.runtime.sendMessage({ kind: 'wake', id }).catch(() => false)
        if (!active && id === current) stop()
      }, 150)
    }
    // A sibling of a table cell becomes an anonymous column. Keep structural
    // elements in place and hide only their original contents when needed.
    const originals = new Map<HTMLElement, HTMLElement>()
    function original(element: HTMLElement) {
      return originals.get(element) ?? element
    }
    function unwrap(element: HTMLElement) {
      const wrapper = originals.get(element)
      if (wrapper?.parentNode === element) wrapper.replaceWith(...wrapper.childNodes)
      originals.delete(element)
    }
    function hideable(element: HTMLElement) {
      return (
        !element.matches('body') &&
        !element.querySelector('img,video,audio,iframe,button,input,textarea,select,canvas') &&
        !original(element).querySelector(blocks) &&
        !element.contains(document.activeElement)
      )
    }
    const observer = new MutationObserver((changes) => {
      let removed = false
      if (
        changes.every(
          (change) =>
            change.type === 'childList' &&
            change.addedNodes.length > 0 &&
            Array.from(change.addedNodes).every(
              (node) => node instanceof Element && node.hasAttribute('data-ai-translation'),
            ),
        )
      )
        return
      for (const [element, item] of outputs) {
        if (
          !element.isConnected ||
          (!item.stale && !item.output.isConnected) ||
          item.original !== element.textContent
        ) {
          if (item.hidden) original(element).hidden = false
          // Changes confined to excluded descendants do not change the translation.
          if (
            element.isConnected &&
            item.output.isConnected &&
            !item.partial &&
            read(element) === item.text
          ) {
            item.original = element.textContent
            if (item.hidden) original(element).hidden = true
            continue
          }
          item.output.remove()
          unwrap(element)
          outputs.delete(element)
          removed = true
        }
      }
      if (removed) layer.update()
      schedule()
    })
    function view(value: boolean) {
      only = value
      const anchor = Array.from(outputs.values()).find(
        ({ output }) => output.getBoundingClientRect().bottom > 0,
      )?.output
      const top = anchor?.getBoundingClientRect().top
      for (const [element, item] of outputs) {
        const hide = !item.stale && element !== retry && only && !item.partial && hideable(element)
        if (item.hidden !== hide && (item.hidden || !original(element).hidden)) {
          original(element).hidden = item.hidden = hide
        }
      }
      if (anchor && top !== undefined && scrollY)
        scrollBy({ top: anchor.getBoundingClientRect().top - top, behavior: 'instant' })
    }
    function restore() {
      stop()
      for (const [element, item] of outputs) {
        if (item.hidden) original(element).hidden = false
        item.output.remove()
        unwrap(element)
      }
      outputs.clear()
      observer.disconnect()
      seen = new WeakMap()
    }
    function valid(item: Candidate) {
      return (
        item.element.isConnected &&
        read(item.element, item.range, new Map(), !!article) === item.segment.text
      )
    }
    function layout(element: HTMLElement) {
      const parent = element.parentElement
      return {
        fontSize: getComputedStyle(element).fontSize,
        inside:
          element.matches('td,th,li,dt,dd') ||
          (parent && /flex|grid/.test(getComputedStyle(parent).display)),
      }
    }
    function show(
      item: Candidate,
      translation: string,
      command: Extract<ReaderCommand, { kind: 'show' }>,
      { fontSize, inside } = layout(item.element),
    ) {
      const { target, contexts, profile } = command
      const key = crypto.randomUUID()
      const output = document.createElement('div')
      output.dataset.aiTranslation = ''
      output.dir = direction(translation, target, smart)
      output.lang = target
      output.style.cssText =
        'border-inline-start:3px solid #126448;padding-inline-start:14px;line-height:1.65;unicode-bidi:isolate;overflow-wrap:break-word;text-align:start;white-space:normal;min-width:0;max-width:100%;box-sizing:border-box'
      output.style.fontSize = fontSize
      output.style.fontFamily = fontFor(fonts, target)
      output.textContent = translation
      if (!item.range) {
        output.tabIndex = 0
        output.title = t('اضغط لتحديد هذه الفقرة ثم افتح الإضافة لمراجعة القرائن')
        const choose = () => {
          preferred = key
        }
        output.addEventListener('focus', choose)
        output.addEventListener('click', choose)
      }
      const element = item.element
      // Never hide surrounding content for a partial selection or a container.
      const inline = element.querySelector('code,kbd,samp,a,strong,em,b,i')
        ? fragments(element, blocks, excluded)
        : undefined
      const hidden = only && !item.range && hideable(element)
      if (inside && !element.querySelector(blocks)) {
        const wrapper = document.createElement('span')
        wrapper.dataset.aiOriginal = ''
        wrapper.append(...Array.from(element.childNodes))
        element.append(wrapper)
        originals.set(element, wrapper)
      }
      if (hidden) original(element).hidden = true
      if (inside || element.matches('body')) element.append(output)
      else element.after(output)
      outputs.set(element, {
        inline,
        output,
        original: element.textContent,
        hidden,
        partial: !!item.range,
        stale: false,
        terms: command.terms,
        key,
        contexts,
        profile,
        text: item.segment.text,
        language: item.segment.language,
        target,
      })
      seen.set(element, item.segment.text)
    }
    addEventListener('pagehide', () => {
      layer.close()
      restore()
    })
    chrome.runtime.onMessage.addListener((command: ReaderCommand, sender, respond) => {
      if (sender.id !== chrome.runtime.id || sender.tab) return
      if (command.kind === 'fonts') {
        fonts = command.fonts
        for (const { output, target } of outputs.values())
          output.style.fontFamily = fontFor(fonts, target)
        layer.update()
        respond(true)
      } else if (command.kind === 'direction') {
        smart = command.smart
        for (const { output, target } of outputs.values())
          output.dir = direction(output.textContent ?? '', target, smart)
        layer.update()
        respond(true)
      } else if (command.kind === 'reader') {
        setLocale(command.locale)
        smart = command.smart
        fonts = command.fonts
        respond(layer.open(command.appearance))
      } else if (command.kind === 'restore') {
        layer.close()
        restore()
        respond(true)
      } else if (command.kind === 'invalidate') {
        for (const [element, item] of outputs) {
          if (!command.keys.includes(item.key)) continue
          if (item.hidden) original(element).hidden = item.hidden = false
          item.output.remove()
          unwrap(element)
          item.original = element.textContent
          item.stale = true
        }
        layer.update()
        respond(true)
      } else if (command.kind === 'history') {
        respond(
          [...outputs]
            .filter(
              ([el, v]) =>
                (command.includePartial || !v.partial) &&
                el.isConnected &&
                (v.output.isConnected || v.stale) &&
                el.textContent === v.original,
            )
            .map(([, v]) => ({
              key: v.key,
              stale: v.stale,
              terms: v.terms,
              text: v.text,
              contexts: v.contexts,
              profile: v.profile,
              language: v.language,
              target: v.target,
              preferred: v.key === preferred,
            })),
        )
      } else if (command.kind === 'state') respond({ id, only })
      else if (command.kind === 'view') {
        view(command.only)
        respond(true)
      } else if (command.kind === 'scan') {
        if (command.locale) setLocale(command.locale)
        fonts = command.fonts ?? fonts
        smart = command.smart ?? smart
        stop()
        retry = undefined
        if (command.retry) {
          if (url !== location.href) return respond(false)
          const found = [...outputs].find(([, v]) => v.key === command.retry && !v.partial)
          if (!found) return respond(false)
          const [element, item] = found
          if (item.original !== element.textContent || !element.isConnected) return respond(false)
          retry = element
          if (item.hidden) original(element).hidden = item.hidden = false
          if (item.stale && read(element) !== item.text) return respond(false)
        } else if (
          command.resume &&
          url === location.href &&
          options?.reading.target === command.reading.target &&
          options.reading.source === command.reading.source &&
          options.reading.scope === 'page'
        ) {
          // Keep rendered results, never skip a staged batch lost to worker shutdown.
          seen = new WeakMap()
        } else restore()
        url = location.href
        options = command
        article = command.reading.scope === 'page' ? layer.article() : undefined
        selected = scan(options, seen, outputs, retry, article)
        id = command.id
        respond(selected[0] ? { ...selected[0].segment, article: !!article } : null)
      } else if (
        !('id' in command) ||
        command.id !== id ||
        (url !== location.href && command.kind !== 'stop')
      ) {
        respond(false)
      } else if (command.kind === 'stop') {
        stop()
        respond(true)
      } else if (command.kind === 'flush') {
        // Read and validate all geometry before mutating the DOM to avoid layout thrashing.
        const renders = Array.from(pending.values(), (prepare) => prepare())
        for (const render of renders) render?.()
        pending.clear()
        layer.update()
        respond(renders.some(Boolean))
      } else if (command.kind === 'next') {
        selected = scan(options, seen, outputs, retry, article)
        respond(selected[0] ? { ...selected[0].segment, article: !!article } : null)
      } else if (!selected.length || !selected.every(valid)) respond(false)
      else if (command.kind === 'skip') {
        for (const c of selected) seen.set(c.element, c.segment.text)
        selected = []
        respond(true)
      } else if (command.kind === 'show') {
        if (command.translations.length !== selected.length) return respond(false)
        if (retry) {
          outputs.get(retry)?.output.remove()
          unwrap(retry)
        }
        selected.forEach((candidate, index) => {
          const translation = command.translations[index]!
          if (!options.reading.fast) return show(candidate, translation, command)
          seen.set(candidate.element, candidate.segment.text)
          pending.set(candidate.element, () => {
            if (!valid(candidate)) {
              seen.delete(candidate.element)
              return
            }
            const style = layout(candidate.element)
            return () => show(candidate, translation, command, style)
          })
        })
        if (!options.reading.fast) layer.update()
        selected = []
        retry = undefined
        respond(true)
      } else {
        const current = scan(options, seen, outputs, retry, article)
        if (
          current.length !== selected.length ||
          current.some(
            (c, i) =>
              c.element !== selected[i]?.element ||
              JSON.stringify(c.segment) !== JSON.stringify(selected[i]?.segment),
          )
        )
          return respond(false)
        // Output cleanup outlives a job. Only a running page job may wake the worker.
        watchingPage = options.reading.scope === 'page'
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
          ...(watchingPage && {
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'lang'],
          }),
        })
        if (watchingPage) addEventListener('scroll', schedule, true)
        respond(true)
      }
    })
  },
})
