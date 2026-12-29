import { test, expect, chromium, type Page, type TestInfo } from '@playwright/test'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'

// Single-row fixtures return plain text. Batch fixtures use the unconfigured defaults.
async function launch(info: TestInfo, batchSize: number | null = 1) {
  const headers: Record<string, string[] | undefined>[] = []
  const requests: { source: string; system: string; input: string }[] = []
  let respond = (res: ServerResponse) =>
    res.end(
      JSON.stringify({
        choices: [{ message: { content: 'ترجمة' } }],
        usage: { prompt_tokens: 12 },
      }),
    )
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Content-Type', 'text/html;charset=utf-8')
      return res.end(
        '<html lang="en"><p>The <a href="#link">port</a> is blocked.<span hidden>PRIVATE</span></p><p>العربية</p></html>',
      )
    }
    let body = ''
    for await (const chunk of req) body += chunk
    headers.push(req.headersDistinct)
    const messages = JSON.parse(body).messages
    const system = messages.length === 1 ? '' : messages[0].content
    const input = messages.at(-1).content
    requests.push({ source: input.split('Text: ').at(-1), system, input })
    respond(res)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  const path = info.outputPath('extension')
  cpSync('.output/chrome-mv3', path, { recursive: true })
  const manifest = JSON.parse(readFileSync(path + '/manifest.json', 'utf8'))
  manifest.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*']
  writeFileSync(path + '/manifest.json', JSON.stringify(manifest))
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'ar',
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
  })
  const errors: string[] = []
  context.on('weberror', (e) => errors.push(e.error().message))
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  await worker.evaluate(
    ({ endpoint, batchSize }) =>
      chrome.storage.local.set({
        config: {
          active: {
            version: 1,
            user: batchSize ? { batchSize } : {},
            hosts: {},
            connection: { endpoint, model: 'small' },
          },
          revision: 1,
        },
      }),
    { endpoint: url + '/api', batchSize },
  )
  const popup = await context.newPage()
  await popup.goto(worker.url().replace('background.js', 'popup.html'))
  await expect(popup.locator('#panel')).toBeVisible()
  const page = await context.newPage()
  await page.goto(url)
  return {
    popup,
    page,
    worker,
    requests,
    headers,
    context,
    url,
    setResponse(fn: (res: ServerResponse) => void) {
      respond = (res) => {
        fn(res)
        return res
      }
    },
    async close() {
      await context.close()
      server.closeAllConnections()
      server.close()
      expect(errors).toEqual([])
    },
  }
}
async function expand(popup: Page, id: string) {
  const section = popup.locator('#' + id)
  if (!(await section.evaluate((el) => (el as HTMLDetailsElement).open)))
    await section.locator(':scope > summary').click()
}

async function approve(popup: Page) {
  await popup.click('#go', { force: true })
  await expect(popup.locator('#review')).toBeVisible()
  await popup.click('#go', { force: true })
}

test('selection, manual language and local usage by profile', async ({}, info) => {
  const { popup, page, worker, requests, close, setResponse } = await launch(info)
  try {
    await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector('a')!))
    await popup.selectOption('#scope', 'selection')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'economy')
    await popup.fill('#language', 'fr')
    await popup.fill('#target', 'pt-BR')
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
    expect(requests).toEqual([
      {
        source: 'port',
        system: expect.stringContaining('from French into Brazilian Portuguese'),
        input: 'Text: port',
      },
    ])
    await popup.click('#undo', { force: true })
    await popup.selectOption('#scope', 'passage')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'balanced')
    setResponse((res) => res.end(JSON.stringify({ choices: [{ message: { content: 'بديل' } }] })))
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('بديل')
    const report = await worker.evaluate(async () => {
      const store = await chrome.storage.session.get(null)
      const record = Object.entries(store).find(([k]) => k.startsWith('reader:'))![1] as {
        attempts: { profile: string; tokens: number | null }[]
      }
      return record.attempts.map(({ profile, tokens }) => ({
        profile,
        tokens: tokens ?? 'unmeasured',
      }))
    })
    expect(report).toEqual([
      { profile: 'economy', tokens: 12 },
      { profile: 'balanced', tokens: 'unmeasured' },
    ])
    await info.attach('synthetic-usage', {
      body: JSON.stringify(report),
      contentType: 'application/json',
    })
  } finally {
    await close()
  }
})

test('full text, new blocks, repeated scrolling, keyboard view/theme, stop and restore', async ({}, info) => {
  const { popup, page, worker, requests, close } = await launch(info)
  try {
    const text = Array.from({ length: 46 }, (_, i) => 'Sentence no ' + i + '. ').join('') + 'End.'
    await page.evaluate((text) => {
      const section = document.createElement('div')
      section.style.marginTop = '1800px'
      section.textContent = text
      document.body.append(section)
    }, text)
    await approve(popup)
    const outputs = page.locator('[data-ai-translation]')
    await expect(outputs).toHaveCount(2)
    expect(requests.map((p) => p.source).join('')).toBe('The port is blocked.' + text)
    const first = await worker.evaluate(() => chrome.storage.session.get('firstResult'))
    await page.evaluate(() => {
      scrollTo(0, document.body.scrollHeight)
      const p = document.createElement('p')
      p.id = 'later'
      p.textContent = 'The next paragraph'
      document.body.append(p)
    })
    await expect(outputs).toHaveCount(3)
    await page.evaluate(() => {
      const p = document.getElementById('later')!
      p.hidden = true
      p.hidden = false
      scrollTo(0, 0)
    })
    await popup.locator('#view').press('End')
    await expect(page.locator('p').first()).toBeHidden()
    await popup.locator('#view').press('Home')
    await expect(page.locator('p').first()).toBeVisible()
    await expand(popup, 'preferences')
    await popup.locator('#theme').press('End')
    await expect(popup.locator('#theme')).toBeFocused()
    await expect(popup.locator('html')).toHaveCSS('color-scheme', 'dark')
    await popup.locator('#theme').press('ArrowUp')
    await expect(popup.locator('html')).toHaveCSS('color-scheme', 'light')
    await popup.locator('#theme').press('Home')
    await expect(popup.locator('html')).toHaveCSS('color-scheme', 'light dark')
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'normal')
    expect(await worker.evaluate(() => chrome.storage.session.get('firstResult'))).toEqual(first)
    await popup.click('#stop', { force: true })
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<p>After stop</p>'))
    await popup.click('#undo', { force: true })
    await expect(outputs).toHaveCount(0)
    await popup.reload()
    await expect(popup.locator('#panel')).toBeVisible()
    await expect(popup.locator('#stop')).toBeHidden()
    await page.click('a')
    await expect(page).toHaveURL(/#link$/)
    expect(requests).toHaveLength(5)
  } finally {
    await close()
  }
})

test('stale response, explicit retry and stop during work', async ({}, info) => {
  const { popup, page, requests, close, setResponse } = await launch(info)
  try {
    let held: ServerResponse
    setResponse((res) => {
      held = res
    })
    await approve(popup)
    await expect.poll(() => requests.length).toBe(1)
    await page.evaluate(() => (document.querySelector('p')!.outerHTML = '<p>The replacement</p>'))
    held!.end(JSON.stringify({ choices: [{ message: { content: 'stale' } }] }))
    await expect(popup.locator('#status')).toContainText('تغيّر')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    await approve(popup)
    await expect.poll(() => requests.length).toBe(2)
    expect(requests.at(-1)?.source).toBe('The replacement')
    await popup.click('#stop', { force: true })
    await expect(popup.locator('#status')).toContainText('توقفت')
    held!.end(JSON.stringify({ choices: [{ message: { content: 'late' } }] }))
    await page.waitForTimeout(300)
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    expect(requests).toHaveLength(2)
  } finally {
    await close()
  }
})

test('document budget includes refused requests and survives profile changes', async ({}, info) => {
  const { popup, page, requests, setResponse, close } = await launch(info)
  try {
    await page.evaluate(
      () =>
        (document.body.innerHTML = Array.from(
          { length: 31 },
          (_, i) => '<p>The source ' + i + '</p>',
        ).join('')),
    )
    setResponse((res) => {
      if (requests.length === 30) res.writeHead(429, { 'Retry-After': '0' }).end()
      else res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] }))
    })
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('حد الصفحة')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(29)
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'economy')
    await popup.click('#direct', { force: true })
    await expect(popup.locator('#go')).toHaveText('متابعة بموافقة إضافية')
    await expect(popup.locator('#source')).toHaveText('The source 29')
    await popup.click('#cancel')
    expect(requests).toHaveLength(30)
  } finally {
    await close()
  }
})

test('two shared network slots across three simultaneous tabs', async ({}, info) => {
  const { popup, page, requests, context, url, setResponse, close } = await launch(info)
  try {
    const pending: ServerResponse[] = []
    setResponse((res) => pending.push(res))
    const pages = [page, await context.newPage(), await context.newPage()]
    for (const article of pages) {
      await article.goto(url)
      await article.bringToFront()
      await popup.reload()
      await approve(popup)
    }
    await expect.poll(() => requests.length).toBe(2)
    await page.waitForTimeout(300)
    expect(pending.length).toBe(2)
    pending.shift()!.end(JSON.stringify({ choices: [{ message: { content: 'done' } }] }))
    await expect.poll(() => requests.length).toBe(3)
    for (const res of pending)
      res.end(JSON.stringify({ choices: [{ message: { content: 'done' } }] }))
    for (const article of pages)
      await expect(article.locator('[data-ai-translation]')).toHaveCount(1)
  } finally {
    await close()
  }
})

test('429 retry, permission revocation while waiting, and 401', async ({}, info) => {
  const { popup, page, requests, worker, setResponse, close } = await launch(info)
  try {
    setResponse((res) => res.writeHead(401).end('private'))
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('رفضت')
    expect(requests).toHaveLength(1)
    setResponse((res) => res.writeHead(429, { 'Retry-After': '1' }).end('private'))
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('مؤقتًا')
    expect(requests).toHaveLength(3)
    await approve(popup)
    await expect.poll(() => requests.length).toBe(4)
    // Fixture origin is required. Simulate the browser denying the next permission check.
    await worker.evaluate(() => {
      Object.defineProperty(chrome.permissions, 'contains', { value: async () => false })
    })
    await page.waitForTimeout(1300)
    expect(requests).toHaveLength(4)
  } finally {
    await close()
  }
})

test('worker interruption keeps attempt counted without implicit resend', async ({}, info) => {
  const { popup, page, requests, context, worker, setResponse, close } = await launch(info)
  try {
    setResponse(() => {})
    await approve(popup)
    await expect.poll(() => requests.length).toBe(1)
    const cdp = await context.newCDPSession(page)
    const { targetInfos } = await cdp.send('Target.getTargets')
    const target = targetInfos.find(
      (item) => item.url === worker.url() && item.type === 'service_worker',
    )!
    await cdp.send('Target.closeTarget', { targetId: target.targetId })
    await page.waitForTimeout(300)
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('احتُسب')
    await page.evaluate(() =>
      document.body.insertAdjacentHTML('beforeend', '<p>The next paragraph</p>'),
    )
    await page.waitForTimeout(350)
    expect(requests).toHaveLength(1)
    await popup.click('#go', { force: true })
    await expect(popup.locator('#extent')).toContainText('29')
  } finally {
    await close()
  }
})

for (const elapsedMs of [299000, 301000]) {
  test('journey clock includes initial failure at ' + elapsedMs + 'ms', async ({}, info) => {
    const { popup, page, worker, close, setResponse } = await launch(info)
    try {
      setResponse((res) => res.writeHead(401).end())
      await approve(popup)
      await expect(popup.locator('#status')).toContainText('رفضت')
      expect(await worker.evaluate(() => chrome.storage.session.get('firstResult'))).toEqual({})
      await worker.evaluate(async (delay) => {
        const start = Number((await chrome.storage.session.get('startedAt')).startedAt)
        Date.now = () => start + delay
      }, elapsedMs)
      setResponse((res) =>
        res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] })),
      )
      await approve(popup)
      await expect(page.locator('[data-ai-translation]')).toHaveCount(1)
      await expect
        .poll(() => worker.evaluate(() => chrome.storage.session.get('firstResult')))
        .toEqual({ firstResult: { elapsedMs, withinFiveMinutes: elapsedMs === 299000 } })
    } finally {
      await close()
    }
  })
}

test('inspect the exact sent clues then retry just the chosen paragraph', async ({}, info) => {
  const { popup, page, context, worker, requests, close } = await launch(info)
  try {
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<h1>Network</h1><p>The first. The second.</p><p>The port is blocked.</p><p>The third. The fourth.<span hidden>PRIVATE</span></p><h2>Another section</h2>'),
    )
    await approve(popup)
    const outputs = page.locator('[data-ai-translation]')
    await expect(outputs).toHaveCount(5)
    expect(requests[1]?.input).toBe(
      'Topic: Network\nThe second.\nThe third.\nText: The port is blocked.',
    )
    await outputs.nth(2).click()
    const options = await context.newPage()
    await options.goto(worker.url().replace('background.js', 'options.html'))
    await options.click('#advanced summary')
    await options.fill('#instructions', 'Formal Arabic')
    await options.fill('#requestLimit', '6')
    await options.click('#tune')
    await expect(options.locator('#status')).toContainText('حُفظ')
    await page.bringToFront()
    await popup.reload()
    await expect(popup.locator('#previous')).toHaveText(
      'The port is blocked.\nالقرائن المرسلة\nNetwork\nThe second.\nThe third.',
    )
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'deep')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#context')).toContainText('The fourth.')
    await expect(popup.locator('#review')).not.toContainText('PRIVATE')
    await expect(popup.locator('#extent')).toContainText('المتبقي 1')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#status')).toContainText('اكتملت')
    expect(requests).toHaveLength(6)
    expect(requests[5]?.system).toContain('Formal Arabic')
    expect(requests[5]?.input).toBe(
      'Topic: Network\nThe second.\nThe third.\nThe first.\nThe fourth.\nText: The port is blocked.',
    )
    await expect(outputs).toHaveCount(5)
    await popup.selectOption('#retry', { index: 2 })
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'economy')
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('حد الصفحة')
    expect(requests).toHaveLength(6)
  } finally {
    await close()
  }
})

test('batch IDs reorder replies safely and reject duplicate rows', async ({}, info) => {
  const { popup, page, worker, requests, setResponse, close } = await launch(info)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as {
        active: { user: object }
      }
      config.active.user = { batchSize: 2 }
      await chrome.storage.local.set({ config })
    })
    await page.evaluate(() => (document.body.innerHTML = '<p>The first</p><p>The second</p>'))
    const reply = (id: number) =>
      setResponse((res) =>
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify([
                    { id, text: 'ثان' },
                    { id: 1, text: 'أول' },
                  ]),
                },
              },
            ],
          }),
        ),
      )
    reply(1)
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('بقي الأصل')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    expect(JSON.parse(requests[0]!.input).items).toEqual([
      { id: 1, text: 'The first' },
      { id: 2, text: 'The second' },
    ])
    reply(2)
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText(['أول', 'ثان'])
    expect(requests).toHaveLength(2)
  } finally {
    await close()
  }
})

test('summary uses separate consent, capped visible input and the same ledger', async ({}, info) => {
  const { popup, page, requests, worker, close } = await launch(info)
  try {
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<h1>Network</h1><p>The port is blocked.</p><p>' +
          'A'.repeat(315) +
          '<span hidden>PRIVATE</span></p>'),
    )
    await popup.selectOption('#scope', 'passage')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'deep')
    await approve(popup)
    await expect(popup.locator('#go')).toBeEnabled()
    expect(requests).toHaveLength(1)
    await popup.click('#go', { force: true })
    await expect(popup.locator('#summarize')).not.toBeChecked()
    await popup.check('#summarize')
    await popup.click('#cancel')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#summarize')).not.toBeChecked()
    const visible = await popup.locator('#summaryInput').textContent()
    expect(visible).toHaveLength(300)
    await popup.check('#summarize')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#go')).toBeEnabled()
    expect(requests).toHaveLength(3)
    expect(requests[1]?.system).toContain('Summarize')
    expect(requests[1]?.source).toBe(visible)
    expect(requests[2]?.input).toContain('ترجمة\nText: The port is blocked.')
    expect(JSON.stringify(requests)).not.toContain('PRIVATE')
    const local = await worker.evaluate(() => chrome.storage.session.get(null))
    expect(JSON.stringify(local)).not.toContain('Network')
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('36')
    await expect(popup.locator('#usage')).toContainText('36')
  } finally {
    await close()
  }
})

test('site glossary previews only affected rows, keeps budget and isolates language and site', async ({}, info) => {
  const { popup, page, url, requests, close, setResponse } = await launch(info)
  try {
    await page.evaluate(() =>
      document.body.insertAdjacentHTML('beforeend', '<p>The airport.</p><p>The port.</p>'),
    )
    await popup.reload()
    await approve(popup)
    const outputs = page.locator('[data-ai-translation]')
    await expect(outputs).toHaveCount(3)
    await outputs.first().click()
    await popup.reload()
    await expand(popup, 'siteTools')
    await popup.click('#glossary summary', { force: true })
    await expect(popup.locator('#termSource')).toHaveValue('en')
    await popup.fill('#phrase', 'port')
    await popup.fill('#translation', 'المنفذ')
    await popup.click('#saveTerm', { force: true })
    await expect(outputs).toHaveCount(1)
    await expect(page.locator('p:has-text("airport") + [data-ai-translation]')).toHaveCount(1)
    await popup.click('#matches button', { force: true })
    await expect(popup.locator('#source')).toHaveText('The port is blocked.\nThe port.')
    await expect(popup.locator('#terms')).toContainText('المنفذ')
    await expect(popup.locator('#extent')).toContainText('المتبقي 27')
    expect(requests).toHaveLength(3)
    setResponse((res) =>
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: requests.at(-1)!.input.includes('المنفذ') ? 'المنفذ' : 'الميناء',
              },
            },
          ],
        }),
      ),
    )
    await popup.click('#go', { force: true })
    await expect(outputs).toHaveText(['المنفذ', 'ترجمة', 'المنفذ'])
    expect(requests.slice(3).map((r) => r.source)).toEqual(['The port is blocked.', 'The port.'])
    await page.reload()
    await popup.reload()
    await approve(popup)
    await expect(outputs).toHaveText('المنفذ')
    await expect(popup.locator('#go')).toBeEnabled()
    await popup.fill('#target', 'fr')
    await approve(popup)
    await expect(outputs).toHaveText(['الميناء', 'الميناء'])
    expect(requests.at(-2)!.input).not.toContain('Glossary')
    await page.goto(url.replace('127.0.0.1', 'localhost'))
    await popup.reload()
    await approve(popup)
    await expect(outputs).toHaveText('الميناء')
    expect(requests.at(-1)!.input).not.toContain('Glossary')
    await page.goto(url)
    await popup.reload()
    await approve(popup)
    await expect(outputs).toHaveText('المنفذ')
    await expand(popup, 'siteTools')
    await popup.click('#glossary summary', { force: true })
    await popup.selectOption('#termList', '0')
    await popup.fill('#translation', 'منفذ')
    await popup.click('#saveTerm', { force: true })
    await expect(outputs).toHaveCount(0)
    await expect(popup.locator('#status')).toContainText('حُفظ المصطلح')
    await expect(popup.locator('#termList option').last()).not.toContainText('المنفذ')
    await popup.selectOption('#termList', '0')
    await popup.click('#deleteTerm', { force: true })
    await expect(popup.locator('#termList option')).toHaveCount(1)
    await popup.click('#matches button', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await popup.click('#go', { force: true })
    await expect(outputs).toHaveText('الميناء')
    expect(requests.at(-1)!.input).not.toContain('Glossary')
  } finally {
    await close()
  }
})

test('site profile, block during a request and reopen without a tab bypass', async ({}, info) => {
  const { popup, page, requests, setResponse, close, worker, url } = await launch(info)
  try {
    await popup.reload()
    await expect(popup.locator('#profileSource')).toContainText('الافتراضي')
    await expand(popup, 'siteTools')
    await popup.click('#site summary', { force: true })
    await popup.selectOption('#siteProfile', 'economy')
    await popup.click('#saveSite', { force: true })
    await expect(popup.locator('#profileSource')).toContainText('الموقع')
    await popup.reload()
    await expect(popup.locator('#profile')).toHaveValue('economy')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'deep')
    await expect(popup.locator('#profileSource')).toContainText('التبويب')
    let held: ServerResponse
    setResponse((res) => {
      held = res
    })
    await approve(popup)
    await expect.poll(() => requests.length).toBe(1)
    await expand(popup, 'siteTools')
    await popup.click('#site summary', { force: true })
    await popup.click('#blockSite', { force: true })
    await expect(popup.locator('#status')).toContainText('متوقفة')
    held!.end(JSON.stringify({ choices: [{ message: { content: 'late' } }] }))
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<p>The next.</p>'))
    await page.waitForTimeout(350)
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    await page.reload()
    await popup.reload()
    await expect(popup.locator('#go')).toBeDisabled()
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'balanced')
    await expect(popup.locator('#go')).toBeDisabled()
    const result = await popup.evaluate(async () =>
      chrome.runtime.sendMessage({
        kind: 'preview',
        revision: 3,
        preferences: { target: 'ar', profile: 'deep' },
        reading: { target: 'ar', scope: 'page' },
      }),
    )
    expect(result.error).toContain('متوقفة')
    expect(requests).toHaveLength(1)
    await page.goto(url.replace('127.0.0.1', 'localhost'))
    await popup.reload()
    await expect(popup.locator('#go')).toBeEnabled()
    await expect(popup.locator('#profile')).toHaveValue('balanced')
    await page.goto(url)
    await popup.reload()
    await expand(popup, 'siteTools')
    await popup.click('#site summary', { force: true })
    await popup.click('#blockSite', { force: true })
    await expect(popup.locator('#go')).toBeEnabled()
    expect(requests).toHaveLength(1)
    setResponse((res) => res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })))
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('ok')
    expect(requests).toHaveLength(2)
    const config = await worker.evaluate(
      async () => (await chrome.storage.local.get('config')).config,
    )
    expect(config).toMatchObject({
      active: { hosts: { '127.0.0.1': { preferences: { profile: 'economy' } } } },
    })
  } finally {
    await close()
  }
})

test('options save exact host rules without cancelling other sites', async ({}, info) => {
  const { page, popup, worker, context, close, requests, setResponse } = await launch(info)
  try {
    let held: ServerResponse
    setResponse((res) => {
      held = res
    })
    await approve(popup)
    await expect.poll(() => requests.length).toBe(1)
    const options = await context.newPage()
    await options.goto(worker.url().replace('background.js', 'options.html'))
    await expect(options.locator('#test')).toBeEnabled()
    await options
      .locator('details')
      .filter({ has: options.locator('#siteName') })
      .locator('summary')
      .click()
    await options.fill('#siteName', 'docs.example.org')
    await options.selectOption('#siteProfile', 'deep')
    await options.click('#saveSite')
    await expect(options.locator('#profileSource')).toContainText('الموقع')
    await options.click('#blockSite')
    await expect(options.locator('#status')).toContainText('متوقفة')
    held!.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
    await expect(page.locator('[data-ai-translation]')).toHaveText('ok')
    await options.fill('#siteName', 'docs.example.org:80')
    await options.click('#blockSite')
    await expect(options.locator('#status')).toContainText('/hosts')
    await options.fill('#siteName', 'docs.example.org')
    await expect(options.locator('#siteProfile')).toHaveValue('deep')
    await expect(options.locator('#blockSite')).toContainText('رفع')
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('import rejects invalid, stale and failed writes, keeps blocks and requires fresh consent', async ({}, info) => {
  const { popup, worker, context, requests, url, page, close } = await launch(info)
  try {
    const options = await context.newPage()
    await options.goto(worker.url().replace('background.js', 'options.html'))
    await options.click('#transfer summary')
    const snapshot = () =>
      worker.evaluate(async () => (await chrome.storage.local.get('config')).config)
    const before = await snapshot()
    const preview = async (data: unknown) => {
      await options.setInputFiles('#importFile', {
        name: 'settings.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      })
      await options.click('#previewImport')
    }
    const input = {
      version: 1,
      user: { profile: 'deep' },
      connection: { endpoint: url + '/api', model: 'small' },
      hosts: { 'private.test': { blocked: false } },
    }
    await preview({ ...input, connection: { ...input.connection, binding: 'secret-id' } })
    await expect(options.locator('#status')).toContainText('/connection')
    await expect(options.locator('body')).not.toContainText('secret-id')
    await expect(options.locator('#applyTransfer')).toBeHidden()
    expect(await snapshot()).toEqual(before)
    await preview(input)
    await expect(options.locator('#changes')).toContainText('deep')
    await options.getByText('قواعد المواقع', { exact: true }).click()
    await options.fill('#siteName', 'private.test')
    await options.click('#blockSite')
    await expect(options.locator('#blockSite')).toContainText('رفع')
    const blocked = await snapshot()
    await options.click('#applyTransfer')
    await expect(options.locator('#status')).toContainText('تغيّرت')
    expect(await snapshot()).toEqual(blocked)
    await preview(input)
    await worker.evaluate(() => {
      const local = chrome.storage.local
      const saved = local.set
      Object.defineProperty(local, 'set', {
        configurable: true,
        value: async () => {
          Object.defineProperty(local, 'set', { value: saved, configurable: true })
          throw new Error('storage failure')
        },
      })
    })
    await options.click('#applyTransfer')
    await expect(options.locator('#status')).toContainText('التخزين')
    expect(await snapshot()).toEqual(blocked)
    await preview(input)
    await options.click('#applyTransfer')
    await expect(options.locator('#profile')).toHaveValue('deep')
    const imported = await snapshot()
    expect(imported).toMatchObject({
      needsApproval: true,
      active: { hosts: { 'private.test': { blocked: true } } },
    })
    await page.bringToFront()
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('اختبر')
    const reply = await popup.evaluate(
      (revision) =>
        chrome.runtime.sendMessage({
          kind: 'preview',
          revision,
          reading: { scope: 'page' },
          preferences: { profile: 'deep', target: 'ar' },
        }),
      (imported as { revision: number }).revision,
    )
    expect(reply.error).toContain('اختبر')
    expect(requests).toHaveLength(0)
  } finally {
    await close()
  }
})

test('custom headers survive the probe, summary, 429 and batches and renew with each consent', async ({}, info) => {
  const { popup, page, worker, context, close, setResponse, requests, headers, url } =
    await launch(info)
  const key = 'example-manual-012',
    other = 'example-secret-123'
  try {
    const settings = await context.newPage()
    await settings.goto(worker.url().replace('background.js', 'options.html'))
    await expect(settings.locator('#test')).toBeEnabled()
    await settings.click('#custom summary')
    async function add(name: string, source = 'secret', value = '') {
      await settings.click('#addHeader')
      const row = settings.locator('#headers section').last()
      await row.locator('.name').fill(name)
      await row.locator('.source').selectOption(source)
      if (value) await row.locator(source === 'public' ? '.literal' : '.secret').fill(value)
      return row
    }
    await add('x-opencode-session', 'sessionId')
    await add('x-Locale', 'public', 'ar')
    const duplicate = await add('X-locale', 'public', 'fr')
    await settings.click('#test')
    await expect(duplicate.locator('.error')).toContainText('مكرر')
    await duplicate.locator('.remove').click()
    const off = await add('x-disabled', 'public', 'absent')
    await off.locator('.enabled').uncheck()
    await settings.selectOption('#auth', 'new')
    await settings.fill('#token', 'should-never-send')
    const auth = await add('Authorization', 'secret', key)
    await auth.locator('.prefix').fill('Token ')
    await settings.click('#test')
    await expect(auth.locator('.error')).toContainText('استبدال')
    expect(headers).toHaveLength(0)
    await auth.locator('.override').check()
    await expect(settings.locator('#auth')).toBeDisabled()
    await add('X-Trace-Private', 'secret', other)
    await settings.check('#protect')
    await settings.fill('#password', 'test-passphrase')
    await settings.fill('#confirmation', 'test-passphrase')
    await expect(settings.locator('#headerPreview')).not.toContainText(key)
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('نجح')
    await settings.click('#transfer summary')
    await settings.click('#previewExport')
    const exported = await settings.locator('#exportContent').textContent()
    expect(exported).toContain('x-opencode-session')
    expect(exported).not.toContain('x-disabled')
    expect(exported).not.toContain(headers[0]!['x-opencode-session']![0])
    const stored = JSON.stringify(await worker.evaluate(() => chrome.storage.local.get(null)))
    for (const secret of [key, other, 'should-never-send']) {
      expect(stored).not.toContain(secret)
      expect(exported).not.toContain(secret)
    }
    await settings.fill('#url', url + '/changed')
    await settings.click('#test')
    await expect(settings.locator('#status')).toContainText('تغيّرت')
    expect(headers).toHaveLength(1)
    await settings.close()
    await popup.reload()
    await page.bringToFront()
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<h1>Network</h1><p>The port is blocked.' +
          'B'.repeat(300) +
          '</p><p>' +
          'A'.repeat(315) +
          '</p>'),
    )
    await popup.selectOption('#scope', 'passage')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'deep')
    setResponse((res) => {
      if (headers.length === 3) {
        res.statusCode = 429
        res.setHeader('Retry-After', '0')
        res.end()
        return
      }
      res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] }))
    })
    await popup.click('#go', { force: true })
    await popup.check('#summarize')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#go')).toBeEnabled()
    expect(requests[1]?.system).toContain('Summarize')
    expect(headers).toHaveLength(5)
    expect(requests[2]?.source).toBe(requests[3]?.source)
    expect(requests[4]?.source).not.toBe(requests[3]?.source)
    await approve(popup)
    await expect(popup.locator('#go')).toBeEnabled()
    expect(headers).toHaveLength(7)
    const sessions = headers.map((row) => row['x-opencode-session']![0])
    expect(new Set(sessions.slice(1, 5)).size).toBe(1)
    expect(sessions[5]).toBe(sessions[6])
    expect(new Set(sessions).size).toBe(3)
    for (const row of headers) {
      expect(row.authorization).toEqual(['Token ' + key])
      expect(row['x-trace-private']).toEqual([other])
      expect(row['x-locale']).toEqual(['ar'])
      expect(row['x-disabled']).toBeUndefined()
      expect(row['x-opencode-session']).toHaveLength(1)
    }
    const restore = await context.newPage()
    await restore.goto(worker.url().replace('background.js', 'options.html'))
    await expect(restore.locator('#test')).toBeEnabled()
    await restore.click('#transfer summary')
    await restore.setInputFiles('#importFile', {
      name: 'headers.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exported!),
    })
    for (const action of ['#previewImport', '#rollback']) {
      await restore.click(action)
      await restore.click('#applyTransfer')
      await expect(restore.locator('#status')).toContainText('راجع الوجهة')
      await expect(restore.locator('#saved')).toBeDisabled()
      const authRow = restore.locator('#headers section').nth(action === '#rollback' ? 3 : 2)
      await expect(authRow.locator('.override')).not.toBeChecked()
      await authRow.locator('.override').check()
      await restore.fill('#password', 'test-passphrase')
      await restore.click('#unlock')
      await expect(restore.locator('#lock')).toBeVisible()
      await restore.click('#test')
      await expect(restore.locator('#status')).toContainText('إدخال سر')
      expect(headers).toHaveLength(7)
    }
  } finally {
    await close()
  }
})

test('restore remains available after import and rollback without a tested connection', async ({}, info) => {
  const { popup, worker, context, page, requests, close } = await launch(info)
  try {
    await popup.selectOption('#view', 'only')
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    await expect(page.locator('p').first()).toBeHidden()
    const options = await context.newPage()
    await options.goto(worker.url().replace('background.js', 'options.html'))
    await options.click('#transfer summary')
    await options.setInputFiles('#importFile', {
      name: 'settings.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, hosts: {}, user: {} })),
    })
    for (const action of ['#previewImport', '#rollback']) {
      await options.click(action)
      await options.click('#applyTransfer')
      await page.bringToFront()
      await popup.reload()
      await expect(popup.locator('#status')).toContainText(action === '#rollback' ? 'اختبر' : 'أضف')
      await expect(popup.locator('#undo')).toBeVisible()
      await expect(popup.locator('#go')).toBeHidden()
    }
    await popup.click('#undo', { force: true })
    await expect(page.locator('p').first()).toBeVisible()
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('clipped text never enters source, clues or requests', async ({}, info) => {
  const { popup, page, requests, close } = await launch(info)
  try {
    await page.evaluate(() => {
      document.body.innerHTML = `
        <h1 style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:50px">Heading PRIVATE</h1>
        <p style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden;width:65px">First line and then PRIVATE</p>
        <p>The visible text.</p>
        <p style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:50px">After PRIVATE</p>`
    })
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    expect(await popup.locator('#review').textContent()).not.toContain('PRIVATE')
    await expect(popup.locator('#source')).toHaveText('The visible text.')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#status')).toContainText('بانتظار')
    expect(requests.map((r) => r.source)).toEqual(['The visible text.'])
    expect(JSON.stringify(requests)).not.toContain('PRIVATE')
  } finally {
    await close()
  }
})

for (const scope of ['passage', 'page']) {
  test('reused node replaces stale output after ' + scope, async ({}, info) => {
    const { popup, page, requests, close } = await launch(info)
    try {
      await popup.selectOption('#scope', scope)
      await popup.selectOption('#view', 'only')
      await approve(popup)
      const paragraph = page.locator('p').first()
      await expect(paragraph).toBeHidden()
      if (scope === 'passage') await expect(popup.locator('#go')).toBeEnabled()
      await paragraph.evaluate((p) => {
        p.textContent = 'New feed text.'
      })
      if (scope === 'passage') {
        await expect(paragraph).toBeVisible()
        await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
      } else {
        await expect.poll(() => requests.length).toBe(2)
        await expect(paragraph).toBeHidden()
        await expect(page.locator('[data-ai-translation]')).toHaveCount(1)
        await paragraph.evaluate((p) => {
          p.innerHTML = 'New feed text.<span hidden>PRIVATE</span>'
        })
      }
      await page.waitForTimeout(350)
      expect(requests.map((r) => r.source)).toEqual(
        scope === 'page' ? ['The port is blocked.', 'New feed text.'] : ['The port is blocked.'],
      )
    } finally {
      await close()
    }
  })
}

test('view toggle preserves approved context during a delayed request', async ({}, info) => {
  const { popup, page, requests, close, setResponse } = await launch(info)
  try {
    await page.evaluate(() => {
      document.body.innerHTML =
        '<p>First sentence.<span hidden>PRIVATE</span></p><p>Second sentence.</p>'
    })
    let held: ServerResponse
    const reply = JSON.stringify({ choices: [{ message: { content: 'ok' } }] })
    setResponse((res) => {
      if (requests.length === 2) held = res
      else res.end(reply)
    })
    await popup.selectOption('#view', 'only')
    await approve(popup)
    await expect.poll(() => requests.length).toBe(2)
    expect.soft(requests[1]?.input).toContain('First sentence.')
    expect(JSON.stringify(requests)).not.toContain('PRIVATE')
    await popup.selectOption('#view', 'both')
    await expect(page.locator('p').first()).toBeVisible()
    held!.end(reply)
    await expect(page.locator('[data-ai-translation]')).toHaveCount(2)
    expect(requests).toHaveLength(2)
  } finally {
    await close()
  }
})

test('glossary uses full word boundaries across source limits and previews exact chunks', async ({}, info) => {
  const { popup, page, worker, requests, close } = await launch(info)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as {
        active: { user: object; hosts: object }
      }
      config.active.user = { sourceLimit: 21 }
      const terms = ['port', 'small harbor'].map((phrase) => ({
        source: 'en',
        target: 'ar',
        phrase,
        translation: 'ميناء',
      }))
      config.active.hosts = { '127.0.0.1': { terms } }
      await chrome.storage.local.set({ config })
    })
    await page.evaluate(() => {
      document.body.innerHTML =
        '<p>The long delay at airport.</p><p>The long delay at small harbor.</p>'
    })
    await popup.reload()
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    await expect(popup.locator('#go')).toBeEnabled()
    expect.soft(JSON.stringify(requests)).not.toContain('ميناء')
    await page
      .locator('p')
      .first()
      .evaluate((p) => p.remove())
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    const preview = await popup.locator('#source').textContent()
    expect.soft(preview).toBe('The long delay at ')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#go')).toBeEnabled()
    expect(requests[2]?.source).toBe(preview)
    expect(requests[3]?.source).toBe('small harbor.')
    expect(requests[3]?.input).toContain('ميناء')
  } finally {
    await close()
  }
})

test('fast page shows the first verified batch before the second response without adding table columns', async ({}, info) => {
  const { popup, page, requests, worker, setResponse, close } = await launch(info, null)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as any
      config.active.connection.model = 'deepseek-v4.1-flash'
      await chrome.storage.local.set({ config })
    })
    await page.evaluate(() => {
      document.body.innerHTML =
        '<article><table style="width:900px"><tr>' +
        [1, 2, 3, 4]
          .map((i) => '<td><strong>The feature ' + i + '</strong><br>Some details</td>')
          .join('') +
        '</tr></table>' +
        Array.from({ length: 40 }, (_, i) => '<p>The paragraph ' + i + '</p>').join('') +
        '</article>'
    })
    await popup.reload()
    await expect(popup.locator('#model')).toHaveText('deepseek-v4.1-flash')
    let release: (() => void) | undefined
    setResponse((res) => {
      if (!requests.at(-1)!.input.startsWith('{'))
        return void res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] }))
      const items = JSON.parse(requests.at(-1)!.input).items
      const reply = () =>
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify(
                    items.map(({ id }: { id: number }) => ({ id, text: 'ترجمة الفقرة رقم ' + id })),
                  ),
                },
              },
            ],
          }),
        )
      if (requests.length === 2) release = reply
      else reply()
    })
    const start = Date.now()
    await popup.click('#direct', { force: true })
    const outputs = page.locator('[data-ai-translation]')
    await expect(outputs).toHaveCount(12, { timeout: 3000 })
    console.log('Time to first 12 translated blocks (ms)', Date.now() - start)
    await expect.poll(() => !!release).toBe(true)
    release!()
    await expect(outputs).toHaveCount(44)
    expect(requests.length).toBe(4)
    await expect(page.locator('tr > *')).toHaveCount(4)
    await expect(page.locator('td [data-ai-translation]')).toHaveCount(4)
    await popup.selectOption('#view', 'only')
    await expect(page.locator('td strong').first()).toBeHidden()
    await expect(outputs.first()).toBeVisible()
    await popup.click('#undo', { force: true })
    await expect(page.locator('td > strong')).toHaveCount(4)
    await expect(outputs).toHaveCount(0)
  } finally {
    await close()
  }
})

test('fast page preserves progress and waits for explicit approval at a configured cap', async ({}, info) => {
  const { popup, page, worker, requests, setResponse, close } = await launch(info)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as any
      config.active.user = { requestLimit: 1 }
      await chrome.storage.local.set({ config, fastPreference: true })
    })
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<p>The first paragraph</p>'.repeat(12) + '<p>The last paragraph</p>'),
    )
    await popup.reload()
    await expect(popup.locator('#fast')).toBeChecked()
    setResponse((res) => {
      const content =
        requests.length === 1
          ? JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ id: i + 1, text: 'الأولى' })))
          : 'الأخيرة'
      res.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveCount(12)
    await expect(popup.locator('#status')).toContainText('حد الصفحة')
    await popup.click('#direct', { force: true })
    await expect(popup.locator('#go')).toHaveText('متابعة بموافقة إضافية')
    await expect(popup.locator('#source')).toHaveText('The last paragraph')
    expect(requests).toHaveLength(1)
    await popup.click('#go', { force: true })
    await expect(page.locator('[data-ai-translation]')).toHaveCount(13)
    expect(requests).toHaveLength(2)
  } finally {
    await close()
  }
})

test('Go stream can take longer than 25s without leaking reasoning or retrying', async ({}, info) => {
  test.setTimeout(50000)
  const { worker, popup, page, close, requests } = await launch(info)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as any
      const endpoint = 'https://opencode.ai/inference/go/openai/v1/chat/completions'
      config.active.connection = { endpoint, model: 'deepseek-v4.1-flash' }
      await chrome.storage.local.set({ config })
      // No outbound requests. Simulate a streamed provider entirely inside the test worker.
      chrome.permissions.contains = (async () => true) as typeof chrome.permissions.contains
      let calls = 0
      globalThis.fetch = async (url, init) => {
        if (url !== endpoint || !JSON.parse(String(init?.body)).stream || ++calls !== 1)
          throw Error()
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  'data: {"choices":[{"delta":{"reasoning_content":"PRIVATE"}}]}\r\n\r\n',
                ),
              )
              setTimeout(() => {
                const data = encoder.encode(
                  'data: {"choices":[{"delta":{"content":"المنفذ مغلق"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
                )
                for (const byte of data) controller.enqueue(Uint8Array.of(byte))
                controller.close()
              }, 26000)
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
    })
    await popup.reload()
    await expect(popup.locator('#model')).toHaveText('deepseek-v4.1-flash')
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('المنفذ مغلق', {
      timeout: 35000,
    })
    expect(requests).toHaveLength(0)
  } finally {
    await close()
  }
})

test('malformed response gives a safe persistent diagnostic without resending', async ({}, info) => {
  const { popup, page, requests, setResponse, close } = await launch(info)
  try {
    setResponse((res) => res.end('<html>PRIVATE</html>'))
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('JSON')
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('JSON')
    await expect(popup.locator('body')).not.toContainText('PRIVATE')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('reader presents original media and translations without a second request and restores the article', async ({}, info) => {
  const { popup, page, requests, close } = await launch(info)
  try {
    await page.evaluate(() => {
      document.body.innerHTML =
        '<nav>Outside navigation</nav><article><p>The port is blocked.</p><img alt="A graph" width="120" height="80" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="><video width="240" height="135"></video><p hidden>PRIVATE</p></article>'
      ;(globalThis as any).originalPlayer = document.querySelector('video')
    })
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await popup.click('#reader', { force: true })
    const reader = page.locator('[data-translator-reader]')
    await expect(reader.locator('dialog')).toBeVisible()
    await expect(reader.locator('main')).toContainText('ترجمة')
    await expect(reader.locator('main')).not.toContainText('PRIVATE')
    await expect(reader.locator('main')).not.toContainText('Outside navigation')
    await expect(reader.locator('img')).toHaveAttribute('alt', 'A graph')
    await expect(reader.locator('video')).toBeVisible()
    await reader.getByRole('button', { name: 'عرض الأصل' }).click()
    await expect(reader.locator('.source')).toBeVisible()
    await reader.getByRole('button', { name: 'تكبير الخط' }).click()
    await expect(reader.locator('main')).toHaveCSS('font-size', '22px')
    await page.keyboard.press('Escape')
    await expect(reader).toHaveCount(0)
    expect(
      await page.evaluate(
        () => document.querySelector('article > video') === (globalThis as any).originalPlayer,
      ),
    ).toBe(true)
    await expect(page.locator('video')).not.toHaveAttribute('controls', '')
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('reading layer opened before approval updates once the popup translates and remains out of prompts', async ({}, info) => {
  const { page, context, worker, popup, requests, close } = await launch(info)
  try {
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<p>The outside advertisement.</p><article><p>The port is blocked.</p><aside>The irrelevant promotion.</aside></article>'),
    )
    await popup.click('#reader', { force: true })
    const reader = page.locator('[data-translator-reader]')
    await expect(reader.locator('dialog')).toBeVisible()
    expect(requests).toHaveLength(0)
    const action = await context.newPage()
    await action.goto(new URL('/popup.html', worker.url()).href)
    await page.bringToFront()
    await expect(action.locator('#panel')).toBeVisible()
    await approve(action)
    await expect(reader.locator('main')).toContainText('ترجمة')
    await page.waitForTimeout(400)
    expect(requests.map((r) => r.source)).toEqual(['The port is blocked.'])
    await action.click('#undo', { force: true })
    await expect(reader).toHaveCount(0)
  } finally {
    await close()
  }
})

test('encrypted memory restores on reload, refreshes on demand and expires without sending', async ({}, info) => {
  const { context, worker, page, popup, requests, close } = await launch(info)
  try {
    const settings = await context.newPage()
    await settings.goto(worker.url().replace('background.js', 'options.html'))
    await settings.click('#memory summary')
    await expect(settings.locator('#memoryStats')).toContainText('مفعّلة')
    await expect(settings.locator('#memoryDays')).toHaveValue('30')
    await settings.check('#memoryEnabled')
    await settings.selectOption('#memoryDays', '1')
    await settings.click('#saveMemory')
    await expect(settings.locator('#memoryStats')).toContainText('مفعّلة')
    await page.bringToFront()
    await popup.reload()
    await expand(popup, 'preferences')
    await expect(popup.locator('#force')).toBeVisible()
    await popup.selectOption('#scope', 'page')
    await popup.check('#fast')
    await approve(popup)
    const translated = page.locator('[data-ai-translation]')
    await expect(translated).toHaveText('ترجمة')
    await expect(popup.locator('#status')).toContainText('بانتظار')
    await page.reload()
    await expect(translated).toHaveText('ترجمة')
    expect(requests).toHaveLength(1)
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('من الذاكرة 1')
    await popup.selectOption('#scope', 'page')
    await expand(popup, 'preferences')
    await popup.check('#force')
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('بانتظار')
    expect(requests).toHaveLength(2)
    const stored = await worker.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('translation-memory')
        req.onsuccess = () => resolve(req.result)
      })
      const rows = await new Promise<any[]>((resolve) => {
        const req = db.transaction('entries').objectStore('entries').getAll()
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return rows.map((row) => JSON.stringify(row) + new TextDecoder().decode(row.ciphertext))
    })
    expect(stored).toHaveLength(1)
    for (const text of ['ترجمة', 'blocked', '127.0.0.1']) expect(stored[0]).not.toContain(text)
    await worker.evaluate(() => {
      const now = Date.now()
      Date.now = () => now + 86400001
    })
    await page.reload()
    await expect
      .poll(() =>
        worker.evaluate(async () =>
          Object.entries(await chrome.storage.session.get(null)).some(
            ([k, v]) => k.startsWith('memoryHits:') && (v as { partial: boolean }).partial,
          ),
        ),
      )
      .toBe(true)
    await expect(translated).toHaveCount(0)
    expect(requests).toHaveLength(2)
    await settings.click('#memory summary')
    await settings.click('#memory summary')
    await expect(settings.locator('#memoryStats')).toContainText('0 دفعة')
  } finally {
    await close()
  }
})

test('memory skips changed context and can be erased by host', async ({}, info) => {
  const { worker, page, popup, requests, close, context } = await launch(info)
  try {
    await worker.evaluate(() => chrome.storage.local.set({ memory: { enabled: true, days: 30 } }))
    const translate = async () => {
      await popup.selectOption('#scope', 'passage')
      await approve(popup)
      await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
      await expect(popup.locator('#status')).toContainText('اكتملت')
      await popup.click('#undo', { force: true })
      await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    }
    await translate()
    await translate()
    expect(requests).toHaveLength(1)
    await page.evaluate(() =>
      document.body.insertAdjacentHTML('afterbegin', '<h2>Shipping routes</h2>'),
    )
    await translate()
    expect(requests).toHaveLength(2)
    const settings = await context.newPage()
    await settings.goto(worker.url().replace('background.js', 'options.html'))
    await settings.click('#memory summary')
    await expect(settings.locator('#memoryStats')).toContainText('2 دفعة')
    settings.on('dialog', (dialog) => dialog.accept())
    await settings.fill('#memoryHost', '127.0.0.1')
    await settings.click('#clearHost')
    await expect(settings.locator('#memoryStats')).toContainText('0 دفعة')
    await page.bringToFront()
    await translate()
    expect(requests).toHaveLength(3)
    await settings.uncheck('#memoryEnabled')
    await settings.click('#saveMemory')
    await expect(settings.locator('#memoryStats')).toContainText('متوقفة · 0 دفعة')
    expect(await worker.evaluate(() => chrome.alarms.get('translation-memory'))).toBeFalsy()
  } finally {
    await close()
  }
})

test('reload skips a changed paragraph, restores the rest and sends only misses after confirmation', async ({}, info) => {
  const { page, popup, worker, requests, close } = await launch(info)
  try {
    await worker.evaluate(() => chrome.storage.local.set({ memory: { enabled: true, days: 30 } }))
    let first = 'The old sentence.'
    await page.route(page.url(), (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<html lang="en"><p>' + first + '</p><p>The second paragraph.</p></html>',
      }),
    )
    await page.reload()
    await popup.selectOption('#scope', 'page')
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'economy')
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('بانتظار')
    expect(requests).toHaveLength(2)
    first = 'The changed sentence.'
    await page.reload()
    const output = page.locator('[data-ai-translation]')
    await expect(output).toHaveCount(1)
    await expect(page.locator('p').nth(1).locator('xpath=following-sibling::*[1]')).toHaveText(
      'ترجمة',
    )
    expect(requests).toHaveLength(2)
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('بانتظار')
    await expect(output).toHaveCount(2)
    expect(requests).toHaveLength(3)
    expect(requests[2]?.input).toContain(first)
  } finally {
    await close()
  }
})

test('reader keeps code isolated, renders Markdown and previews reader palettes without requests', async ({}, info) => {
  const { page, popup, requests, close, worker } = await launch(info)
  try {
    await page.evaluate(() => {
      document.body.innerHTML =
        '<article><h1>Guide</h1><p>Type <code>npm run demo</code> now.</p><pre><code class="language-js">const x = 2;\n  alert(x)</code></pre><pre hidden>SECRET</pre><pre class="language-markdown">## Title\n\n**Hello**\n\n```python\nprint(1)\n```</pre></article>'
    })
    await popup.click('#reader', { force: true })
    const r = page.locator('[data-translator-reader]')
    await expect(r.locator('main p code')).toHaveText('npm run demo')
    await expect(r.locator('main h2')).toHaveText('Title')
    await expect(r.locator('pre')).toHaveCount(2)
    await expect(r.locator('pre').first()).toHaveAttribute('dir', 'ltr')
    expect(await r.locator('pre').first().textContent()).toBe('const x = 2;\n  alert(x)')
    await expect(r.locator('pre .hljs-keyword').first()).toHaveText('const')
    await expect(r.locator('main')).not.toContainText('SECRET')
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(page.url()).origin,
    })
    await r.getByRole('button', { name: 'نسخ الكود' }).first().click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('const x = 2;\n  alert(x)')
    await r.getByRole('button', { name: 'نسخ Markdown' }).click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('```python\nprint(1)')

    await r.getByRole('button', { name: 'Aa المظهر' }).click()
    await expect(r.locator('.themes button')).toHaveCount(11)
    await r.getByRole('button', { name: /Dracula/ }).hover()
    await expect(r.locator('dialog')).toHaveCSS('background-color', 'rgb(40, 42, 54)')
    const layout = await page.evaluate(() => {
      const root = document.querySelector('[data-translator-reader]')!.shadowRoot!
      return (
        root.querySelector('aside')!.getBoundingClientRect().right <=
        root.querySelector('main')!.getBoundingClientRect().left
      )
    })
    expect(layout).toBe(true)
    await r.getByRole('button', { name: /Nord/ }).click()
    await expect
      .poll(() =>
        worker.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance),
      )
      .toMatchObject({ selected: 'nord' })
    await page.keyboard.press('Escape')
    await expect(r.locator('aside')).toBeHidden()
    await expect(r.locator('dialog')).toHaveCSS('background-color', 'rgb(46, 52, 64)')
    await page.keyboard.press('Escape')
    expect(requests).toHaveLength(0)
  } finally {
    await close()
  }
})
test('smart direction changes translated blocks in place and excludes code from the model', async ({}, info) => {
  const { page, popup, requests, close, setResponse } = await launch(info)
  try {
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<article><p>The new <code>top_secret()</code> method.</p><pre>PRIVATE</pre></article>'),
    )
    setResponse((res) =>
      res.end(JSON.stringify({ choices: [{ message: { content: 'English text only' } }] })),
    )
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    const output = page.locator('[data-ai-translation]')
    await expect(output).toHaveAttribute('dir', 'rtl')
    await expand(popup, 'preferences')
    await popup.check('#smartDirection', { force: true })
    await expect(output).toHaveAttribute('dir', 'ltr')
    await popup.click('#reader', { force: true })
    const r = page.locator('[data-translator-reader]')
    await expect(r.locator('main p[lang]')).toHaveAttribute('dir', 'ltr')
    await expect(r.locator('main p[lang] code')).toHaveText('top_secret()')
    expect(requests).toHaveLength(1)
    expect(requests[0]?.input).not.toMatch(/PRIVATE|top_secret/)
  } finally {
    await close()
  }
})
test('reader theme import, custom editing, export and UI sync', async ({}, info) => {
  const { page, popup, context, worker, close } = await launch(info)
  try {
    const opts = await context.newPage()
    await opts.goto(new URL('/options.html#themes', worker.url()).href)
    await opts.setInputFiles('#themeFile', {
      name: 'my.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        '{"name":"Sea Glass","colors":{"editor.background":"#123456","editor.foreground":"#fff"}}',
      ),
    })
    await expect(opts.locator('#themeStatus')).toContainText('تم الحفظ')
    await opts.check('#syncTheme')
    await expect(opts.locator('body')).toHaveCSS('background-color', 'rgb(18, 52, 86)')
    await page.bringToFront()
    await popup.click('#reader', { force: true })
    const r = page.locator('[data-translator-reader]')
    await expect(r.locator('dialog')).toHaveCSS('background-color', 'rgb(18, 52, 86)')
    await r.getByRole('button', { name: 'Aa المظهر' }).click()
    await r.getByText('خط الثيم وتخطيط المقال').click()
    const range = r.locator('input[type=range]').first()
    await range.focus()
    await range.press('ArrowRight')
    await expect(r.locator('main')).toHaveCSS('font-size', '21px')
    await page.keyboard.press('Escape')
    await opts.bringToFront()
    const download = opts.waitForEvent('download')
    await opts.click('#downloadTheme')
    const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
    expect(file.typography.fontSize).toBe(21)
    expect(file.colors['reader.background']).toBe('#123456')
  } finally {
    await close()
  }
})

test('language fonts override themes and update both surfaces without translating again', async ({}, info) => {
  const { page, popup, worker, requests, context, close } = await launch(info)
  try {
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    const output = page.locator('[data-ai-translation]')
    await expect(output).toHaveText('ترجمة')
    await expand(popup, 'interface')
    await popup.click('#fonts > summary', { force: true })
    await popup.selectOption('#languageFont', 'serif')
    await expect(output).toHaveCSS('font-family', 'serif')
    await popup.click('#reader', { force: true })
    const r = page.locator('[data-translator-reader]')
    await expect(r.locator('main p[lang=ar]')).toHaveCSS('font-family', 'serif')
    const opts = await context.newPage()
    await opts.goto(new URL('/options.html#fonts', worker.url()).href)
    await expect(opts.locator('#languageFont')).toHaveValue('serif')
    await opts.fill('#fontLanguage', 'en')
    await expect(opts.locator('#languageFont')).toHaveValue('')
    await opts.selectOption('#languageFont', 'monospace')
    await opts.fill('#fontLanguage', 'ar-SA')
    await expect(opts.locator('#languageFont')).toHaveValue('serif')
    await opts.selectOption('#languageFont', 'sans-serif')
    await expect(output).toHaveCSS('font-family', 'sans-serif')
    await expect(r.locator('main p[lang=ar]')).toHaveCSS('font-family', 'sans-serif')
    await page.bringToFront()
    await r.getByRole('button', { name: 'عرض الأصل' }).click()
    await expect(r.locator('.source')).toHaveCSS('font-family', 'monospace')
    await r.getByRole('button', { name: 'Aa المظهر' }).click()
    await r.getByRole('button', { name: /Nord/ }).click()
    await expect(r.locator('main p[lang=ar]')).toHaveCSS('font-family', 'sans-serif')
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('packaged Arabic fonts render on strict pages and in reader without remote calls', async ({}, info) => {
  const { popup, page, requests, context, close } = await launch(info)
  try {
    const remote: string[] = []
    context.on('request', (r) => {
      if (r.url().includes('googleapis.com') || r.url().includes('gstatic.com'))
        remote.push(r.url())
    })
    await page.evaluate(() => {
      const meta = document.createElement('meta')
      meta.httpEquiv = 'Content-Security-Policy'
      meta.content = "font-src 'none'"
      document.head.append(meta)
    })
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toBeVisible()
    await expand(popup, 'interface')
    await popup.click('#fonts > summary', { force: true })
    for (const name of ['Almarai', 'Noto Naskh Arabic', 'Tajawal', 'Cairo']) {
      await popup.selectOption('#languageFont', name)
      for (const surface of [popup, page])
        await expect
          .poll(() =>
            surface.evaluate(
              (f) =>
                Array.from(document.fonts).filter(
                  (face) => face.family === 'Reader ' + f && face.status === 'loaded',
                ).length,
              name,
            ),
          )
          .toBe(4)
      await expect(page.locator('[data-ai-translation]')).toHaveCSS(
        'font-family',
        new RegExp('Reader ' + name),
      )
    }
    await popup.click('#reader', { force: true })
    await expect(page.locator('[data-translator-reader] main p[lang=ar]')).toHaveCSS(
      'font-family',
      /Reader Cairo/,
    )
    expect(remote).toEqual([])
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})
test('English interface and reader preserve Arabic target and original content', async ({}, info) => {
  const { popup, page, context, worker, close } = await launch(info)
  try {
    await popup.click('#interface summary')
    await popup.selectOption('#uiLanguage', 'en')
    await expect(popup.locator('html')).toHaveAttribute('dir', 'ltr')
    await expect(popup.locator('#go')).toHaveText('Preview')
    await expect(popup.locator('#target')).toHaveValue('ar')
    await popup.selectOption('#scope', 'passage')
    await approve(popup)
    await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await popup.click('#reader', { force: true })
    const r = page.locator('[data-translator-reader]')
    await expect(r.locator('dialog')).toHaveAttribute('dir', 'ltr')
    await r.getByRole('button', { name: 'Aa Appearance' }).click()
    await expect(r.locator('aside')).toContainText('Customize reading')
    await expect(r.locator('main p[lang=ar]')).toHaveAttribute('dir', 'rtl')
    const opts = await context.newPage()
    await opts.goto(new URL('/options.html', worker.url()).href)
    await expect(opts.locator('#test')).toHaveText('Test and save connection')
    await expect(opts.locator('body')).not.toContainText('مفتاح الخدمة')
    await opts.selectOption('#uiLanguage', 'ar')
    await expect(opts.locator('html')).toHaveAttribute('dir', 'rtl')
  } finally {
    await close()
  }
})

test('direct translation sends once without summary while preview stays local', async ({}, info) => {
  const { popup, page, requests, close } = await launch(info)
  try {
    await expand(popup, 'preferences')
    await popup.selectOption('#profile', 'deep')
    await popup.selectOption('#scope', 'passage')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await expect(popup.locator('#direct')).toBeHidden()
    await popup.click('#cancel', { force: true })
    expect(requests).toHaveLength(0)
    await popup.click('#direct', { force: true })
    await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await expect(popup.locator('#review')).toBeHidden()
    expect(requests).toHaveLength(1)
    expect(requests[0]!.input).toContain('The port is blocked.')
  } finally {
    await close()
  }
})

test('opted-in site reuses encrypted page in a fresh tab without session state or requests', async ({}, info) => {
  const { popup, page, context, worker, url, requests, close } = await launch(info)
  try {
    await popup.reload()
    await expect(popup.locator('#memoryBadge')).toHaveText('الذاكرة مفعّلة')
    await expand(popup, 'preferences')
    await expect(popup.locator('#revisit')).not.toBeChecked()
    await popup.check('#revisit')
    await expect
      .poll(() =>
        worker.evaluate(
          async (url) => (await chrome.storage.local.get('revisit:' + url))['revisit:' + url],
          url,
        ),
      )
      .toBe(true)
    await popup.click('#direct', { force: true })
    await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await expect(popup.locator('#memoryBadge')).toContainText('من النموذج 1')
    await popup.selectOption('#view', 'only')
    await expect(page.locator('p').first()).toBeHidden()
    await page.close()
    await worker.evaluate(() => chrome.storage.session.clear())
    const fresh = await context.newPage()
    await fresh.goto(url)
    await expect(fresh.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await expect(fresh.locator('p').first()).toBeHidden()
    await popup.reload()
    await expect(popup.locator('#view')).toHaveValue('only')
    await popup.selectOption('#view', 'both')
    await expect(fresh.locator('p').first()).toBeVisible()
    await fresh.reload()
    await expect(fresh.locator('[data-ai-translation]')).toHaveText('ترجمة')
    await expect(fresh.locator('p').first()).toBeVisible()
    await popup.reload()
    await expect(popup.locator('#view')).toHaveValue('both')
    await expect(popup.locator('#memoryBadge')).toContainText('من الذاكرة 1')
    expect(requests).toHaveLength(1)
  } finally {
    await close()
  }
})

test('single-row mode resumes a normal page after 30 attempts without repeating completed rows', async ({}, info) => {
  const { popup, page, worker, requests, close } = await launch(info, null)
  try {
    await worker.evaluate(async () => {
      const config = (await chrome.storage.local.get('config')).config as any
      config.active.connection.model = 'gpt-4.1-mini'
      await chrome.storage.local.set({ config, fastPreference: false })
    })
    await page.evaluate(() => {
      document.body.innerHTML = Array.from(
        { length: 32 },
        (_, i) => '<p>Unique paragraph ' + i + '</p>',
      ).join('')
    })
    await popup.reload()
    await popup.selectOption('#view', 'only')
    await popup.click('#direct', { force: true })
    await expect(popup.locator('#status')).toContainText('حد الصفحة', { timeout: 15000 })
    const rows = page.locator('[data-ai-translation]')
    await expect(rows).toHaveCount(30)
    await popup.reload()
    await expect(popup.locator('#direct')).toHaveText('معاينة الباقي')
    await popup.click('#direct', { force: true })
    await expect(popup.locator('#go')).toHaveText('متابعة بموافقة إضافية')
    await expect(popup.locator('#source')).toHaveText('Unique paragraph 30')
    await expect(rows).toHaveCount(30)
    expect(requests).toHaveLength(30)
    await popup.click('#go', { force: true })
    await expect(rows).toHaveCount(32)
    expect(requests.map((r) => r.source)).toEqual(
      Array.from({ length: 32 }, (_, i) => 'Unique paragraph ' + i),
    )
  } finally {
    await close()
  }
})

test('an arbitrary model batches a long page by default and respects opting out', async ({}, info) => {
  const { popup, page, requests, close, setResponse } = await launch(info, null)
  try {
    await page.evaluate(() => {
      document.body.innerHTML = Array.from(
        { length: 32 },
        (_, i) => '<p>Unique paragraph ' + i + '</p>',
      ).join('')
    })
    setResponse((res) => {
      const { items } = JSON.parse(requests.at(-1)!.input)
      const content = JSON.stringify(
        items.map(({ id }: { id: number }) => ({ id, text: 'ترجمة ' + id })),
      )
      res.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    await popup.reload()
    await expect(popup.locator('#fast')).toBeChecked()
    await popup.click('#direct', { force: true })
    await expect(page.locator('[data-ai-translation]')).toHaveCount(32)
    expect(requests.map((r) => JSON.parse(r.input).items.length)).toEqual([12, 12, 8])
    await expand(popup, 'preferences')
    await popup.uncheck('#fast')
    await popup.click('#undo', { force: true })
    await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    await popup.reload()
    await expect(popup.locator('#fast')).not.toBeChecked()
  } finally {
    await close()
  }
})

test('reasoning changes separate cached translations without changing the model', async ({}, info) => {
  const { popup, worker, page, requests, close } = await launch(info)
  try {
    for (const [index, effort] of ['none', 'high', 'none'].entries()) {
      await worker.evaluate(async (value) => {
        const config = (await chrome.storage.local.get('config')).config as any
        config.active.connection.reasoningEffort = value
        config.revision++
        await chrome.storage.local.set({ config })
      }, effort)
      await popup.reload()
      await popup.selectOption('#scope', 'passage')
      await popup.click('#direct', { force: true })
      await expect(page.locator('[data-ai-translation]')).toHaveText('ترجمة')
      await expect(popup.locator('#direct')).toBeEnabled()
      expect(requests).toHaveLength(Math.min(index + 1, 2))
      await popup.click('#undo', { force: true })
      await expect(page.locator('[data-ai-translation]')).toHaveCount(0)
    }
  } finally {
    await close()
  }
})

test('translations stay upright under nested flips, rotations and conflicting site styles', async ({}, info) => {
  const { page, popup, close, setResponse, requests } = await launch(info, null)
  try {
    const original = await page.evaluate(() => {
      document.body.innerHTML = `
        <style>
          .result, .result h3 { transform: scaleY(-1) }
          .turn, .turn p { rotate: 180deg }
          td, td strong { scale: 1 -1 }
          td strong { display: block }
          .pair, .pair section { scale: 1 -1 }
          .conflict > div { transform: rotate(180deg) !important; scale: -1 1 !important;
            rotate: 90deg !important; position:absolute !important; writing-mode: vertical-rl !important }
          .mirror, .mirror p { transform: rotateY(180deg) }
        </style>
        <article class="result"><a style="display:block" href="#article"><h3>Cooking eggs</h3></a></article>
        <article class="turn"><p>How to boil an egg</p></article>
        <article class="pair"><section><p>Serve with bread</p></section></article>
        <article class="conflict"><p>Enjoy your meal</p></article>
        <article class="mirror"><p>Another example</p></article>
        <article><p>Normal paragraph</p></article>
        <article><table><tr><td><strong>Egg sizes</strong></td></tr></table></article>`
      return document.body.innerHTML
    })
    setResponse(res => {
      const input = requests.at(-1)!.input
      const content = input.startsWith('{')
        ? JSON.stringify(JSON.parse(input).items.map(({ id }: { id: number }) => ({ id, text: 'ترجمة' })))
        : 'ترجمة'
      res.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    await approve(popup)
    const outputs = page.locator('[data-ai-translation]')
    await expect(outputs).toHaveCount(7)
    // Measure the actual screen axes, including transforms on all ancestors.
    const axes = () => outputs.evaluateAll(nodes => nodes.map(node => {
      const box = document.createElement('span')
      box.style.cssText = 'display:inline-block;position:relative;width:20px;height:20px'
      box.innerHTML = '<i style="position:absolute;left:0;top:0"></i><i style="position:absolute;left:10px;top:10px"></i>'
      node.append(box)
      const start = box.firstElementChild!.getBoundingClientRect()
      const end = box.lastElementChild!.getBoundingClientRect()
      box.remove()
      return [Math.round(end.x - start.x), Math.round(end.y - start.y)]
    }))
    expect(await axes()).toEqual(Array(7).fill([10, 10]))
    for (const output of await outputs.all()) {
      await expect(output).toHaveCSS('writing-mode', 'horizontal-tb')
      await expect(output).toHaveCSS('position', 'static')
      expect(await output.evaluate(el => el.getBoundingClientRect().top >=
        el.closest('article')!.querySelector('p,h3,strong')!.getBoundingClientRect().bottom - 1)).toBe(true)
    }
    await popup.selectOption('#view', 'only')
    await expect(page.locator('h3')).toBeHidden()
    await expect(page.locator('td strong')).toBeHidden()
    expect(await axes()).toEqual(Array(7).fill([10, 10]))
    await popup.selectOption('#view', 'both')
    await expect(page.locator('td strong')).toBeVisible()
    await popup.click('#undo', { force: true })
    await expect(outputs).toHaveCount(0)
    expect(await page.evaluate(() => document.body.innerHTML)).toBe(original)
  } finally {
    await close()
  }
})

test('503 counts down across popup reopen and retries only the unfinished paragraph', async ({}, info) => {
  const { popup, page, requests, setResponse, close } = await launch(info)
  try {
    await page.evaluate(() => document.body.innerHTML = '<p>The first</p><p>The second</p>')
    setResponse(res => {
      if (requests.length === 2) res.writeHead(503, { 'Retry-After': '2' }).end('private')
      else res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] }))
    })
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('إعادة المحاولة خلال')
    await popup.reload()
    await expect(popup.locator('#status')).toContainText('HTTP 503')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(2)
    expect(requests.map(r => r.source)).toEqual(['The first', 'The second', 'The second'])
    await expect(popup.locator('#status')).not.toContainText('503')
  } finally {
    await close()
  }
})

test('504 needs manual confirmation and keeps completed paragraphs without relying on memory', async ({}, info) => {
  const { popup, page, requests, worker, setResponse, close } = await launch(info)
  try {
    await worker.evaluate(() => chrome.storage.local.set({ memory: { enabled: false, days: 30 } }))
    await page.evaluate(() => document.body.innerHTML = '<p>The first</p><p>The second</p>')
    setResponse(res => {
      if (requests.length === 2) res.writeHead(504).end('private')
      else res.end(JSON.stringify({ choices: [{ message: { content: 'ترجمة' } }] }))
    })
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('HTTP 504')
    await expect(popup.locator('#status')).toContainText('احتُسب')
    await expect(popup.locator('#direct')).toHaveText('معاينة الباقي')
    await popup.click('#direct')
    await expect(popup.locator('#source')).toHaveText('The second')
    expect(requests).toHaveLength(2)
    await popup.click('#go')
    await expect(page.locator('[data-ai-translation]')).toHaveCount(2)
    expect(requests.map(r => r.source)).toEqual(['The first', 'The second', 'The second'])
  } finally {
    await close()
  }
})

test('stop during 503 backoff cancels the pending resend', async ({}, info) => {
  const { popup, page, requests, setResponse, close } = await launch(info)
  try {
    setResponse(res => res.writeHead(503, { 'Retry-After': '1' }).end())
    await approve(popup)
    await expect(popup.locator('#status')).toContainText('إعادة المحاولة خلال')
    await popup.click('#stop', { force: true })
    await page.waitForTimeout(1300)
    expect(requests).toHaveLength(1)
    await expect(popup.locator('#status')).toContainText('توقفت الترجمة')
  } finally {
    await close()
  }
})
