import { resolveLocale } from '../src/i18n/locale'
import { fontFiles } from '../src/themes/google-fonts'
import type { FontMap } from '../src/themes/fonts'
import { initial as initialAppearance, type Appearance } from '../src/themes/engine'
import { alarm, maintain, memoryFor, policy } from '../src/platform/memory'
import { isManual, secretKey } from '../src/core/headers'
import { replacement } from '../src/core/transfer'
import { matchingTerms, type Term } from '../src/core/terms'
import type { HistoryRow } from '../src/contracts/messages'
import {
  initial,
  Problem,
  resolve,
  update,
  siteState,
  updateSite,
  type Snapshot,
} from '../src/core/config'
import {
  plan,
  parts,
  prefix,
  sourceCap,
  clueBudget,
  type Plan,
  type Segment,
} from '../src/core/plan'
import { languageTag, limit, retryTransient, TransientFailure, ProviderFailure, type RetryWait, unknownOutcome, type Reading } from '../src/core/reader'
import { PageLimit, ledger, recordResult, reserve, withSlot } from '../src/platform/ledger'
import type { Preferences, Connection } from '../src/core/config'
import type { Access } from '../src/platform/vault'
import { authorize, send } from '../src/platform/transport'
import { Vault, type Envelope } from '../src/platform/vault'
import type { Command, ReaderCommand } from '../src/contracts/messages'

interface Replay {
  tabId: number
  page: string
  revision: number
  reading: Reading
  profile: Preferences['profile']
  summarize: boolean
  only: boolean
}
interface PausedPage {
  documentId: string
  reading: Reading
  profile: Preferences['profile']
  message: string
  completed: number
  cached: number
}
const pauseKey = (tabId: number) => 'pausedPage:' + tabId
const resumeKey = (tabId: number) => 'memoryTab:' + tabId
const restoring = new Map<number, Replay>()
interface Preview {
  memory?: Awaited<ReturnType<typeof memoryFor>>
  force?: boolean
  cacheOnly: boolean

  id: string
  host: string
  tabId: number
  documentId: string
  revision: number
  approvedOffset: number
  segment: Segment
  reading: Reading
  preferences: Preferences
  protected: boolean
  summaryInput?: string
  terms: Term[]
  affected?: string[]
}

const previews = new Map<number, Preview>()
const vault = new Vault(() => {
  for (const [tabId, preview] of previews) if (preview.protected) previews.delete(tabId)
  for (const [tabId, job] of jobs) if (job.protected) stop(tabId)
  void chrome.runtime.sendMessage({ kind: 'vaultChanged' }).catch(() => {})
})
async function languageFonts(): Promise<FontMap> {
  return ((await chrome.storage.local.get('languageFonts')).languageFonts as FontMap) ?? {}
}
async function envelope() {
  return (await chrome.storage.local.get('vault')).vault as Envelope | undefined
}
const changed = new Problem('تغيّر المستند أو الإعدادات. أعد المعاينة.')
const denied = new Problem('افتح الإضافة من تبويب المقال واسمح بقراءة الصفحة.')
const noText = new Problem('لم نجد نصًا قابلًا للترجمة هنا.')

async function snapshot(): Promise<Snapshot> {
  return ((await chrome.storage.local.get('config')).config as Snapshot | undefined) ?? initial
}

async function activePage() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) throw denied
  return { url: tab.url, incognito: tab.incognito, tabId: tab.id, host: new URL(tab.url).hostname }
}

async function reader(tabId: number, documentId: string, command: ReaderCommand) {
  return chrome.tabs.sendMessage(tabId, command, { documentId }).catch(() => {
    throw changed
  })
}

interface Job extends Preview {
  waiting?: RetryWait
  controller: AbortController
  access?: Access
  providerSession: string
  connection: Connection
  busy: boolean
  dirty: boolean
  cached: number
  missed: number
  completed: number
  summarize: boolean
}
const jobs = new Map<number, Job>()
function stop(tabId: number) {
  restoring.delete(tabId)
  previews.delete(tabId)
  const job = jobs.get(tabId)
  if (!job) return
  jobs.delete(tabId)
  job.controller.abort()
  void reader(tabId, job.documentId, { kind: 'stop', id: job.id }).catch(() => {})
}
function stopAll() {
  restoring.clear()
  previews.clear()
  for (const tabId of jobs.keys()) stop(tabId)
}

function stopHost(host: string) {
  for (const [tabId, pending] of previews) if (pending.host === host) previews.delete(tabId)
  for (const [tabId, job] of jobs) if (job.host === host) stop(tabId)
}

// A rule for another hostname does not change this job's approved inputs.
function configChanged(previous?: Snapshot, next?: Snapshot) {
  if (!previous || !next) return stopAll()
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (
    next.needsApproval ||
    !same(previous.active.connection, next.active.connection) ||
    !same(previous.active.user, next.active.user)
  )
    return stopAll()
  for (const [tabId, item] of [...previews, ...jobs]) {
    if (item.revision === next.revision) continue
    if (
      item.revision !== previous.revision ||
      !same(previous.active.hosts[item.host], next.active.hosts[item.host])
    )
      stop(tabId)
    else item.revision = next.revision
  }
}

async function verify(job: Job) {
  const { tabId, documentId, id, connection, access, controller } = job
  controller.signal.throwIfAborted()
  const tab = await chrome.tabs.get(tabId)
  if (
    !tab.url ||
    new URL(tab.url).hostname !== job.host ||
    (await snapshot()).revision !== job.revision ||
    !(await reader(tabId, documentId, { kind: 'check', id }))
  )
    throw changed
  await authorize(connection, access)
  access?.check()
  controller.signal.throwIfAborted()
}

const miss = new Error('cache miss')
async function request(job: Job, sample: Plan) {
  const {
    memory,
    controller: { signal },
  } = job
  const id = await memory
    ?.identify([job.connection, job.preferences.profile, sample])
    .catch(() => undefined)
  if (memory && id && !job.force) {
    const rows = await memory.read(id).catch(() => undefined)
    signal.throwIfAborted()
    if (rows) return { rows, translation: rows[0]!, cached: true }
  }
  if (job.cacheOnly) throw miss
  const result = await network(job, sample)
  if (memory && id) await memory.write(id, result.rows, signal).catch(() => {})
  return { ...result, cached: false }
}
async function network(job: Job, sample: Plan) {
  const {
    documentId,
    connection,
    access,
    preferences,
    controller: { signal },
  } = job
  return retryTransient(
    () =>
      withSlot(async () => {
        await verify(job)
        const finish = await reserve(
          documentId,
          preferences.profile,
          signal,
          preferences.requestLimit,
          job.approvedOffset,
        )
        try {
          const result = await send(connection, sample, signal, access, job.providerSession)
          await finish(result.tokens)
          return result
        } catch (error) {
          await finish(null, error instanceof Problem ? error.message : unknownOutcome)
          if (error instanceof TransientFailure) {
            const maximum = preferences.requestLimit ?? limit
            if ((await ledger(documentId)).attempts.length >= job.approvedOffset + maximum)
              throw new PageLimit('وصلت إلى حد الصفحة (' + maximum + ' محاولة).')
          }
          throw error
        }
      }, signal),
    signal,
    (wait) => {
      job.waiting = wait
      if (!signal.aborted) progress(job, 'جارٍ الترجمة')
    },
  )
}

async function translate(job: Job, segment: Segment) {
  const { documentId, preferences } = job
  const translations: string[] = []
  const contexts = new Set<string>()
  const used = new Map<string, Term['translation']>()
  let cached = true
  let summary = ''
  if (job.summarize && job.summaryInput && !job.completed) {
    const result = await request(job, {
      source: job.summaryInput,
      context: '',
      target: preferences.target,
      language: segment.language,
      summary: true,
    })
    summary = prefix(result.translation, 120)
  }
  for (const sample of parts(
    { ...segment, manual: !!job.reading.source },
    preferences,
    summary,
    job.terms,
  )) {
    for (const { phrase, translation } of sample.terms ?? []) used.set(phrase, translation)
    const result = await request(job, sample)
    cached &&= result.cached
    contexts.add(sample.context)
    if (sample.batch) translations.push(...result.rows)
    else translations[0] = [translations[0], result.translation].filter(Boolean).join(' ')
  }
  await verify(job)
  const shown = await reader(job.tabId, documentId, {
    kind: 'show',
    id: job.id,
    translations,
    target: preferences.target,
    contexts: [...contexts],
    terms: Array.from(used, ([phrase, translation]) => ({ phrase, translation })),
    profile: preferences.profile,
  })
  if (!shown) throw changed
  job.controller.signal.throwIfAborted()
  if (!job.completed) await recordResult()
  if (cached) job.cached += translations.length
  job.completed += translations.length
  if (!job.controller.signal.aborted) progress(job, 'اكتملت ' + job.completed + ' · جارٍ الترجمة')
}

function progress(job: Job, message: string, paused = false) {
  void chrome.runtime
    .sendMessage({
      kind: 'progress',
      waiting: job.waiting,
      paused,
      id: job.id,
      message,
      cached: job.cached,
      completed: job.completed,
      running: jobs.get(job.tabId) === job,
    })
    .catch(() => {})
}

async function pump(job: Job, first?: Segment) {
  if (job.busy) {
    job.dirty = true
    return
  }
  job.busy = true
  try {
    let current = first
    do {
      job.dirty = false
      while (!job.controller.signal.aborted) {
        current ??= await reader(job.tabId, job.documentId, { kind: 'next', id: job.id })
        if (current === null) break
        if (!current) throw changed
        try {
          await translate(job, current)
        } catch (error) {
          if (!job.cacheOnly || error !== miss) throw error
          job.missed++
          if (!(await reader(job.tabId, job.documentId, { kind: 'skip', id: job.id })))
            throw changed
          // Bound the cost of scanning a completely different document on reload.
          if (job.missed >= 100) break
        }
        const retry = job.affected?.shift()
        if (retry) {
          current = await reader(job.tabId, job.documentId, {
            kind: 'scan',
            id: job.id,
            reading: job.reading,
            batchSize: 1,
            sourceLimit: sourceCap(job.preferences),
            retry,
          })
          if (!current) throw changed
          continue
        }
        if (job.reading.scope !== 'page') {
          if (jobs.get(job.tabId) === job) stop(job.tabId)
          return
        }
        current = undefined
      }
    } while (job.dirty && !job.controller.signal.aborted)
    if (job.cacheOnly && jobs.get(job.tabId) === job) {
      await chrome.storage.session.set({
        ['memoryHits:' + job.tabId]: {
          documentId: job.documentId,
          count: job.cached,
          partial: job.missed > 0,
        },
      })
      if (jobs.get(job.tabId) === job) stop(job.tabId)
      progress(job, 'اكتملت الاستعادة المحلية')
      return
    }
    if (!job.controller.signal.aborted)
      progress(job, 'اكتملت الترجمة · ' + job.completed + ' · بانتظار نص جديد')
  } catch (error) {
    if (!job.controller.signal.aborted) {
      if (jobs.get(job.tabId) !== job) return
      stop(job.tabId)
      const message = error instanceof Problem ? error.message : unknownOutcome
      const atLimit = error instanceof PageLimit
      const paused = job.reading.scope === 'page' &&
        (atLimit || (error instanceof ProviderFailure && job.completed > 0))
      const notice = paused && atLimit ? message + ' عاين الباقي للموافقة على محاولات إضافية.' : message
      if (paused) {
        const { documentId, reading, completed, cached } = job
        const saved: PausedPage = {
          documentId,
          reading,
          completed,
          cached,
          profile: job.preferences.profile,
          message: notice,
        }
        await chrome.storage.session.set({ [pauseKey(job.tabId)]: saved })
      }
      progress(job, notice, paused)
    }
    throw error
  } finally {
    job.busy = false
  }
}

async function state(tabId: number) {
  const key = 'readerTab:' + tabId
  const documentId = (await chrome.storage.session.get(key))[key]
  if (typeof documentId !== 'string') return
  const current = await reader(tabId, documentId, { kind: 'state' }).catch(() => null)
  if (!current) return
  const hitKey = 'memoryHits:' + tabId
  const hits = (await chrome.storage.session.get(hitKey))[hitKey] as
    { documentId: string; count: number; partial: boolean } | undefined
  const record = await ledger(documentId)
  const job = jobs.get(tabId)
  const saved = (await chrome.storage.session.get(pauseKey(tabId)))[pauseKey(tabId)] as
    PausedPage | undefined
  const paused = !job && saved?.documentId === documentId ? saved : undefined
  const warning =
    paused?.message ??
    record.warning ??
    (record.attempts.at(-1)?.pending && !job
      ? 'توقّف عامل الإضافة أثناء الطلب. ' + unknownOutcome
      : undefined)
  const countTokens = (attempts: typeof record.attempts) =>
    attempts.every((a) => a.tokens !== null && !a.pending)
      ? attempts.reduce((sum, a) => sum + a.tokens!, 0)
      : null
  const usage = Array.from(new Set(record.attempts.map((a) => a.profile)), (profile) => {
    const group = record.attempts.filter((a) => a.profile === profile)
    return { profile, calls: group.length, tokens: countTokens(group) }
  })
  return {
    id: job?.id,
    waiting: job?.waiting,
    paused: !!paused,
    reading: job?.reading ?? paused?.reading,
    profile: job?.preferences.profile ?? paused?.profile,
    only: current.only,
    warning,
    attempts: record.attempts.length,
    completed: job?.completed ?? paused?.completed,
    cached:
      job?.cached ?? paused?.cached ?? (hits?.documentId === documentId ? hits.count : undefined),
    partial: !job && hits?.documentId === documentId && hits.partial,
    tokens: countTokens(record.attempts),
    usage,
  }
}

async function open() {
  await navigator.locks.request('journey', async () => {
    if (!(await chrome.storage.session.get('startedAt')).startedAt) {
      await chrome.storage.session.set({ startedAt: Date.now() })
    }
  })
  const { active, revision, needsApproval } = await snapshot()
  const page = await activePage().catch(() => null)
  return {
    origin:
      page &&
      !page.incognito &&
      (/^https:/.test(page.url) || ['127.0.0.1', 'localhost', '[::1]'].includes(page.host))
        ? new URL(page.url).origin
        : undefined,
    memory: !!page && !page.incognito && (await policy()).enabled,
    state: page && (await state(page.tabId)),
    revision,
    host: page?.host,
    site: page && siteState(active, page.host),
    terms:
      page && Object.hasOwn(active.hosts, page.host) ? (active.hosts[page.host]?.terms ?? []) : [],
    needsApproval,
    connection: active.connection,
    preferences: resolve(active, page?.host ?? ''),
  }
}

// Keep paragraph text in memory. Only the reader knows the original nodes.
async function invalidateTerms(host: string, before: Term[], after: Term[]) {
  const session = await chrome.storage.session.get(null)
  await Promise.all(
    Object.entries(session).map(async ([key, doc]) => {
      if (!key.startsWith('readerTab:') || typeof doc !== 'string') return
      const tabId = Number(key.slice('readerTab:'.length))
      const tab = await chrome.tabs.get(tabId).catch(() => null)
      if (!tab?.url || new URL(tab.url).hostname !== host) return
      const rows: HistoryRow[] = await reader(tabId, doc, {
        kind: 'history',
        includePartial: true,
      }).catch(() => [])
      const keys = rows
        .filter(({ text, language, target }) => {
          const sample = { source: text, language, target }
          return (
            JSON.stringify(matchingTerms(before, sample)) !==
            JSON.stringify(matchingTerms(after, sample))
          )
        })
        .map((row) => row.key)
      if (keys.length) await reader(tabId, doc, { kind: 'invalidate', keys }).catch(() => {})
    }),
  )
}

async function handle(command: Command, options: boolean, replay?: Replay) {
  if (command.kind === 'memory') {
    if (command.action && 'clear' in command.action && command.action.clear) {
      stopHost(command.action.clear)
    } else if (command.action && ('clear' in command.action || !command.action.policy.enabled)) {
      stopAll()
      const keys = await chrome.storage.session.getKeys()
      await chrome.storage.session.remove(
        keys.filter((k) => k.startsWith('memoryTab:') || k.startsWith('memoryHits:')),
      )
    }
    return maintain(command.action)
  }
  if (command.kind === 'vault') return vault.state((await envelope()) !== undefined)
  if (command.kind === 'lock') {
    if (vault.state(true) !== 'local') vault.lock()
    return
  }
  const check = vault.checkpoint()
  if (command.kind === 'unlock') {
    return navigator.locks.request('config', async () => {
      const record = await envelope()
      if (!record) throw changed
      check()
      if (vault.state(true) !== 'locked') throw changed
      await vault.unlock(
        record,
        command.password,
        command.remember === true,
        command.local === true,
      )
    })
  }
  if (!replay) vault.interact()
  if (command.kind === 'open') return open()
  if (command.kind === 'settings') return snapshot()
  if (command.kind === 'transfer') {
    return navigator.locks.request('config', async () => {
      const current = await snapshot()
      const next = replacement(current, command.revision, command.text)
      try {
        await chrome.storage.local.set({ config: next })
      } catch {
        throw new Problem('تعذّر حفظ النسخة. بقيت الإعدادات الحالية دون تغيير. راجع مساحة التخزين.')
      }
      stopAll()
      if (vault.state(true) !== 'local') vault.lock()
      return next
    })
  }
  if (command.kind === 'tune')
    return navigator.locks.request('config', async () => {
      const current = await snapshot()
      const {
        profile,
        inputLimit,
        sourceLimit,
        contextLimit,
        batchSize,
        requestLimit,
        instructions,
      } = command.preferences
      const user = {
        ...current.active.user,
        profile,
        inputLimit,
        sourceLimit,
        contextLimit,
        batchSize,
        requestLimit,
        instructions,
      }
      const next = update(current, command.revision, { ...current.active, user })
      await chrome.storage.local.set({ config: next })
      stopAll()
      return next
    })
  if (command.kind === 'connect') {
    return navigator.locks.request('config', async () => {
      const current = await snapshot()
      const next = update(current, command.revision, {
        ...current.active,
        connection: command.connection,
        user: { ...current.active.user, profile: command.profile },
      })
      const connection = next.active.connection!
      if (
        connection.binding &&
        (connection.binding !== current.active.connection?.binding ||
          connection.endpoint !== current.active.connection.endpoint)
      )
        throw new Problem('تغيّرت الوجهة. أعد ربط المفتاح.')
      const input = command.credential
      if (input || connection.binding) check()
      // A blank value can only refer to the same header of the currently bound connection.
      const existing = vault.access(connection)
      if (existing) await authorize(connection, existing)
      const prior = existing?.secrets(connection)
      const secrets: Record<string, string> = {}
      const rows = connection.headers ?? []
      function collect(key: string) {
        const value = input?.secrets[key] || prior?.[key]
        if (!value) throw new Problem('أعد ربط جميع القيم السرية بالوجهة.')
        secrets[key] = value
      }
      for (const row of rows)
        if (row.enabled !== false && row.source === 'secret') collect(secretKey(row.name))
      if (input && Object.hasOwn(input.secrets, 'bearer') && !rows.some(isManual)) collect('bearer')
      const protectedConnection = Object.keys(secrets).length > 0
      if (protectedConnection && !secrets.bearer) next.headerOnly = true
      else delete next.headerOnly
      if (!protectedConnection) delete connection.binding
      const exists = protectedConnection && (await envelope()) !== undefined
      if (protectedConnection) check()
      const prepared =
        protectedConnection && input
          ? await vault.prepare(
              connection.endpoint,
              secrets,
              exists,
              input.password,
              input.confirmation,
              connection.adapter,
              connection.binding,
              input.local === true,
            )
          : undefined
      if (prepared) connection.binding = prepared.binding
      const access = prepared?.access ?? vault.access(connection)
      await withSlot(() => send(connection, undefined, undefined, access), access?.signal)
      access?.check()
      delete next.needsApproval
      await prepared?.persist()
      await chrome.storage.local.set({ config: next, ...(prepared && { vault: prepared.record }) })
      prepared?.activate()
      stopAll()
      return next.revision
    })
  }
  if (command.kind === 'site') {
    const { host, change, revision } = command
    if (!options && (await activePage()).host !== host) throw changed
    if ('blocked' in change && change.blocked) stopHost(host)
    return navigator.locks.request('config', async () => {
      const current = await snapshot()
      const next = updateSite(current, revision, host, change)
      await chrome.storage.local.set({ config: next })
      stopHost(host)
      return { revision: next.revision, site: siteState(next.active, host) }
    })
  }
  const { tabId, host, url, incognito } = await activePage()
  if (replay && (replay.tabId !== tabId || restoring.get(tabId) !== replay)) throw changed
  if (!replay && ['stop', 'restore', 'preview'].includes(command.kind)) {
    restoring.delete(tabId)
    if (command.kind !== 'preview') await chrome.storage.session.remove(pauseKey(tabId))
    await chrome.storage.session.remove([resumeKey(tabId), 'memoryHits:' + tabId])
  }
  if (command.kind === 'direction') {
    await chrome.storage.local.set({ smartDirection: command.smart })
    return chrome.tabs.sendMessage(tabId, command, { frameId: 0 }).catch(() => false)
  }
  if (command.kind === 'reader') {
    const { active } = await snapshot()
    if (resolve(active, host).blocked) throw new Problem('الترجمة متوقفة لهذا الموقع.')
    const [frame] = await chrome.scripting
      .executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content-scripts/content.js'],
      })
      .catch(() => {
        throw denied
      })
    if (!frame?.documentId || (await activePage()).tabId !== tabId) throw denied
    await chrome.storage.session.set({ ['readerTab:' + tabId]: frame.documentId })
    const { theme, appearance } = await chrome.storage.local.get(['theme', 'appearance'])
    return reader(tabId, frame.documentId, {
      kind: 'reader',
      fonts: await languageFonts(),
      locale: resolveLocale(
        (await chrome.storage.local.get('uiLanguage')).uiLanguage,
        navigator.language,
      ),
      smart: (await chrome.storage.local.get('smartDirection')).smartDirection === true,
      appearance: (appearance as Appearance) ?? initialAppearance(String(theme)),
    })
  }
  if (command.kind === 'terms') {
    if (host !== command.host) throw changed
    return navigator.locks.request('config', async () => {
      const current = await snapshot()
      const hosts = { ...current.active.hosts }
      const rule = Object.hasOwn(hosts, host) ? hosts[host]! : {}
      const next = update(current, command.revision, {
        ...current.active,
        hosts: { ...hosts, [host]: { ...rule, terms: command.terms } },
      })
      await chrome.storage.local.set({ config: next })
      stopHost(host)
      const terms = next.active.hosts[host]!.terms!
      await invalidateTerms(host, rule.terms ?? [], terms)
      return { revision: next.revision, terms }
    })
  }
  if (command.kind === 'history') {
    const key = 'readerTab:' + tabId
    const doc = (await chrome.storage.session.get(key))[key]
    return typeof doc === 'string' ? reader(tabId, doc, { kind: 'history' }).catch(() => []) : []
  }
  if (command.kind === 'view')
    return chrome.tabs.sendMessage(tabId, command, { frameId: 0 }).catch(() => false)
  if (command.kind === 'stop') return stop(tabId)
  if (command.kind === 'restore') {
    stop(tabId)
    return chrome.tabs.sendMessage(tabId, { kind: 'restore' }, { frameId: 0 }).catch(() => false)
  }
  const { active, revision, needsApproval } = await snapshot()
  const connection = active.connection
  if (!connection) throw new Problem('أضف نموذجًا لترجمة أول صفحة.')
  if (resolve(active, host).blocked) throw new Problem('الترجمة متوقفة لهذا الموقع.')
  if (needsApproval) throw new Problem('راجع الوجهة واختبر الاتصال من الإعدادات أولًا.')
  if (connection.binding) check()
  const access = vault.access(connection)
  if (command.kind === 'preview') {
    if (revision !== command.revision) throw changed
    await authorize(connection, access)
    const preferences = resolve(active, host, command.preferences)
    update(initial, 0, { ...initial.active, user: command.preferences })
    preferences.target = languageTag(preferences.target)
    const reading = { ...command.reading, target: preferences.target }
    if (command.retry) reading.scope = 'passage'
    if (reading.fast && reading.scope === 'page') {
      preferences.batchSize = 12
      preferences.sourceLimit = Math.min(1500, preferences.inputLimit ?? 1900)
    } else reading.fast = false
    if (reading.source) reading.source = languageTag(reading.source)
    if (!['page', 'selection', 'passage'].includes(reading.scope)) throw denied
    const memory =
      incognito || !(await policy()).enabled
        ? undefined
        : await memoryFor(url, access ? vault.memoryKey() : undefined).catch(() => undefined)
    if (replay) {
      if (
        memory?.page !== replay.page ||
        restoring.get(tabId) !== replay ||
        jobs.has(tabId) ||
        previews.has(tabId)
      )
        throw changed
    } else stop(tabId)
    const [frame] = await chrome.scripting
      .executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content-scripts/content.js'],
      })
      .catch(() => {
        throw denied
      })
    const page = await activePage()
    if (
      !frame?.documentId ||
      frame.frameId !== 0 ||
      page.tabId !== tabId ||
      page.url !== url ||
      (replay && restoring.get(tabId) !== replay)
    )
      throw denied
    const documentId = frame.documentId
    const id = crypto.randomUUID()
    const terms = Object.hasOwn(active.hosts, host) ? (active.hosts[host]?.terms ?? []) : []
    if (command.affected) {
      const rows: HistoryRow[] = await reader(tabId, documentId, { kind: 'history' })
      if (
        !command.retry ||
        new Set([command.retry, ...command.affected]).size !== command.affected.length + 1 ||
        ![command.retry, ...command.affected].every((key) =>
          rows.some(
            (row) =>
              row.key === key &&
              row.stale &&
              row.language === reading.source &&
              row.target === reading.target,
          ),
        )
      )
        throw changed
    }
    const saved = (await chrome.storage.session.get(pauseKey(tabId)))[pauseKey(tabId)] as
      PausedPage | undefined
    const resume = !replay && reading.scope === 'page' && saved?.documentId === documentId
    const spent = (await ledger(documentId)).attempts.length
    const maximum = preferences.requestLimit ?? limit
    // Only a new, explicitly labelled confirmation can approve another bounded run.
    const approvedOffset = reading.scope === 'page' && !replay && spent >= maximum ? spent : 0
    if (replay && restoring.get(tabId) !== replay) throw changed
    const segment: Segment | null = await reader(tabId, documentId, {
      kind: 'scan',
      fonts: await languageFonts(),
      locale: resolveLocale(
        (await chrome.storage.local.get('uiLanguage')).uiLanguage,
        navigator.language,
      ),
      smart: (await chrome.storage.local.get('smartDirection')).smartDirection === true,
      retry: command.retry,
      resume: (resume || approvedOffset > 0) && !command.force,
      batchSize: reading.scope === 'page' ? (preferences.batchSize ?? 1) : 1,
      sourceLimit: sourceCap(preferences),
      id,
      reading,
    })
    if (!segment) throw noText
    const sample = plan({ ...segment, manual: !!reading.source }, preferences, '', terms)
    const summaryInput =
      preferences.profile === 'deep' &&
      reading.scope !== 'selection' &&
      sample.context &&
      clueBudget(segment, preferences, sample.source) >= sample.context.length + 20
        ? prefix(sample.context, Math.min(300, sourceCap(preferences)))
        : undefined
    if (!sample.source) throw noText
    access?.check()
    await chrome.storage.session.set({ ['readerTab:' + tabId]: documentId })
    const remaining = Math.max(0, maximum + approvedOffset - spent)
    access?.check()
    if (replay && (restoring.get(tabId) !== replay || segment.article)) throw changed
    previews.set(tabId, {
      cacheOnly: !!replay,
      memory,
      force: !!command.force || !!command.retry,
      id,
      host,
      tabId,
      documentId,
      revision,
      segment,
      approvedOffset,
      preferences,
      reading,
      protected: !!access,
      terms,
      affected: command.affected,
      summaryInput: remaining >= 2 ? summaryInput : undefined,
    })
    return {
      sample,
      approvedOffset,
      summaryInput: remaining >= 2 ? summaryInput : undefined,
      sourceLimit: sourceCap(preferences),
      id,
      remaining,
      article: segment.article,
      length: segment.text.length,
      selection: reading.scope === 'selection' ? segment.text : undefined,
    }
  }
  if (command.kind === 'confirm') {
    const pending = previews.get(tabId)
    if (
      !pending ||
      pending.cacheOnly !== !!replay ||
      host !== pending.host ||
      command.id !== pending.id ||
      revision !== pending.revision
    )
      throw changed
    previews.delete(tabId)
    const job: Job = {
      ...pending,
      providerSession: crypto.randomUUID(),
      connection,
      access,
      controller: new AbortController(),
      busy: false,
      dirty: false,
      completed: 0,
      cached: 0,
      missed: 0,
      summarize: command.summarize === true && !!pending.summaryInput,
    }
    jobs.set(tabId, job)
    void chrome.storage.session.remove(pauseKey(tabId))
    if ((await activePage().catch(() => null))?.tabId !== tabId) {
      if (jobs.get(tabId) === job) stop(tabId)
      throw changed
    }
    try {
      if (job.memory && job.reading.scope === 'page' && !job.segment.article) {
        if (replay) {
          // A display change can be newer than the cached page or session.
          const { translationOnly } = await chrome.storage.local.get('translationOnly')
          const only = typeof translationOnly === 'boolean' ? translationOnly : replay.only
          await reader(tabId, job.documentId, { kind: 'view', only })
        } else {
          const { only } = await reader(tabId, job.documentId, { kind: 'state' })
          job.controller.signal.throwIfAborted()
          const resume: Replay = {
            tabId,
            page: job.memory.page,
            reading: job.reading,
            revision,
            profile: job.preferences.profile,
            summarize: job.summarize,
            only,
          }
          await chrome.storage.session.set({ [resumeKey(tabId)]: resume })
          // Persist only on opted-in sites. The URL is represented by its keyed page ID.
          if (await revisitEnabled(url)) {
            const key = await job.memory.identify(['revisit-v1'])
            await job.memory
              .write(key, [JSON.stringify(resume)], job.controller.signal)
              .catch(() => {})
          }
        }
      }
    } catch (error) {
      if (jobs.get(tabId) === job) stop(tabId)
      throw error
    }
    await pump(job, pending.segment)
    return job.completed
  }
  throw denied
}

async function revisitEnabled(url: string) {
  const key = 'revisit:' + new URL(url).origin
  return (await chrome.storage.local.get(key))[key] === true
}

async function previousVisit(tabId: number) {
  const tab = await chrome.tabs.get(tabId)
  if (
    !tab.active ||
    tab.incognito ||
    !tab.url ||
    !/^https?:/.test(tab.url) ||
    !(await revisitEnabled(tab.url)) ||
    !(await policy()).enabled
  )
    return
  const { active, revision } = await snapshot()
  const connection = active.connection
  if (!connection || resolve(active, new URL(tab.url).hostname).blocked) return
  const memory = await memoryFor(tab.url, connection.binding ? vault.memoryKey() : undefined)
  if (!memory) return
  const row = await memory.read(await memory.identify(['revisit-v1']))
  if (!row?.[0]) return
  const saved: Replay = JSON.parse(row[0])
  if (saved.page !== memory.page || saved.revision !== revision) return
  return { ...saved, tabId }
}

async function restoreMemory(tabId: number) {
  const key = resumeKey(tabId)
  let saved = (await chrome.storage.session.get(key))[key] as Replay | undefined
  if (!saved) saved = await previousVisit(tabId)
  if (!saved || jobs.has(tabId) || previews.has(tabId) || restoring.has(tabId)) return
  restoring.set(tabId, saved)
  try {
    const { reading, revision, profile, summarize } = saved
    const preview = (await handle(
      { kind: 'preview', reading, revision, preferences: { profile, target: reading.target } },
      false,
      saved,
    )) as { id: string }
    await handle({ kind: 'confirm', id: preview.id, summarize }, false, saved)
  } finally {
    if (restoring.get(tabId) === saved) {
      restoring.delete(tabId)
      if (previews.get(tabId)?.cacheOnly) previews.delete(tabId)
    }
  }
}

export default defineBackground(() => {
  const trusted = chrome.storage.local
    .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    .then(() => envelope())
    .then((record) => vault.resume(record))
  const cleanup = () =>
    void policy()
      .then((p) => (p.enabled ? maintain() : undefined))
      .catch(() => {})
  cleanup()
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === alarm) cleanup()
  })
  // An inactive tab cannot be inspected through activePage. Retry once on activation.
  const waiting = new Set<number>()
  const restore = (id: number) => void trusted.then(() => restoreMemory(id)).catch(() => {})
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    if (waiting.delete(tabId)) restore(tabId)
  })
  chrome.tabs.onRemoved.addListener((tabId) => {
    waiting.delete(tabId)
    stop(tabId)
    void chrome.storage.session.remove([
      'readerTab:' + tabId,
      pauseKey(tabId),
      resumeKey(tabId),
      'memoryHits:' + tabId,
    ])
  })
  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status === 'complete' && !tab.incognito) {
      if (tab.active) restore(tabId)
      else if (tab.url) waiting.add(tabId)
    }
    if (change.status === 'loading' || change.url) {
      waiting.delete(tabId)
      stop(tabId)
      if (change.url) void chrome.storage.session.remove(resumeKey(tabId))
    }
  })
  chrome.permissions.onRemoved.addListener(stopAll)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.languageFonts)
      void chrome.storage.session.get(null).then((items) => {
        for (const [key, doc] of Object.entries(items))
          if (key.startsWith('readerTab:') && typeof doc === 'string')
            void reader(Number(key.slice(10)), doc, {
              kind: 'fonts',
              fonts: (changes.languageFonts!.newValue as FontMap) ?? {},
            }).catch(() => {})
      })
    if (area === 'local' && changes.config)
      configChanged(changes.config.oldValue as Snapshot, changes.config.newValue as Snapshot)
  })
  chrome.runtime.onMessage.addListener((command: Command, sender, reply) => {
    if (sender.id !== chrome.runtime.id || (sender.frameId !== undefined && sender.frameId !== 0))
      return
    if (command.kind === 'fontFiles') {
      void fontFiles(command.name).then(reply, () => reply([]))
      return true
    }
    if (command.kind === 'saveAppearance' || command.kind === 'themeSettings') {
      if (!sender.tab?.id || sender.frameId !== 0 || !sender.documentId) return
      const action =
        command.kind === 'themeSettings'
          ? chrome.tabs.create({
              url: chrome.runtime.getURL(
                command.fonts ? 'options.html#fonts' : 'options.html#themes',
              ),
            })
          : navigator.locks.request('appearance', async () => {
              const previous = (await chrome.storage.local.get('appearance')).appearance as
                Appearance | undefined
              const next = command.appearance
              // An older open reader must never remove or resurrect imported themes.
              if (previous && JSON.stringify(previous.custom) !== JSON.stringify(next.custom))
                throw changed
              await chrome.storage.local.set({
                appearance: { ...next, sync: previous?.sync ?? false },
              })
            })
      void action.then(
        () => reply(true),
        () => reply(false),
      )
      return true
    }
    if (command.kind === 'wake') {
      const job = sender.tab?.id !== undefined && jobs.get(sender.tab.id)
      if (
        !job ||
        sender.frameId !== 0 ||
        job.id !== command.id ||
        sender.documentId !== job.documentId ||
        job.reading.scope !== 'page'
      ) {
        reply(false)
        return
      }
      void pump(job).catch(() => {})
      reply(true)
      return
    }
    const shared = ['vault', 'lock', 'unlock', 'site'].includes(command.kind)
    const surface = ['memory', 'connect', 'settings', 'tune', 'transfer'].includes(command.kind)
      ? 'options.html'
      : 'popup.html'
    if (
      sender.url !== chrome.runtime.getURL(surface) &&
      !(shared && sender.url === chrome.runtime.getURL('options.html'))
    )
      return
    trusted
      .then(() => handle(command, sender.url === chrome.runtime.getURL('options.html')))
      .then(
        (value) => reply({ value }),
        (error) =>
          reply({
            error:
              error instanceof Problem ? error.message : 'تعذّر إتمام العملية. أعد فتح الإضافة.',
          }),
      )
    return true
  })
})
