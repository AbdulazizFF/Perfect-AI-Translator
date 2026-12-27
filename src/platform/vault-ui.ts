import { t } from '../i18n/locale'
import { call, field, run } from './ui'
import type { VaultState } from './vault'

export function vaultControls(render: (state: VaultState) => void) {
  const password = field('password')
  async function refresh() {
    const state = await call<VaultState>({ kind: 'vault' })
    field('vaultState').textContent =
      state === 'local'
        ? t('محفوظ على هذا الجهاز')
        : state === 'empty'
          ? ''
          : state === 'open'
            ? t('الخزنة مفتوحة')
            : t('الخزنة مقفلة')
    field('passphrase').hidden = state === 'open' || state === 'local'
    field('rememberRow').hidden = state !== 'locked'
    field('localize').hidden = field('localHint').hidden = state !== 'locked'
    field('unlock').hidden = state !== 'locked'
    field('lock').hidden = state !== 'open'
    render(state)
    return state
  }
  const unlock = (local: boolean) =>
    run(async () => {
      const value = password.value
      password.value = ''
      await call({ kind: 'unlock', local, password: value, remember: field('remember').checked })
      field('remember').checked = false
      await refresh()
      field('status').textContent = local
        ? t('تم الحفظ على هذا الجهاز. يمكنك الترجمة مباشرة.')
        : t('فُتحت الخزنة. تابع عندما تكون جاهزًا.')
    })
  field('unlock').onclick = () => unlock(false)
  field('localize').onclick = () => unlock(true)
  field('lock').onclick = () =>
    run(async () => {
      await call({ kind: 'lock' })
      await refresh()
      field('status').textContent = t('الخزنة مقفلة')
    })
  chrome.runtime.onMessage.addListener((message) => {
    if (message.kind === 'vaultChanged') void refresh()
  })
  window.addEventListener('focus', () => void refresh())
  return refresh
}
