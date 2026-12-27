import { t } from '../../src/i18n/locale'
import { field, run } from '../../src/platform/ui'
import type { Term } from '../../src/core/terms'

const menu = field('termList')
const phrase = field('phrase')
const translation = field('translation')
const source = field('termSource')
const target = field('termTarget')
let terms: Term[] = []

export function selectPair(from: string, to: string) {
  menu.value = ''
  phrase.value = translation.value = ''
  source.value = from === 'auto' ? '' : from
  target.value = to
  field('deleteTerm').disabled = true
}

export function glossary(host: string, entries: Term[], save: (terms: Term[]) => Promise<Term[]>) {
  field('glossary').hidden = false
  field('termHost').textContent = host
  function render() {
    menu.replaceChildren(
      new Option(t('مصطلح جديد'), ''),
      ...terms.map(
        (t, i) =>
          new Option(
            t.source + ' → ' + t.target + ' · ' + t.phrase + ' → ' + t.translation,
            String(i),
          ),
      ),
    )
    selectPair(field('language').value, field('target').value)
  }
  terms = entries
  render()
  menu.onchange = () => {
    const selected = menu.value && terms[Number(menu.value)]
    if (!selected) return selectPair(field('language').value, field('target').value)
    phrase.value = selected.phrase
    translation.value = selected.translation
    source.value = selected.source
    target.value = selected.target
    field('deleteTerm').disabled = false
  }
  function edit(remove: boolean) {
    return run(async () => {
      const updated = terms.slice()
      const i = menu.value ? Number(menu.value) : terms.length
      if (remove) updated.splice(i, 1)
      else {
        for (const input of [source, target, phrase, translation]) {
          input.value = input.value.trim()
          if (!input.reportValidity()) return
        }
        updated[i] = {
          source: source.value,
          target: target.value,
          phrase: phrase.value,
          translation: translation.value,
        }
      }
      terms = await save(updated)
      render()
      field('status').textContent = remove ? t('حُذف المصطلح.') : t('حُفظ المصطلح لهذا الموقع.')
    })
  }
  field('saveTerm').onclick = () => edit(false)
  field('deleteTerm').onclick = () => edit(true)
}
