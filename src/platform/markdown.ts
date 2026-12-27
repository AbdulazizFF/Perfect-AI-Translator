import { t } from '../i18n/locale'
import { marked, type Token } from 'marked'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import sql from 'highlight.js/lib/languages/sql'
for (const [name, language] of Object.entries({
  javascript,
  typescript,
  python,
  bash,
  json,
  css,
  xml,
  sql,
}))
  hljs.registerLanguage(name, language)

function node(parent: Node, tag: string, text?: string) {
  const child = document.createElement(tag)
  if (text !== undefined) child.textContent = text
  parent.appendChild(child)
  return child
}
export function copyButton(parent: HTMLElement, label: string, value: () => string) {
  const button = node(parent, 'button', label)
  button.onclick = async (event) => {
    if (!event.isTrusted) return
    try {
      await navigator.clipboard.writeText(value())
      button.textContent = t('تم النسخ')
    } catch {
      button.textContent = t('تعذّر النسخ')
    }
    setTimeout(() => (button.textContent = label), 1600)
  }
}
function codeBlock(parent: HTMLElement, text: string, language = '') {
  const box = node(parent, 'div')
  box.className = 'snippet'
  const head = node(box, 'div')
  const lang = language.match(/^[\w+#.-]{1,32}/)?.[0] ?? ''
  node(head, 'span', lang || 'Code').dir = 'ltr'
  copyButton(head, t('نسخ الكود'), () => text)
  const pre = node(box, 'pre')
  pre.dir = 'ltr'
  pre.tabIndex = 0
  pre.dataset.language = lang
  const code = node(pre, 'code')
  // Accept only highlighting spans. Never parse arbitrary HTML from a document or model.
  if (lang && text.length < 30000 && hljs.getLanguage(lang)) {
    let target = code
    try {
      const output = hljs.highlight(text, { language: lang }).value
      for (const part of output.split(/(<span class="[\w -]+">|<\/span>)/)) {
        if (part.startsWith('<span class="')) {
          target = node(target, 'span')
          target.className = part.slice(13, -2)
        } else if (part === '</span>') target = target.parentElement ?? code
        else
          target.append(
            part
              .replaceAll('&lt;', '<')
              .replaceAll('&gt;', '>')
              .replaceAll('&quot;', '"')
              .replaceAll('&#x27;', "'")
              .replaceAll('&amp;', '&'),
          )
      }
    } catch {}
  }
  if (code.textContent !== text) code.textContent = text
}
function link(parent: HTMLElement, url: string) {
  try {
    const parsed = new URL(url, location.href)
    if (/^https?:$/.test(parsed.protocol)) {
      const a = node(parent, 'a') as HTMLAnchorElement
      a.href = parsed.href
      a.rel = 'noopener noreferrer'
      a.target = '_blank'
      return a
    }
  } catch {}
  return node(parent, 'span')
}
function render(parent: HTMLElement, tokens: Token[], depth = 0) {
  if (depth > 24) throw Error()
  for (const t of tokens) {
    switch (t.type) {
      case 'space':
        break
      case 'code':
        codeBlock(parent, t.text, t.lang)
        break
      case 'codespan':
        node(parent, 'code', t.text).dir = 'ltr'
        break
      case 'hr':
      case 'br':
        node(parent, t.type)
        break
      case 'list': {
        const list = node(parent, t.ordered ? 'ol' : 'ul')
        for (const item of t.items) render(node(list, 'li'), item.tokens, depth + 1)
        break
      }
      case 'table': {
        const table = node(parent, 'table')
        for (const [i, row] of [t.header, ...t.rows].entries()) {
          const tr = node(table, 'tr')
          for (const cell of row) render(node(tr, i ? 'td' : 'th'), cell.tokens, depth + 1)
        }
        break
      }
      case 'heading':
      case 'paragraph':
      case 'blockquote':
      case 'strong':
      case 'em':
      case 'del':
      case 'link': {
        const child =
          t.type === 'link'
            ? link(parent, t.href)
            : node(
                parent,
                t.type === 'heading' ? 'h' + t.depth : t.type === 'paragraph' ? 'p' : t.type,
              )
        if (['heading', 'paragraph'].includes(t.type)) child.dir = 'auto'
        render(child, t.tokens ?? [], depth + 1)
        break
      }
      case 'text':
        if (t.tokens) render(parent, t.tokens, depth + 1)
        else parent.append(t.text)
        break
      default:
        parent.append(t.raw)
    }
  }
}
export function projectCode(parent: HTMLElement, pre: HTMLElement) {
  const source = pre.querySelector(':scope > code:only-child') ?? pre
  if (
    source !== pre &&
    !source.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  )
    return
  const label = [source.className, pre.className, pre.parentElement?.className].join(' ')
  const lang =
    label.match(/(?:language-|lang-|highlight-source-)([\w+#.-]+)/i)?.[1] ??
    pre.dataset.language ??
    ''
  const text = visibleCode(source as HTMLElement)
  if (!text.trim()) return
  if (
    (/^(md|markdown)$/i.test(lang) || (/\.md(?:own)?$/i.test(location.pathname) && !lang)) &&
    text.length < 300000
  ) {
    const article = document.createElement('article')
    try {
      render(article, marked.lexer(text))
      parent.append(article)
      return
    } catch {}
  }
  codeBlock(parent, text, lang)
}
export function visibleCode(source: HTMLElement) {
  let text = ''
  function walk(el: HTMLElement) {
    for (const c of el.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) text += c.textContent
      if (
        !(c instanceof HTMLElement) ||
        c.matches(
          'button,script,style,textarea,input,select,[hidden],[aria-hidden=true],[inert],.line-number,[data-ai-translation]',
        )
      )
        continue
      if (c.tagName === 'BR') {
        text += '\n'
        continue
      }
      const style = getComputedStyle(c)
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
        continue
      walk(c)
      if (style.display === 'block' && !text.endsWith('\n')) text += '\n'
    }
  }
  walk(source)
  return text
}
export type Fragment = { tag: string; value: string; href?: string; prefix?: string }
export function fragments(el: HTMLElement, blocks: string, excluded: string) {
  const pieces: Fragment[] = []
  for (const part of el.querySelectorAll<HTMLElement>('code,kbd,samp,a,strong,em,b,i')) {
    if (
      part.parentElement?.closest(blocks) !== el ||
      part.parentElement?.closest(excluded) ||
      part.matches('[aria-hidden=true],[hidden],[inert]') ||
      part.querySelector('code,kbd,samp') ||
      !part.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      continue
    const value = visibleCode(part).trim()
    if (!value) continue
    if (part.matches('code,kbd,samp')) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.setEndBefore(part)
      let prefix = range.toString()
      for (const c of pieces) if (c.tag === 'code') prefix = prefix.replace(c.value, '')
      pieces.push({ tag: 'code', value, prefix: prefix.replace(/\s+/g, ' ').trim() })
    } else
      pieces.push({
        tag: part.localName,
        value,
        href: part instanceof HTMLAnchorElement ? part.href : undefined,
      })
  }
  return pieces
}
export function formatInline(
  pieces: Fragment[],
  dest: HTMLElement,
  text: string,
  translated: boolean,
) {
  let offset = 0
  const missing: string[] = []
  for (const part of pieces) {
    const { tag, value } = part
    if (tag === 'code' && !translated) {
      const prefix = part.prefix ?? ''
      if (text.startsWith(prefix) && prefix.length >= offset) {
        dest.append(text.slice(offset, prefix.length) + ' ')
        node(dest, 'code', value).dir = 'ltr'
        offset = prefix.length
        continue
      }
    }
    const at = text.indexOf(value, offset)
    if (at < 0) {
      if (tag === 'code') missing.push(value)
      continue
    }
    dest.append(text.slice(offset, at))
    offset = at + value.length
    if (tag === 'code') node(dest, 'code', value).dir = 'ltr'
    else if (part.href) link(dest, part.href).textContent = value
    else node(dest, tag, value)
  }
  dest.append(text.slice(offset))
  for (const value of missing) {
    dest.append(' ')
    node(dest, 'code', value).dir = 'ltr'
  }
}
export function toMarkdown(main: HTMLElement) {
  function serialize(n: Node): string {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ''
    if (
      !(n instanceof HTMLElement) ||
      n.matches('button,small,figure,div.snippet>div') ||
      getComputedStyle(n).display === 'none'
    )
      return ''
    if (n.matches('pre')) {
      const text = n.textContent ?? ''
      const fence = '`'.repeat(
        Math.max(3, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length + 1)),
      )
      return '\n\n' + fence + (n.dataset.language ?? '') + '\n' + text + '\n' + fence + '\n\n'
    }
    const body = Array.from(n.childNodes, serialize).join('')
    if (/^H[1-6]$/.test(n.tagName)) return '#'.repeat(Number(n.tagName[1])) + ' ' + body + '\n\n'
    if (n.tagName === 'CODE') return '`' + body + '`'
    if (n.tagName === 'A') return '[' + body + '](' + (n as HTMLAnchorElement).href + ')'
    if (n.matches('strong,b')) return '**' + body + '**'
    if (n.matches('em,i')) return '*' + body + '*'
    if (n.tagName === 'P') return body + '\n\n'
    if (n.matches('blockquote,.quote')) return '> ' + body
    if (n.matches('li,.bullet')) return '- ' + body + '\n'
    return body
  }
  return serialize(main).trim()
}
