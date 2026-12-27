import { t } from '../../src/i18n/locale'
import { field, run, call } from '../../src/platform/ui'
import { maxBytes, oversized, portable, replacement } from '../../src/core/transfer'
import { Problem, type Snapshot } from '../../src/core/config'

export function transferControls(load: (state: Snapshot) => Promise<void>) {
  const review = field('exportReview')
  const content = field('exportContent')
  field('previewExport').onclick = () =>
    run(async () => {
      reset()
      review.hidden = true
      const id = generation
      const { active } = await call<Snapshot>({ kind: 'settings' })
      if (generation !== id) return
      const data = portable(active)
      let json = JSON.stringify(data, null, 2)
      if (new Blob([json]).size > maxBytes) json = JSON.stringify(data)
      if (new Blob([json]).size > maxBytes) throw oversized
      content.textContent = json
      review.hidden = false
      content.focus()
    })
  field('download').onclick = () => {
    const link = document.createElement('a')
    link.download = 'translator-v1.json'
    link.href = URL.createObjectURL(new Blob([content.textContent!], { type: 'application/json' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  field('closeExport').onclick = () => {
    review.hidden = true
    content.textContent = ''
    field('previewExport').focus()
  }

  const picker = field('importFile')
  const apply = field('applyTransfer')
  const changes = field('changes')
  let generation = 0
  function reset() {
    generation++
    field('importReview').hidden = true
    changes.textContent = ''
    field('newDestination').textContent = ''
    apply.onclick = null
  }
  picker.onchange = reset
  field('cancelTransfer').onclick = () => {
    reset()
    picker.focus()
  }
  field('previewImport').onclick = () => preview(false)
  field('rollback').onclick = () => preview(true)

  function preview(rollback: boolean) {
    reset()
    review.hidden = true
    const id = generation
    run(async () => {
      let text: string | undefined
      if (!rollback) {
        const file = picker.files?.[0]
        if (!file) throw new Problem(t('اختر ملف إعدادات JSON أولًا.'))
        if (file.size > maxBytes) throw oversized
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        } catch {
          throw new Problem(t('تعذّرت قراءة الملف. استخدم ترميز UTF-8.'))
        }
      }
      const current = await call<Snapshot>({ kind: 'settings' })
      if (generation !== id) return
      const next = replacement(current, current.revision, text)
      changes.textContent =
        diff(next.previous, next.active).join('\n') || t('لا فرق في القيم العامة.')
      field('newDestination').textContent = next.active.connection?.endpoint ?? t('دون اتصال')
      field('changeTitle').textContent = rollback ? t('مراجعة التراجع') : t('مراجعة الاستيراد')
      field('importReview').hidden = false
      changes.focus()
      apply.textContent = rollback ? t('تأكيد التراجع') : t('تطبيق الاستيراد')
      apply.onclick = () =>
        run(async () => {
          reset()
          const saved = await call<Snapshot>({ kind: 'transfer', revision: current.revision, text })
          picker.value = ''
          await load(saved)
          field('status').prepend(rollback ? t('استُعيدت النسخة السابقة. ') : t('طُبّق الملف. '))
        })
    })
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function diff(before: unknown, after: unknown, path = ''): string[] {
  if (object(before) && object(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    return Array.from(keys).flatMap((key) =>
      diff(
        Object.hasOwn(before, key) ? before[key] : undefined,
        Object.hasOwn(after, key) ? after[key] : undefined,
        path + '/' + key,
      ),
    )
  }
  if (JSON.stringify(before) === JSON.stringify(after)) return []
  const lines = [path]
  if (before !== undefined) lines.push('− ' + JSON.stringify(before, null, 2))
  if (after !== undefined) lines.push('+ ' + JSON.stringify(after, null, 2))
  return lines
}
