import { test, expect, chromium } from '@playwright/test'
import { tls } from './tls'
import { cpSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:https'
import { once } from 'node:events'

const token = 'dummy-key-anonymous-74291'
const password = 'passphrase-fake-vault-823754'
async function fixture(dir: string) {
  const { cert, key, spki } = tls(dir)
  const requests: { path: string; auth?: string[] }[] = []
  const requestsByProtocol: {
    headers: typeof import('node:http').IncomingMessage.prototype.headersDistinct
    body: string
  }[] = []
  const behavior = { status: 200, location: '', hold: false }
  const server = createServer({ cert, key }, (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Content-Type', 'text/html')
      return res.end(
        '<article><h1>Firewall rules</h1><p>The port is blocked.</p><p>Check the TCP settings.</p></article>',
      )
    }
    requests.push({ path: req.url!, auth: req.headersDistinct.authorization })
    if (req.url?.startsWith('/custom')) {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        requestsByProtocol.push({ headers: req.headersDistinct, body })
        res.end(
          JSON.stringify({ content: [{ type: 'text', text: 'ترجمة' }], stop_reason: 'end_turn' }),
        )
      })
      return
    }
    if (behavior.hold) return
    res.statusCode = behavior.status
    if (behavior.status === 307) res.setHeader('Location', behavior.location)
    res.end(
      behavior.status === 200
        ? JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] })
        : token,
    )
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    server,
    requestsByProtocol,
    requests,
    behavior,
    spki,
    url: 'https://127.0.0.1:' + (server.address() as { port: number }).port,
  }
}

test('TLS probes, page translations, restart, lock, endpoint changes, redirects and credential errors', async ({}, info) => {
  const a = await fixture(info.outputPath('a')),
    b = await fixture(info.outputPath('b'))
  const path = info.outputPath('extension'),
    profile = info.outputPath('profile')
  cpSync('.output/chrome-mv3', path, { recursive: true })
  const manifest = JSON.parse(readFileSync(path + '/manifest.json', 'utf8'))
  manifest.host_permissions = ['https://127.0.0.1/*']
  writeFileSync(path + '/manifest.json', JSON.stringify(manifest))
  const errors: string[] = []
  async function launch() {
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      locale: 'ar',
      executablePath: process.env.CHROMIUM_PATH,
      args: [
        '--disable-extensions-except=' + path,
        '--load-extension=' + path,
        '--ignore-certificate-errors-spki-list=' + a.spki + ',' + b.spki,
      ],
    })
    context.on('weberror', (e) => errors.push(e.error().message))
    context.on('console', (e) => {
      if (e.text().includes(token) || e.text().includes(password)) errors.push('secret in console')
    })
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const base = worker.url().split('/background.js')[0]
    const popup = await context.newPage()
    await popup.goto(base + '/popup.html')
    await expect(popup.locator('#status')).not.toContainText('جارٍ قراءة')
    const options = await context.newPage()
    await options.goto(base + '/options.html')
    await expect(options.locator('#test')).toBeEnabled()
    return { context, worker, popup, options }
  }
  let browser = await launch()
  try {
    const { options, popup, worker, context } = browser
    const start = await worker.evaluate(async () =>
      Number((await chrome.storage.session.get('startedAt')).startedAt),
    )
    await worker.evaluate((t) => {
      Date.now = () => t
    }, start + 120000)
    await options.selectOption('#provider', 'custom')
    await options.fill('#url', a.url + '/one?v=1')
    await options.fill('#model', 'small')
    await options.selectOption('#auth', 'new')
    await options.check('#protect')
    await options.fill('#password', password)
    await options.fill('#confirmation', password)
    await options.fill('#token', token)
    await options.click('#test')
    await expect(options.locator('#status')).toContainText('نجح')
    await expect(options.locator('#token')).toHaveValue('')
    await worker.evaluate((t) => {
      Date.now = () => t
    }, start + 180000)
    await worker.evaluate(() => chrome.storage.local.set({ memory: { enabled: true, days: 30 } }))
    await popup.reload()
    await expect(popup.locator('#lock')).toBeVisible()
    const article = await context.newPage()
    await article.goto(a.url)
    await popup.reload()
    if (!(await popup.locator('#force').isVisible()))
      await popup.locator('#preferences > summary').click()
    await expect(popup.locator('#force')).toBeVisible()
    await popup.selectOption('#scope', 'passage')
    await article.evaluate(
      (endpoint) => window.postMessage({ kind: 'connect', connection: { endpoint } }),
      b.url,
    )
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await expect(popup.locator('body')).not.toContainText(token)
    await popup.click('#go', { force: true })
    await expect(article.locator('[data-ai-translation]')).toHaveText('ترجمة')
    expect(a.requests).toEqual(Array(2).fill({ path: '/one?v=1', auth: ['Bearer ' + token] }))
    const storage = await worker.evaluate(async () => ({
      elapsed: Date.now() - Number((await chrome.storage.session.get('startedAt')).startedAt),
      local: await chrome.storage.local.get(null),
      session: await chrome.storage.session.get(null),
    }))
    expect(storage.elapsed).toBe(180000)
    expect(storage.session).toMatchObject({
      startedAt: start,
      firstResult: { elapsedMs: 180000, withinFiveMinutes: true },
    })
    expect(JSON.stringify(storage.session)).not.toContain('The port')
    for (const secret of [token, password]) expect(JSON.stringify(storage)).not.toContain(secret)
    await options.click('#transfer summary')
    await expect(options.locator('#download')).toBeHidden()
    await options.click('#previewExport')
    const file = options.waitForEvent('download')
    await options.click('#download')
    const json = readFileSync(await (await file).path(), 'utf8')
    expect(json).toBe(await options.locator('#exportContent').textContent())
    expect(JSON.parse(json)).toEqual({
      version: 1,
      user: { profile: 'balanced' },
      hosts: {},
      connection: { endpoint: a.url + '/one?v=1', model: 'small' },
    })
    await options.click('#closeExport')
    await popup.click('#undo', { force: true })
    await expect(article.locator('[data-ai-translation]')).toHaveCount(0)
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await popup.click('#go', { force: true })
    await expect(article.locator('[data-ai-translation]')).toHaveText('ترجمة')
    expect(a.requests).toHaveLength(2)
    await popup.click('#undo', { force: true })
    if (!(await popup.locator('#force').isVisible()))
      await popup.locator('#preferences > summary').click()
    await popup.check('#force', { force: true })
    a.behavior.hold = true
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await popup.click('#go', { force: true })
    await expect.poll(() => a.requests.length).toBe(3)
    await popup.click('#lock', { force: true })
    await expect(popup.locator('#unlock')).toBeVisible()
    await expect(popup.locator('#go')).toBeEnabled()
    await expect(article.locator('[data-ai-translation]')).toHaveCount(0)
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeHidden()
    await expect(article.locator('[data-ai-translation]')).toHaveCount(0)
    expect(a.requests).toHaveLength(3)
    a.behavior.hold = false
    await popup.check('#remember', { force: true })
    await popup.fill('#password', password)
    await popup.click('#unlock', { force: true })
    await expect(popup.locator('#lock')).toBeVisible()
    const cdp = await context.newCDPSession(article)
    const targets = await cdp.send('Target.getTargets')
    const target = targets.targetInfos.find(
      (t) => t.url === worker.url() && t.type === 'service_worker',
    )!
    await cdp.send('Target.closeTarget', { targetId: target.targetId })
    await article.waitForTimeout(300)
    await popup.reload()
    await expect(popup.locator('#lock')).toBeVisible()
    expect(a.requests).toHaveLength(3)
    await popup.click('#lock', { force: true })
    await expect(popup.locator('#unlock')).toBeVisible()
    expect(
      await popup.evaluate(
        async () => (await chrome.storage.session.get('vaultSessionKey')).vaultSessionKey,
      ),
    ).toBeUndefined()
    await popup.check('#remember', { force: true })
    await popup.fill('#password', password)
    await popup.click('#unlock', { force: true })
    await expect(popup.locator('#lock')).toBeVisible()
    await context.close()
    browser = await launch()
    const settings = browser.options
    await expect(settings.locator('#unlock')).toBeVisible()
    await settings.fill('#password', 'wrong')
    await settings.click('#unlock')
    await expect(settings.locator('#status')).toContainText('تعذر فتح')
    expect(await browser.worker.evaluate(() => chrome.storage.local.get(null))).toEqual(
      storage.local,
    )
    await settings.fill('#password', password)
    await settings.click('#unlock')
    await expect(settings.locator('#lock')).toBeVisible()
    expect(a.requests).toHaveLength(3)
    await settings.fill('#url', a.url + '/two?v=1')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('تغيّرت')
    expect(a.requests).toHaveLength(3)
    await settings.selectOption('#auth', 'new')
    await settings.fill('#token', token)
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('نجح')
    expect(a.requests.at(-1)).toEqual({ path: '/two?v=1', auth: ['Bearer ' + token] })
    a.behavior.status = 307
    a.behavior.location = b.url + '/redirect'
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('ربط')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('ربط')
    expect(a.requests).toHaveLength(5)
    expect(b.requests).toHaveLength(0)
    a.behavior.status = 401
    await settings.selectOption('#auth', 'new')
    await settings.fill('#token', token)
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('HTTP 401')
    await expect(settings.locator('body')).not.toContainText(token)
    await settings.click('#lock')
    await expect(settings.locator('#unlock')).toBeVisible()
    expect(a.requests).toHaveLength(6)
    a.behavior.status = 200
    await settings.click('#transfer summary')
    await settings.setInputFiles('#importFile', {
      name: 'transfer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(json),
    })
    await settings.click('#previewImport')
    await expect(settings.locator('#changes')).toContainText('/two?v=1')
    await expect(settings.locator('#changes')).toContainText('/one?v=1')
    await settings.click('#applyTransfer')
    await expect(settings.locator('#url')).toHaveValue(a.url + '/one?v=1')
    await expect(settings.locator('#saved')).toBeDisabled()
    expect(a.requests).toHaveLength(6)
    await settings.selectOption('#auth', 'new')
    await settings.fill('#password', password)
    await settings.click('#unlock')
    await settings.fill('#token', token)
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('نجح')
    expect(a.requests.at(-1)).toEqual({ path: '/one?v=1', auth: ['Bearer ' + token] })
    await settings.click('#previewExport')
    await expect(settings.locator('#exportContent')).toHaveText(json)
    await settings.click('#rollback')
    await settings.click('#applyTransfer')
    await expect(settings.locator('#url')).toHaveValue(a.url + '/two?v=1')
    await expect(settings.locator('#saved')).toBeDisabled()
    expect(a.requests).toHaveLength(7)
    await settings.selectOption('#auth', 'new')
    await settings.fill('#password', password)
    await settings.click('#unlock')
    await expect(settings.locator('#lock')).toBeVisible()
    await settings.fill('#token', token)
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('نجح')
    await settings.selectOption('#adapter', 'claude-messages')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('تغيّرت')
    expect(a.requests).toHaveLength(8)
    await settings.fill('#url', b.url + '/custom/messages?region=2')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('تغيّرت')
    expect(b.requests).toHaveLength(0)
    await settings.selectOption('#auth', 'new')
    await settings.fill('#model', 'org/model:small')
    await settings.fill('#token', 'second-credential')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('نجح')
    expect(b.requests).toEqual([{ path: '/custom/messages?region=2', auth: undefined }])
    expect(b.requestsByProtocol[0]!.headers).toMatchObject({
      'x-api-key': ['second-credential'],
      'anthropic-version': ['2023-06-01'],
    })
    expect(JSON.parse(b.requestsByProtocol[0]!.body)).toMatchObject({
      model: 'org/model:small',
      messages: [{ role: 'user', content: 'Translate hello into Arabic.' }],
    })
    expect(errors).toEqual([])
  } finally {
    await browser.context.close()
    a.server.close()
    b.server.close()
  }
  for (const entry of readdirSync(profile, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const data = readFileSync(join(entry.parentPath, entry.name))
    for (const secret of [token, password]) {
      expect(data.includes(secret), entry.name).toBe(false)
      expect(data.includes(Buffer.from(secret, 'utf16le')), entry.name).toBe(false)
    }
  }
})

for (const migrate of [false, true]) {
  test(
    'passwordless local key survives restart and retains encrypted memory ' +
      (migrate ? 'after migration' : 'by default'),
    async ({}, info) => {
      const api = await fixture(info.outputPath('server'))
      const path = info.outputPath('extension')
      cpSync('.output/chrome-mv3', path, { recursive: true })
      const manifest = JSON.parse(readFileSync(path + '/manifest.json', 'utf8'))
      manifest.host_permissions = ['https://127.0.0.1/*']
      writeFileSync(path + '/manifest.json', JSON.stringify(manifest))
      try {
        for (const restart of [false, true]) {
          const context = await chromium.launchPersistentContext(info.outputPath('profile'), {
            channel: 'chromium',
            locale: 'ar',
            executablePath: process.env.CHROMIUM_PATH,
            args: [
              '--disable-extensions-except=' + path,
              '--load-extension=' + path,
              '--ignore-certificate-errors-spki-list=' + api.spki,
            ],
          })
          try {
            const worker =
              context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
            const options = await context.newPage()
            await options.goto(new URL('/options.html', worker.url()).href)
            await expect(options.locator('#test')).toBeEnabled()
            if (!restart) {
              await worker.evaluate(() =>
                chrome.storage.local.set({ memory: { enabled: true, days: 30 } }),
              )
              await options.selectOption('#provider', 'custom')
              await options.fill('#url', api.url + '/local')
              await options.fill('#model', 'small')
              await options.selectOption('#reasoningEffort', 'low')
              await options.selectOption('#auth', 'new')
              await expect(options.locator('#password')).toBeHidden()
              if (migrate) {
                await options.check('#protect')
                await options.fill('#password', password)
                await options.fill('#confirmation', password)
              }
              await options.fill('#token', token)
              await options.click('#test')
              await expect(options.locator('#status')).toContainText('نجح')
            }
            if (restart) {
              await expect(options.locator('#auth')).toHaveValue('saved')
              await expect(options.locator('#model')).toHaveValue('small')
              await expect(options.locator('#reasoningEffort')).toHaveValue('low')
              await expect(options.locator('#savedConnection')).toBeVisible()
              await expect(options.locator('#token')).toHaveValue('')
            }
            if (restart || !migrate) {
              await expect(options.locator('#vaultState')).toContainText('محفوظ على هذا الجهاز')
              await expect(options.locator('#password')).toBeHidden()
              await expect(options.locator('#lock')).toBeHidden()
            }
            const popup = await context.newPage()
            const article = await context.newPage()
            await article.goto(api.url)
            await popup.goto(new URL('/popup.html', worker.url()).href)
            await expect(popup.locator('#panel')).toBeVisible()
            if (restart || !migrate) await expect(popup.locator('#vault')).toBeHidden()
            await expect(popup.locator('#view')).toHaveValue(restart ? 'only' : 'both')
            if (!restart) await popup.selectOption('#view', 'only')
            await popup.selectOption('#scope', 'passage')
            await popup.click('#go', { force: true })
            await expect(popup.locator('#review')).toBeVisible()
            await popup.click('#go', { force: true })
            await expect(article.locator('[data-ai-translation]')).toHaveText('ترجمة')
            expect(api.requests).toHaveLength(2)
            expect(api.requests[1]?.auth).toEqual(['Bearer ' + token])
            if (migrate && !restart) {
              await popup.click('#lock', { force: true })
              await popup.fill('#password', 'wrong')
              await popup.click('#localize', { force: true })
              await expect(popup.locator('#status')).toContainText('تعذر فتح')
              await popup.fill('#password', password)
              await popup.click('#localize', { force: true })
              await expect(popup.locator('#vault')).toBeHidden()
            }
            if (restart) {
              await options.bringToFront()
              await options.click('#test')
              await expect(options.locator('#status')).toContainText('نجح')
              expect(api.requests[2]?.auth).toEqual(['Bearer ' + token])
            }
            const data = await worker.evaluate(async () =>
              JSON.stringify([
                await chrome.storage.local.get(null),
                await chrome.storage.session.get(null),
              ]),
            )
            for (const secret of [token, password, 'vaultSessionKey'])
              expect(data).not.toContain(secret)
          } finally {
            await context.close()
          }
        }
      } finally {
        api.server.closeAllConnections()
        api.server.close()
      }
    },
  )
}
