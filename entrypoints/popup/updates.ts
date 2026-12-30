import { t } from '../../src/i18n/locale'

const repository = 'AbdulazizFF/Perfect-AI-Translator'
const releases = 'https://github.com/' + repository + '/releases'

function newer(candidate: string, installed: string) {
  const current = installed.split('.').map(Number)
  for (const [index, part] of candidate.split('.').entries()) {
    const difference = Number(part) - (current[index] ?? 0)
    if (difference) return difference > 0
  }
  return false
}

export function setupUpdates() {
  const button = document.querySelector<HTMLButtonElement>('#updates')!
  const panel = document.getElementById('updatePanel')!
  const status = document.getElementById('updateStatus')!
  const link = document.querySelector<HTMLAnchorElement>('#updateLink')!
  const installed = chrome.runtime.getManifest().version
  const version = document.getElementById('updateVersion')!
  const key = 'availableVersion'
  function mark(candidate?: string) {
    const available = candidate && newer(candidate, installed)
    if (available) localStorage.setItem(key, candidate)
    else localStorage.removeItem(key)
    button.classList.toggle('available', !!available)
    button.title = available ? t('يتوفر تحديث') + ' v' + candidate : t('التحقق من التحديثات')
    button.setAttribute('aria-label', button.title)
  }
  mark(localStorage.getItem(key) ?? undefined)

  async function checkGitHub() {
    version.textContent += ' · GitHub'
    link.href = releases + '/latest'
    link.textContent = t('فتح صفحة الإصدارات')
    link.hidden = false
    const response = await fetch('https://api.github.com/repos/' + repository + '/releases/latest', {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Error()
    const release = await response.json()
    const latest = /^v(\d+(?:\.\d+){1,3})$/.exec(release.tag_name)?.[1]
    if (!latest) throw Error()
    mark(latest)
    if (!newer(latest, installed)) {
      status.textContent = t('لا يوجد إصدار أحدث.')
      return
    }
    const name = 'Perfect-AI-Translator-' + latest + '-chrome.zip'
    if (release.assets?.some((asset: { name: string }) => asset.name === name)) {
      link.href = releases + '/download/v' + latest + '/' + name
      link.textContent = t('تنزيل التحديث') + ' v' + latest
    }
    status.textContent = t('يتوفر تحديث') + ' v' + latest + '. ' +
      t('فكّ الضغط واستبدل الملفات في المجلد نفسه، ثم أعد تحميل الإضافة من صفحة الإضافات دون إزالتها.')
  }

  async function checkStore() {
    version.textContent += ' · Chrome Web Store'
    const result = await chrome.runtime.requestUpdateCheck()
    if (result.status === 'throttled') {
      status.textContent = t('الفحص محدود مؤقتًا. سيعاود المتصفح الفحص تلقائيًا.')
    } else if (result.status === 'update_available') {
      mark(result.version)
      status.textContent = t('يتوفر تحديث') + (result.version ? ' v' + result.version : '') +
        '. ' + t('سيتولى المتصفح التحديث تلقائيًا. أغلق نافذة الإضافة وصفحة إعداداتها.')
    } else {
      mark()
      status.textContent = t('لا يوجد تحديث متاح من المتجر الآن.')
    }
  }

  let busy = false
  button.onclick = async () => {
    panel.hidden = !panel.hidden
    button.setAttribute('aria-expanded', String(!panel.hidden))
    if (panel.hidden || busy) return
    busy = true
    version.textContent = 'v' + installed
    link.hidden = true
    status.textContent = t('جارٍ التحقق من التحديثات…')
    try {
      const self = await chrome.management.getSelf()
      if (self.installType === 'development') await checkGitHub()
      else await checkStore()
    } catch {
      status.textContent = t('تعذّر التحقق من التحديثات. حاول لاحقًا.')
    } finally {
      busy = false
    }
  }
}
