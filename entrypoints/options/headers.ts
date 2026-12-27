import { t, translatedMessage } from '../../src/i18n/locale'
import { field } from '../../src/platform/ui'
import { Problem } from '../../src/core/problem'
import { type Header, secretKey, validateHeaders } from '../../src/core/headers'
import type { Connection } from '../../src/core/config'

export function headerEditor(render: () => void) {
  const container = field('headers')
  const rows = () => Array.from(container.querySelectorAll('section'))
  function add(header?: Header, saved = false, imported = false) {
    const template = document.querySelector<HTMLTemplateElement>('#headerTemplate')!
    const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement
    const input = (key: string) => row.querySelector<HTMLInputElement>('.' + key)!
    const name = input('name'),
      source = input('source'),
      secret = input('secret'),
      prefix = input('prefix'),
      literal = input('literal'),
      override = input('override')
    if (header) {
      name.value = header.name
      source.value = header.source
      literal.value = header.value ?? ''
      prefix.value = header.prefix ?? ''
      input('enabled').checked = header.enabled !== false
      override.checked = !imported && !!header.override
      if (saved && header.source === 'secret' && header.enabled !== false)
        secret.placeholder = t('اتركه فارغًا للاحتفاظ بالسر المحفوظ')
    }
    function show() {
      secret.parentElement!.hidden = prefix.parentElement!.hidden = source.value !== 'secret'
      literal.parentElement!.hidden = source.value !== 'public'
    }
    show()
    source.onchange = () => {
      secret.value = literal.value = prefix.value = ''
      override.checked = false
      show()
      render()
    }
    name.oninput = () => {
      override.checked = false
      secret.placeholder = ''
    }
    row.onpaste = (e) => {
      if (/[\r\n]/.test(e.clipboardData?.getData('text') ?? '')) {
        e.preventDefault()
        input('error').textContent = t('احذف فواصل الأسطر قبل اللصق.')
        if (e.target instanceof HTMLInputElement) e.target.value = ''
      }
    }
    input('remove').onclick = () => {
      row.remove()
      render()
    }
    row.oninput = () => {
      input('error').textContent = ''
      render()
    }
    container.append(row)
    if (!header) {
      name.focus()
      render()
    }
  }
  field('addHeader').onclick = () => add()
  function read() {
    const secrets: Record<string, string> = {}
    const headers = rows().map((row) => {
      const input = (key: string) => row.querySelector<HTMLInputElement>('.' + key)!
      const name = input('name').value,
        source = input('source').value as Header['source']
      const header: Header = { name, source }
      if (!input('enabled').checked) header.enabled = false
      if (input('override').checked) header.override = true
      if (source === 'public') header.value = input('literal').value
      if (source === 'secret') {
        if (input('prefix').value) header.prefix = input('prefix').value
        if (header.enabled !== false) secrets[secretKey(name)] = input('secret').value
      }
      return header
    })
    return { headers, secrets }
  }
  return {
    read,
    load(connection?: Connection, imported = false) {
      container.replaceChildren()
      for (const header of connection?.headers ?? []) add(header, !!connection?.binding, imported)
      if (imported && connection?.headers?.length)
        document.querySelector('details#custom')!.setAttribute('open', '')
    },
    clear() {
      for (const input of container.querySelectorAll<HTMLInputElement>('.secret')) input.value = ''
    },
    validate(connection: Connection) {
      try {
        validateHeaders(connection)
      } catch (error) {
        const index = error instanceof Problem && /headers\/(\d+)/.exec(error.message)?.[1]
        if (index) {
          const row = rows()[Number(index)]!
          document.querySelector('details#custom')!.setAttribute('open', '')
          row.querySelector('.error')!.textContent = translatedMessage((error as Problem).message)
          row.querySelector('input')!.focus()
        }
        throw error
      }
    },
  }
}
