import { t } from '../i18n/locale'
import type { siteState, Preferences } from '../core/config'
import type { SiteChange } from '../contracts/messages'
import { call, field, run } from './ui'

type Site = ReturnType<typeof siteState>
export function siteEditor(
  host: string,
  site: Site,
  revision: () => number,
  saved: (revision: number, site: Site) => void | Promise<void>,
) {
  const profile = field('siteProfile')
  const block = field('blockSite')
  const save = field('saveSite')
  profile.value = site.profile ?? ''
  block.textContent = site.effective.blocked ? t('رفع حظر الموقع') : t('حظر الموقع الآن')
  function change(change: SiteChange) {
    return run(async () => {
      block.disabled = save.disabled = true
      try {
        const result = await call<{ revision: number; site: Site }>({
          kind: 'site',
          host,
          change,
          revision: revision(),
        })
        await saved(result.revision, result.site)
        field('status').textContent = result.site.effective.blocked
          ? t('الترجمة متوقفة لهذا الموقع')
          : t('حُفظت قاعدة الموقع. راجع المعاينة قبل الإرسال.')
      } finally {
        block.disabled = save.disabled = false
      }
    })
  }
  save.onclick = () => change({ profile: (profile.value as Preferences['profile']) || null })
  block.onclick = () => change({ blocked: !site.effective.blocked })
}
