import { t } from '../../src/i18n/locale'
import { call, field, run } from '../../src/platform/ui'
import type { MemoryAction, MemoryStatus } from '../../src/platform/memory'
import { Problem } from '../../src/core/config'

const enabled = field('memoryEnabled'),
  days = field('memoryDays'),
  host = field('memoryHost')
let saved = false
function refresh(action?: MemoryAction) {
  return run(async () => {
    const data = await call<MemoryStatus>({ kind: 'memory', action })
    saved = enabled.checked = data.enabled
    days.value = String(data.days)
    field('memoryStats').textContent =
      (action ? t('تم الحفظ · ') : '') +
      (saved ? t('مفعّلة') : t('متوقفة')) +
      ' · ' +
      data.count +
      t(' دفعة · ') +
      Math.ceil(data.bytes / 1024) +
      t(' كيلوبايت من 100 ميغابايت')
    field('clearAll').disabled = field('clearHost').disabled = !data.count
  })
}
const panel = document.querySelector<HTMLDetailsElement>('#memory')!
panel.ontoggle = () => {
  if (panel.open) void refresh()
}
field('saveMemory').onclick = () => {
  if (
    saved &&
    !enabled.checked &&
    !confirm(t('إيقاف الذاكرة يمسح جميع الترجمات المحفوظة. هل تريد المتابعة؟'))
  ) {
    enabled.checked = true
    return
  }
  void refresh({ policy: { enabled: enabled.checked, days: Number(days.value) } })
}
field('clearAll').onclick = () => {
  if (confirm(t('مسح جميع الترجمات المحفوظة على هذا الجهاز؟'))) void refresh({ clear: '' })
}
field('clearHost').onclick = () =>
  run(async () => {
    let name = ''
    try {
      name = new URL('https://' + host.value.trim()).hostname
    } catch {}
    if (!name || /[/?#@:]/.test(host.value))
      throw new Problem(t('أدخل اسم الموقع فقط مثل github.com'))
    if (confirm(t('مسح الترجمات المحفوظة لموقع ') + name + '؟')) await refresh({ clear: name })
  })
