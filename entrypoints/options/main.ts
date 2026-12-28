import { t } from '../../src/i18n/locale'
import '../../src/platform/font-picker'
import './themes'
import './memory'
import { providers } from './providers'
import { headerEditor } from './headers'
import { isManual, secretKey, validValue } from '../../src/core/headers'
import { transferControls } from './transfer'
import { siteEditor } from '../../src/platform/site-ui'
import { vaultControls } from '../../src/platform/vault-ui'
import type { VaultState } from '../../src/platform/vault'
import '../../src/theme.css'
import { call, field, run } from '../../src/platform/ui'
import {
  siteState,
  destination,
  pastedEndpoint,
  Problem,
  resolve,
  update,
  type Connection,
  type Snapshot,
  type Preferences,
} from '../../src/core/config'

const editor = headerEditor(render)
const adapter = field('adapter')
function updateAuthLabel() {
  field('newKey').textContent =
    adapter.value === 'claude-messages'
      ? t('ربط مفتاح جديد (x-api-key)')
      : t('ربط مفتاح جديد (Bearer)')
}
const test = field('test'),
  url = field('url'),
  model = field('model'),
  profile = field('profile')
let state: Snapshot
const auth = field('auth')
let vault: VaultState = 'locked'
function clearSecrets() {
  editor.clear()
  for (const id of ['password', 'confirmation', 'token']) field(id).value = ''
}
const provider = field('provider')
const effort = field('reasoningEffort')
const openAI = providers.find((p) => p.id === 'openai')!
function suggestEffort() {
  const official =
    url.value.trim() === openAI.endpoint ||
    url.value.trim() === 'https://api.openai.com/v1/responses'
  effort.value = official && model.value.trim() === openAI.model ? openAI.reasoningEffort! : ''
}
model.oninput = suggestEffort
const protocol = document.querySelector<HTMLDetailsElement>('#protocol')!
const groups = new Map<string, HTMLOptGroupElement>()
for (const item of providers) {
  const label = item.local
    ? t('على جهازك')
    : item.id === 'opencode-go'
      ? t('اشتراك Go')
      : ['openrouter', 'together', 'groq'].includes(item.id)
        ? t('بوابات النماذج')
        : t('واجهات المزوّدين')
  let group = groups.get(label)
  if (!group) {
    group = document.createElement('optgroup')
    group.label = label
    groups.set(label, group)
    provider.insertBefore(group, provider.lastElementChild)
  }
  group.append(new Option(item.name, item.id))
}
let switched = false
function describeProvider() {
  const selected = providers.find((p) => p.id === provider.value)
  model.placeholder = selected?.model || t('اكتب معرّف النموذج')
  if (selected && (selected.hint || !selected.model)) {
    field('providerHint').textContent =
      selected.hint || t('أدخل معرّف النموذج المتاح لحسابك كما يظهر لدى المزوّد.')
    return
  }
  field('providerHint').textContent =
    provider.value === 'ollama'
      ? t('شغّل Ollama على هذا الجهاز واكتب اسم نموذج مثبّت لديك.')
      : provider.value === 'opencode-go'
        ? t('استخدم مفتاح OpenCode Go وراجع ترويسة الجلسة قبل الفحص.')
        : provider.value && provider.value !== 'custom'
          ? t('النموذج المقترح قابل للتعديل. اختر نموذجًا متاحًا لحسابك.')
          : t('أدخل عنوان الطلب كاملًا أو اختر مزوّدًا لتعبئة الحقول تلقائيًا.')
}
function customEndpoint() {
  clearSecrets()
  provider.value = 'custom'
  suggestEffort()
  field('revert').hidden = !state?.active.connection
  describeProvider()
  updateAuthLabel()
  preview()
  render()
}
adapter.onchange = url.oninput = customEndpoint
provider.onchange = () => {
  const selected = providers.find((p) => p.id === provider.value)
  clearSecrets()
  switched = true
  field('saved').disabled = true
  field('remember').checked = false
  field('status').textContent = ''
  field('revert').hidden = !state.active.connection
  adapter.value = selected?.adapter ?? 'openai-chat'
  url.value = selected?.endpoint ?? ''
  model.value = selected?.model ?? ''
  effort.value = selected?.reasoningEffort ?? ''
  auth.value = selected && !selected.local ? 'new' : 'none'
  editor.load(selected)
  protocol.open = !selected
  document.querySelector<HTMLDetailsElement>('#custom')!.open = false
  describeProvider()
  updateAuthLabel()
  preview()
  render()
}
field('revert').onclick = () =>
  run(async () => loadSettings(await call<Snapshot>({ kind: 'settings' })))
function render() {
  field('savedConnection').hidden =
    auth.value !== 'saved' ||
    url.value !== state?.active.connection?.endpoint ||
    adapter.value !== (state?.active.connection?.adapter ?? 'openai-chat')
  const { headers, secrets } = editor.read()
  auth.disabled = headers.some(isManual)
  if (auth.disabled) {
    auth.value = 'none'
    field('token').value = ''
  }
  const protectedConnection = auth.value !== 'none' || Object.keys(secrets).length > 0
  field('vault').hidden = !protectedConnection
  const preview = new Map([['content-type', 'application/json']])
  const claude = adapter.value === 'claude-messages'
  field('effortRow').hidden = claude
  if (claude) preview.set('anthropic-version', '2023-06-01')
  if (auth.value !== 'none') preview.set(claude ? 'x-api-key' : 'authorization', '••••')
  for (const row of headers)
    if (row.enabled !== false)
      preview.set(
        row.name.toLowerCase(),
        row.source === 'public'
          ? row.value!
          : row.source === 'secret'
            ? '••••'
            : t('[معرّف الجلسة]'),
      )
  field('headerPreview').textContent = Array.from(
    preview,
    ([key, value]) => key + ' · ' + value,
  ).join('\n')
  const protect = field('protect').checked
  field('protectRow').hidden = vault !== 'empty'
  field('storageNotice').hidden = vault !== 'local' && (vault !== 'empty' || protect)
  field('create').hidden = vault !== 'empty' || !protect
  field('passphrase').hidden = vault !== 'locked' && (vault !== 'empty' || !protect)
  field('replace').hidden = auth.value !== 'new' || vault === 'locked'
  field('consent').textContent = !protectedConnection
    ? t('الموافقة على الاتصال دون مفتاح')
    : t('أوافق على إرسال المفتاح إلى هذه الوجهة فقط')
}
const refresh = vaultControls((next) => {
  if (next !== vault) clearSecrets()
  vault = next
  render()
})
field('protect').onchange = () => {
  field('password').value = field('confirmation').value = ''
  render()
}
auth.onchange = () => {
  field('token').value = ''
  render()
}

function preview() {
  try {
    field('endpoint').textContent = destination(pastedEndpoint(url.value)).endpoint
  } catch {
    field('endpoint').textContent = ''
  }
}
async function loadSettings(next: Snapshot) {
  state = next
  clearSecrets()
  field('rollback').hidden = !state.canRollback
  editor.load(state.active.connection, state.needsApproval)
  field('saved').disabled = !state.active.connection?.binding || !!state.headerOnly
  auth.value = !field('saved').disabled ? 'saved' : 'none'
  adapter.value = state.active.connection?.adapter ?? 'openai-chat'
  switched = false
  field('revert').hidden = true
  const connection = state.active.connection
  provider.value = connection
    ? (providers.find(
        (p) => p.endpoint === connection.endpoint && (p.adapter ?? 'openai-chat') === adapter.value,
      )?.id ?? 'custom')
    : ''
  protocol.open = provider.value === 'custom' || !!state.needsApproval
  describeProvider()
  updateAuthLabel()
  await refresh()
  url.value = state.active.connection?.endpoint ?? ''
  model.value = connection?.model ?? ''
  effort.value = connection?.reasoningEffort ?? ''
  if (!connection) {
    provider.value = openAI.id
    provider.dispatchEvent(new Event('change'))
  }
  render()
  tune(resolve(state.active, ''))
  field('tune').disabled = false
  preview()
  provider.disabled = test.disabled = false
  renderSites()
  field('status').textContent = state.needsApproval
    ? t('راجع الوجهة واربط مفتاحًا عند الحاجة ثم اختبر الاتصال.')
    : ''
}
run(async () => loadSettings(await call<Snapshot>({ kind: 'settings' })))

test.onclick = () =>
  run(async () => {
    field('revert').disabled = provider.disabled = test.disabled = true
    try {
      model.value = model.value.trim()
      if (!model.value && url.value.trim()) {
        model.focus()
        throw new Problem(t('أدخل معرّف النموذج المتاح لدى مزوّدك أولًا.'))
      }
      url.value = pastedEndpoint(url.value)
      const connection: Connection = { endpoint: url.value, model: model.value }
      if (adapter.value !== 'openai-chat')
        connection.adapter = adapter.value as Connection['adapter']
      if (connection.adapter !== 'claude-messages' && effort.value)
        connection.reasoningEffort = effort.value as Connection['reasoningEffort']
      const { headers, secrets } = editor.read()
      if (headers.length) connection.headers = headers
      editor.validate(connection)
      try {
        update(state, state.revision, { ...state.active, connection })
      } catch (error) {
        if (error instanceof Problem && error.message.includes('model')) model.focus()
        else {
          protocol.open = true
          url.focus()
        }
        throw error
      }
      const { origin, endpoint } = destination(url.value)
      connection.endpoint = endpoint
      const saved = state.active.connection
      if (auth.value === 'saved') secrets.bearer = ''
      if ((auth.value !== 'none' || Object.keys(secrets).length) && vault === 'locked') {
        field('password').focus()
        throw new Problem(t('افتح الخزنة أولًا.'))
      }
      if (auth.value === 'new') {
        secrets.bearer = field('token').value
        if (!secrets.bearer) {
          field('token').focus()
          throw new Problem(t('أدخل مفتاح الخدمة.'))
        }
      }
      const reuse = Object.keys(secrets).filter((key) => !secrets[key])
      if (reuse.length) {
        if (
          switched ||
          !saved?.binding ||
          endpoint !== saved.endpoint ||
          adapter.value !== (saved.adapter ?? 'openai-chat')
        )
          throw new Problem(t('تغيّرت الوجهة أو يلزم إدخال سر. أعد ربط جميع القيم السرية.'))
        for (const key of reuse)
          if (
            key !== 'bearer' &&
            !saved.headers?.some(
              (row) =>
                row.enabled !== false && row.source === 'secret' && secretKey(row.name) === key,
            )
          )
            throw new Problem(t('أدخل قيمة لكل ترويسة سرية جديدة.'))
      }
      if (Object.values(secrets).some((value) => value && !validValue(value)))
        throw new Problem(t('تحقق من القيم السرية واحذف فواصل الأسطر والمسافات الطرفية.'))
      const binding = reuse.length ? saved?.binding : undefined
      const credential = Object.keys(secrets).length
        ? {
            secrets,
            local: vault === 'local' || (vault === 'empty' && !field('protect').checked),
            password: field('password').value,
            confirmation: field('confirmation').value,
          }
        : undefined
      clearSecrets()
      if (
        credential &&
        !credential.local &&
        vault === 'empty' &&
        (!credential.password.trim() || credential.password !== credential.confirmation)
      )
        throw new Problem(t('أكد عبارة المرور نفسها ثم أدخل المفتاح مجددًا.'))

      const choice = profile.value as Preferences['profile']
      field('status').textContent = t('جارٍ التحقق من الاتصال…')
      if (!(await chrome.permissions.request({ origins: [origin] }).catch(() => false))) {
        throw new Problem(t('لم يُمنح إذن الاتصال بهذه الوجهة. راجع العنوان واختبر الاتصال مجددًا.'))
      }
      state.revision = await call<number>({
        kind: 'connect',
        connection: binding ? { ...connection, binding } : connection,
        credential,
        profile: choice,
        revision: state.revision,
      })
      await loadSettings(await call<Snapshot>({ kind: 'settings' }))
      field('status').textContent = t('نجح الاتصال وحُفظ. عد إلى المقال وافتح الإضافة.')
    } finally {
      await refresh()
      field('revert').disabled = provider.disabled = test.disabled = false
    }
  })

function tune(values: Partial<Preferences>) {
  profile.value = values.profile ?? 'balanced'
  field('instructions').value = values.instructions ?? ''
  field('inputLimit').value = String(values.inputLimit ?? 1900)
  field('sourceLimit').value = String(values.sourceLimit ?? 300)
  field('contextLimit').value = String(values.contextLimit ?? '')
  field('batchSize').value = String(values.batchSize ?? 1)
  field('requestLimit').value = String(values.requestLimit ?? 30)
}
field('defaults').onclick = () => tune({})
field('tune').onclick = () =>
  run(async () => {
    const preferences: Partial<Preferences> = {
      profile: profile.value as Preferences['profile'],
      instructions: field('instructions').value.trim(),
    }
    for (const key of [
      'inputLimit',
      'sourceLimit',
      'contextLimit',
      'batchSize',
      'requestLimit',
    ] as const) {
      const input = field(key)
      if (!input.reportValidity()) {
        input.focus()
        return
      }
      if (input.value) preferences[key] = input.valueAsNumber
    }
    state = await call<Snapshot>({ kind: 'tune', revision: state.revision, preferences })
    renderSites()
    field('status').textContent = t('حُفظ السياق. أعد المعاينة عند الترجمة.')
  })

function renderSites() {
  const name = field('siteName')
  field('sites').replaceChildren(
    ...Object.keys(state.active.hosts).map((host) => new Option(host, host)),
  )
  function show() {
    const host = name.value.trim().toLowerCase()
    field('siteControls').hidden = !host
    if (!host) return
    const site = siteState(state.active, host)
    field('profileSource').textContent = site.effective.blocked
      ? t('الترجمة متوقفة لهذا الموقع')
      : t(site.source) + ' · ' + site.effective.profile
    siteEditor(
      host,
      site,
      () => state.revision,
      async () => {
        state = await call<Snapshot>({ kind: 'settings' })
        renderSites()
      },
    )
  }
  name.oninput = show
  show()
}
transferControls(loadSettings)
