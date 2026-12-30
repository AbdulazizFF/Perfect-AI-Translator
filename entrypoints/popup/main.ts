import { setupUpdates } from './updates'
import { locale, t, translatedMessage } from '../../src/i18n/locale'
import '../../src/platform/font-picker'
import { siteEditor } from '../../src/platform/site-ui'
import type { siteState } from '../../src/core/config'
import { glossary, selectPair } from './glossary'
import { formatTerms, type Term } from '../../src/core/terms'
import type { HistoryRow } from '../../src/contracts/messages'
import type { Reading, Scope, RetryWait } from '../../src/core/reader'
import { vaultControls } from '../../src/platform/vault-ui'
import '../../src/theme.css'
import { call, field, run } from '../../src/platform/ui'
import type { Connection, Preferences } from '../../src/core/config'
import type { Plan } from '../../src/core/plan'

const direct = field('direct'),
  go = field('go'),
  target = field('target'),
  profile = field('profile')
const names = new Intl.DisplayNames([locale()], { type: 'language' })
function displayTarget() {
  try {
    field('targetName').textContent = names.of(target.value.trim()) ?? ''
  } catch {
    field('targetName').textContent = ''
  }
}
target.addEventListener('input', displayTarget)
let paused = false
function updateAction() {
  direct.textContent =
    paused && scope.value === 'page' && !retry.value && !field('force').checked
      ? t('معاينة الباقي')
      : t('ترجمة الآن')
}
let blocked = false
let affected: HistoryRow[] | undefined
let revision: number, approval: string | undefined
function reset() {
  direct.hidden = field('directHint').hidden = false
  go.classList.remove('primary')
  approval = undefined
  affected = undefined
  field('summarize').checked = false
  field('review').hidden = field('cancel').hidden = true
  go.textContent = t('معاينة')
  updateAction()
}
const language = field('language'),
  scope = field('scope'),
  view = field('view')
let running: string | undefined
let countdown: number | undefined
function showWait(wait?: RetryWait) {
  window.clearInterval(countdown)
  if (!wait) return
  const tick = () => {
    const seconds = Math.ceil((wait.until - Date.now()) / 1000)
    if (seconds <= 0) {
      window.clearInterval(countdown)
      field('status').textContent = t('جارٍ الترجمة')
      return
    }
    const reason = wait.status === 503 ? t('الخدمة غير متاحة مؤقتًا') : t('تجاوزت حدّ الطلبات')
    field('status').textContent =
      reason + ' (HTTP ' + wait.status + ') · ' + t('إعادة المحاولة خلال') + ' ' + seconds + t(' ثوانٍ')
  }
  countdown = window.setInterval(tick, 250)
  tick()
}
function active(id?: string) {
  showWait()
  running = id
  field('stop').hidden = !id
}
chrome.runtime.onMessage.addListener((message, sender) => {
  if (
    sender.id === chrome.runtime.id &&
    !sender.tab &&
    message.kind === 'progress' &&
    message.id === running
  ) {
    paused = !!message.paused
    updateAction()
    if (!field('forceRow').hidden) memoryBadge(message.cached, message.completed)
    field('status').textContent = translatedMessage(message.message)
    showWait(message.waiting)
    if (!message.running) active()
  }
})
function memoryBadge(cached = 0, completed = 0) {
  field('memoryBadge').textContent =
    completed || cached
      ? t('من الذاكرة ') + cached + ' · ' + t('من النموذج ') + Math.max(0, completed - cached)
      : t('الذاكرة مفعّلة')
}
let secured = false
const refresh = vaultControls((state) => {
  field('vault').hidden = !secured || state === 'local'
  if (secured && state !== 'open' && state !== 'local') {
    reset()
    active()
  }
})
field('reader').onclick = () =>
  run(async () => {
    await call({ kind: 'reader' })
    window.close()
  })
setupUpdates()
field('settings').onclick = () => chrome.runtime.openOptionsPage()
run(async () => {
  const { fastPreference, smartDirection, translationOnly } = await chrome.storage.local.get([
    'translationOnly',
    'fastPreference',
    'smartDirection',
  ])
  field('smartDirection').checked = smartDirection === true
  field('smartDirection').onchange = () =>
    run(async () => {
      await call({ kind: 'direction', smart: field('smartDirection').checked })
    })
  const data = await call<{
    origin?: string
    memory: boolean
    state?: {
      waiting?: RetryWait
      paused?: boolean
      cached?: number
      partial?: boolean
      id?: string
      reading?: Reading
      only: boolean
      warning?: string
      attempts: number
      completed?: number
      tokens: number | null
      usage: { profile: string; calls: number; tokens: number | null }[]
      profile?: string
    }
    revision: number
    host?: string
    site?: ReturnType<typeof siteState>
    terms: Term[]
    needsApproval?: boolean
    connection?: Connection
    preferences: Preferences & { blocked: boolean }
  }>({ kind: 'open' })
  field('undo').hidden = !data.state && !data.connection
  if (data.needsApproval || !data.connection) {
    field('welcome').hidden = false
    const settings = field('settings')
    field('welcome').append(settings)
    settings.className = 'primary'
    settings.textContent = data.needsApproval ? t('مراجعة الاتصال') : t('إعداد اتصال')
    field('prompt').append(field('status'))
    field('status').textContent = data.needsApproval
      ? t('راجع الوجهة واربط المفتاح عند الحاجة واختبر الاتصال من الإعدادات.')
      : t('أضف نموذجًا لترجمة أول صفحة')
    return
  }
  revision = data.revision
  secured = !!data.connection.binding
  if (secured) {
    field('auth').textContent = t('مفتاح محلي')
    await refresh()
  }
  field('forceRow').hidden = !data.memory
  if (data.memory) memoryBadge(data.state?.cached, data.state?.completed)
  else field('memoryBadge').textContent = t('الذاكرة متوقفة')
  if (data.origin && data.memory) {
    const origin = new URL(data.origin)
    const origins = [origin.protocol + '//' + origin.hostname + '/*']
    const key = 'revisit:' + data.origin
    const toggle = field('revisit')
    toggle.checked =
      (await chrome.storage.local.get(key))[key] === true &&
      (await chrome.permissions.contains({ origins }))
    field('revisitRow').hidden = field('revisitInfo').hidden = false
    toggle.onchange = () =>
      run(async () => {
        const enable = toggle.checked
        toggle.disabled = true
        try {
          if (enable && !(await chrome.permissions.request({ origins }))) throw Error()
          if (enable) await chrome.storage.local.set({ [key]: true })
          else await chrome.storage.local.remove(key)
        } catch {
          toggle.checked = !enable
          field('status').textContent = t('تعذّر تغيير الاستعادة. راجع إذن الموقع.')
        } finally {
          toggle.disabled = false
        }
      })
  }
  const only = typeof translationOnly === 'boolean' ? translationOnly : data.state?.only ?? false
  view.value = only ? 'only' : 'both'
  if (data.state && data.state.only !== only) await call({ kind: 'view', only })
  field('panel').hidden = false
  field('extras').hidden = field('reader').hidden = false
  target.value = data.preferences.target
  profile.value = data.preferences.profile
  if (data.state) {
    const { id, reading, warning, attempts, completed } = data.state
    paused = !!data.state.paused
    active(id)
    field('usage').hidden = !data.state.usage.length
    field('usage').textContent =
      data.state.usage
        .map(({ profile, calls, tokens }) => {
          const name =
            profile === 'deep' ? t('موسّع') : profile === 'economy' ? t('اقتصادي') : t('متوازن')
          return name + ' · ' + calls + t(' محاولة · رموز الإدخال ') + (tokens ?? t('غير مقاسة'))
        })
        .join(' / ') + t(' · التكلفة غير معروفة')
    profile.value = data.state.profile ?? profile.value
    if (reading) {
      scope.value = reading.scope
      language.value = reading.source ?? ''
      target.value = reading.target
    }
    field('status').textContent =
      (warning && translatedMessage(warning)) ||
      (data.state.cached ? t('من الذاكرة ') + data.state.cached + ' · ' : '') +
        (data.state.partial ? t('بعض النصوص غير محفوظة. عاين للترجمة · ') : '') +
        (id ? t('الترجمة نشطة · اكتملت ') + completed + ' · ' : '') +
        attempts +
        ' / ' +
        (data.preferences.requestLimit ?? 30) +
        t(' محاولة · رموز الإدخال ') +
        (data.state.tokens ?? t('غير مقاسة'))
    showWait(data.state.waiting)
  }
  displayTarget()
  updateAction()
  field('siteTools').hidden = !data.host || !data.site
  field('url').textContent = data.connection.endpoint
  field('model').textContent = field('model').title = data.connection.model
  field('fastRow').hidden = scope.value !== 'page'
  field('fast').checked =
    data.state?.reading?.fast ??
    (typeof fastPreference === 'boolean'
      ? fastPreference
      : data.preferences.batchSize === undefined && data.preferences.sourceLimit === undefined)
  const host = data.host
  if (host && data.site) {
    field('site').hidden = false
    field('siteName').textContent = host
    const render = (site: ReturnType<typeof siteState>) => {
      blocked = site.effective.blocked
      direct.disabled = go.disabled = blocked
      field('profileSource').textContent = blocked
        ? t('حظر الموقع')
        : profile.value === site.effective.profile
          ? t(site.source)
          : t('اختيار التبويب')
      siteEditor(
        host,
        site,
        () => revision,
        (nextRevision, nextSite) => {
          revision = nextRevision
          active()
          reset()
          profile.value = nextSite.effective.profile
          render(nextSite)
        },
      )
    }
    render(data.site)
  }
  if (host)
    glossary(host, data.terms, async (terms) => {
      const saved = await call<{ revision: number; terms: Term[] }>({
        kind: 'terms',
        host,
        terms,
        revision,
      })
      revision = saved.revision
      reset()
      active()
      await history()
      return saved.terms
    })
  if (data.state) await history()
  if (data.preferences.blocked) {
    direct.disabled = go.disabled = true
    field('status').textContent = t('الترجمة متوقفة لهذا الموقع')
  }
})
const retry = field('retry')
async function history() {
  const rows = await call<HistoryRow[]>({ kind: 'history' })
  const groups = new Map<string, HistoryRow[]>()
  for (const row of rows.filter((r) => r.stale)) {
    const pair = row.language + ' → ' + row.target
    if (!groups.has(pair)) groups.set(pair, [])
    groups.get(pair)!.push(row)
  }
  field('affected').hidden = !groups.size
  field('matches').replaceChildren()
  for (const [pair, group] of groups) {
    const button = document.createElement('button')
    button.textContent = t('معاينة الفقرات المطابقة · ') + group.length + ' · ' + pair
    button.onclick = () => {
      if (go.disabled) return
      reset()
      affected = group
      retry.value = group[0]!.key
      language.value = group[0]!.language
      target.value = group[0]!.target
      displayTarget()
      go.click()
    }
    field('matches').append(button)
  }
  field('history').hidden = !rows.length
  retry.replaceChildren(
    new Option(t('متابعة بالنطاق المعتاد'), ''),
    ...rows.map((row, i) => new Option(i + 1 + ' · ' + row.text, row.key)),
  )
  const choose = () => {
    reset()
    const row = rows.find((r) => r.key === retry.value)
    field('previous').textContent = row
      ? row.text + t('\nالقرائن المرسلة\n') + (row.contexts.join('\n') || t('دون قرائن إضافية'))
      : ''
    if (row) {
      if (row.terms.length)
        field('previous').textContent += t('\nالمصطلحات المرسلة\n') + formatTerms(row.terms)
      selectPair(row.language, row.target)
      profile.value = row.profile
      if (!blocked) field('profileSource').textContent = t('اختيار الفقرة')
      target.value = row.target
      displayTarget()
      go.textContent = t('معاينة الفقرة وحدها')
    }
  }
  retry.onchange = choose
  const preferred = !paused && rows.find((row) => row.preferred)
  if (preferred) {
    retry.value = preferred.key
    field('history').setAttribute('open', '')
    choose()
  } else field('previous').textContent = ''
}
target.oninput = language.oninput = reset
profile.onchange = () => {
  reset()
  if (!blocked) field('profileSource').textContent = t('اختيار التبويب')
}
field('force').onchange = reset
field('fast').onchange = () => {
  reset()
  void chrome.storage.local.set({ fastPreference: field('fast').checked })
}
scope.onchange = () => {
  field('fastRow').hidden = scope.value !== 'page'
  retry.value = ''
  field('previous').textContent = ''
  reset()
}
view.onchange = () =>
  run(async () => {
    const only = view.value === 'only'
    await chrome.storage.local.set({ translationOnly: only })
    await call({ kind: 'view', only })
  })
field('stop').onclick = () =>
  run(async () => {
    active()
    reset()
    await call({ kind: 'stop' })
    field('status').textContent = t('توقفت الترجمة')
  })
field('cancel').onclick = () => {
  reset()
  go.focus()
}
document.onkeydown = (event) => {
  if (event.key === 'Escape' && approval) {
    event.preventDefault()
    field('cancel').click()
  }
}
field('undo').onclick = () =>
  run(async () => {
    paused = false
    reset()
    active()
    await call({ kind: 'restore' })
    retry.value = ''
    field('history').hidden = field('affected').hidden = true
    field('status').textContent = t('الأصل ظاهر')
  })
// Closing a preview can move another action under the second click.
document.addEventListener(
  'click',
  (event) => {
    if (event.detail > 1 && event.target instanceof HTMLButtonElement) {
      event.preventDefault()
      event.stopPropagation()
    }
  },
  true,
)

async function translate(id: string, summarize: boolean) {
  paused = false
  field('force').checked = false
  field('undo').hidden = false
  reset()
  go.textContent = t('جارٍ الإرسال')
  try {
    active(id)
    field('status').textContent = t('جارٍ الترجمة')
    await call({ kind: 'confirm', id, summarize })
    if (running === id && (retry.value || scope.value !== 'page')) {
      active()
      field('status').textContent = t('اكتملت الترجمة')
    }
    await history()
  } catch (error) {
    if (running === id) {
      active()
      throw error
    }
  } finally {
    reset()
  }
}

direct.onclick = () => start(true)
go.onclick = () => start(false)
function start(instant: boolean) {
  return run(async () => {
    if (go.disabled) return
    direct.disabled =
      go.disabled =
      field('force').disabled =
      field('fast').disabled =
      retry.disabled =
      target.disabled =
      scope.disabled =
      language.disabled =
      profile.disabled =
        true
    try {
      if (!approval) {
        const preferences = { profile: profile.value, target: target.value } as Preferences
        const reading = {
          scope: scope.value as Scope,
          fast: scope.value === 'page' && !retry.value && field('fast').checked,
          source: language.value || undefined,
          target: target.value,
        }
        const {
          id,
          sample,
          article,
          approvedOffset,
          remaining,
          length,
          selection,
          summaryInput,
          sourceLimit,
        } = await call<{
          id: string
          sample: Plan
          article?: boolean
          approvedOffset: number
          remaining: number
          length: number
          selection?: string
          summaryInput?: string
          sourceLimit: number
        }>({
          kind: 'preview',
          force: field('force').checked,
          retry: retry.value || undefined,
          affected: affected?.slice(1).map((row) => row.key),
          preferences,
          reading,
          revision,
        })
        active()
        await call({ kind: 'view', only: view.value === 'only' })
        // A new request budget and an optional summary always require explicit consent.
        if (instant && !approvedOffset && !paused) return await translate(id, false)
        direct.hidden = field('directHint').hidden = true
        go.classList.add('primary')
        field('summaryConsent').hidden = !summaryInput
        field('summaryInput').textContent = summaryInput ?? ''
        field('style').textContent = sample.instructions ?? ''
        field('terms').textContent = formatTerms(sample.terms) || t('دون مصطلحات مطابقة للعينة')
        const extent = affected
          ? t('الفقرات المطابقة وحدها · عينة القرائن والمصطلحات للفقرة الأولى')
          : retry.value
            ? t('الفقرة المختارة')
            : scope.value === 'page'
              ? article
                ? t('محتوى وضع القراءة فقط، بما فيه النص الذي يضاف أثناء القراءة')
                : t('عينة من الصفحة وكل نص ظاهر يضاف عند التمرير')
              : (scope.value === 'selection' ? t('التحديد') : t('الفقرة الأولى')) +
                ' · ' +
                length +
                t(' محرف')
        field('extent').textContent =
          (approvedOffset
            ? t('استُخدمت ') +
              approvedOffset +
              t(' محاولة. الموافقة تسمح بما يصل إلى ') +
              remaining +
              t(' محاولة إضافية قد تُحتسب عليك. ')
            : '') +
          extent +
          (reading.fast ? t(' · تجميع حتى 12 مقطعًا وعرض النتائج معًا') : '') +
          t(' · حتى ') +
          sourceLimit +
          t(' محرف لكل طلب · المتبقي ') +
          remaining +
          t(' محاولة')
        field('source').textContent =
          affected?.map((row) => row.text).join('\n') ??
          selection ??
          sample.batch?.join('\n') ??
          sample.source
        field('context').textContent = sample.context || t('دون قرائن إضافية')
        field('review').hidden = field('cancel').hidden = false
        go.textContent = affected
          ? t('أعد ترجمة الفقرات المطابقة')
          : retry.value
            ? t('أعد ترجمة الفقرة')
            : scope.value === 'page'
              ? approvedOffset
                ? t('متابعة بموافقة إضافية')
                : t('ترجم الصفحة')
              : scope.value === 'selection'
                ? t('ترجم التحديد')
                : t('ترجم الفقرة')
        field('reviewTitle').focus()
        approval = id
      } else {
        await translate(approval, field('summarize').checked)
      }
    } finally {
      if (secured) await refresh()
      direct.disabled = go.disabled = blocked
      field('force').disabled =
        field('fast').disabled =
        retry.disabled =
        target.disabled =
        scope.disabled =
        language.disabled =
        profile.disabled =
          false
    }
  })
}
