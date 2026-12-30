import { test, expect, chromium } from '@playwright/test'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { mock } from '../../scripts/mock.mjs'

export async function launch(path = resolve('.output/chrome-mv3')) {
  return chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'ar',
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
  })
}

test('unmodified package starts the clock once across options and popup opens', async () => {
  const context = await launch()
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const base = worker.url().split('/background.js')[0]
    const popup = await context.newPage()
    await popup.goto(base + '/popup.html')
    await expect(popup.locator('#status')).toContainText('أضف')
    const start = await worker.evaluate(() => chrome.storage.session.get(null))
    expect(start).toEqual({ startedAt: expect.any(Number) })
    await popup.click('#settings')
    await popup.close()
    const next = await context.newPage()
    await next.goto(base + '/popup.html')
    await expect(next.locator('#status')).toContainText('أضف')
    expect(await worker.evaluate(() => chrome.storage.session.get(null))).toEqual(start)
    const options = await context.newPage()
    await options.goto(base + '/options.html')
    await expect(options.locator('#test')).toBeEnabled()
    await expect(options.locator('#provider')).toHaveValue('openai')
    await expect(options.locator('#model')).toHaveValue('gpt-6-luna')
    await expect(options.locator('#reasoningEffort')).toHaveValue('none')
    await options.selectOption('#provider', 'custom')
    await options.fill('#url', 'http://127.1:8080/foo')
    await options.fill('#model', 'test')
    await options.click('#test', { force: true })
    await expect(options.locator('#status')).toContainText('HTTPS')
  } finally {
    await context.close()
  }
})

test('approved endpoint gets only one reviewed passage, with no private fields', async ({}, info) => {
  const requests: { path: string; body: string }[] = []
  let content = 'المنفذ محجوب.'
  let redirect = false
  const server = mock((req: any, body: string) => {
    requests.push({ path: req.url, body })
    return redirect ? { status: 307, headers: { Location: '/unexpected' } } : { content }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  // Chromium's native permission prompt is outside the page automation API.
  // Grant only the fixture host in a disposable copy.
  const path = info.outputPath('extension')
  cpSync('.output/chrome-mv3', path, { recursive: true })
  const manifest = JSON.parse(readFileSync(path + '/manifest.json', 'utf8'))
  manifest.host_permissions = ['http://127.0.0.1/*']
  writeFileSync(path + '/manifest.json', JSON.stringify(manifest))
  const context = await launch(path)
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const extension = worker.url().split('/background.js')[0]
    const page = await context.newPage()
    await page.goto(base)
    const options = await context.newPage()
    await options.goto(extension + '/options.html')
    await expect(options.locator('#test')).toBeEnabled()
    await options.selectOption('#provider', 'custom')
    await options.fill('#url', base + '/my/custom?version=1')
    await options.fill('#model', 'custom/model')
    await options.click('#test', { force: true })
    await expect(options.locator('#status')).toContainText('نجح')
    expect(requests).toEqual([
      {
        path: '/my/custom?version=1',
        body: JSON.stringify({
          model: 'custom/model',
          messages: [{ role: 'user', content: 'Translate hello into Arabic.' }],
        }),
      },
    ])
    const popup = await context.newPage()
    await popup.goto(extension + '/popup.html')
    await page.bringToFront()
    await popup.selectOption('#scope', 'passage')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await expect(popup.locator('#review')).toContainText('التكلفة غير معروفة')
    await expect(popup.locator('#review')).not.toContainText('PRIVATE')
    await expect(popup.locator('#source')).toHaveText('The port is blocked.')
    await expect(popup.locator('#context')).toContainText('Firewall rules')
    await expect(popup.locator('#reviewTitle')).toBeFocused()
    await popup.locator('#reviewTitle').press('Escape')
    await expect(popup.locator('#go')).toBeFocused()
    await popup.click('#go', { force: true })
    expect(requests).toHaveLength(1)
    await page.evaluate(() =>
      window.postMessage({ kind: 'connect', connection: { endpoint: 'https://attacker.invalid' } }),
    )
    await expect(popup.locator('#review')).toBeVisible()
    const other = await context.newPage()
    await other.goto(base + '/second')
    await popup.click('#go', { force: true })
    await expect(popup.locator('#status')).toContainText('تغيّر')
    expect(requests).toHaveLength(1)
    await page.bringToFront()
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await popup.dblclick('#go', { force: true })
    const result = page.locator('p + [data-ai-translation]')
    await expect(result).toHaveText(content)
    expect(await result.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl')
    expect(requests).toHaveLength(2)
    expect(requests[1]?.body).not.toContain('PRIVATE')
    expect(requests[1]?.body).toContain('Check the TCP settings.')
    await popup.click('#undo', { force: true })
    await expect(result).toHaveCount(0)
    await page.click('a')
    await expect(page).toHaveURL(base + '/#port')
    content = '<img src=x onerror=alert(1)> change settings'
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await popup.click('#go', { force: true })
    await expect(result).toHaveText(content)
    await expect(page.locator('img')).toHaveCount(0)
    await popup.click('#go', { force: true })
    await expect(popup.locator('#review')).toBeVisible()
    await page
      .locator('p')
      .first()
      .evaluate((el) => (el.textContent = 'Changed text'))
    await popup.click('#go', { force: true })
    await expect(popup.locator('#status')).toContainText('تغيّر')
    expect(requests).toHaveLength(3)
    redirect = true
    await options.click('#test', { force: true })
    await expect(options.locator('#status')).toContainText('تعذر')
    expect(requests).toHaveLength(4)
    expect(requests.every((r) => r.path === '/my/custom?version=1')).toBe(true)
  } finally {
    await context.close()
    server.close()
  }
})

test('missing page and provider grants both prevent transmission', async () => {
  let sent = 0
  const server = mock(() => {
    sent++
    return {}
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  const context = await launch()
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const extension = worker.url().split('/background.js')[0]
    await worker.evaluate(
      (endpoint) =>
        chrome.storage.local.set({
          config: {
            active: { version: 1, user: {}, hosts: {}, connection: { endpoint, model: 'small' } },
            revision: 1,
          },
        }),
      base + '/custom',
    )
    const popup = await context.newPage()
    await popup.goto(extension + '/popup.html')
    const page = await context.newPage()
    await page.goto(base)
    await page.evaluate(() => window.postMessage({ kind: 'confirm', endpoint: 'http://localhost' }))
    await popup.click('#go', { force: true })
    await expect(popup.locator('#status')).toContainText('اسمح بقراءة الصفحة')
    const options = await context.newPage()
    await options.goto(extension + '/options.html')
    await expect(options.locator('#test')).toBeEnabled()
    await options.evaluate(() =>
      Object.defineProperty(chrome.permissions, 'request', { value: async () => false }),
    )
    await options.click('#test')
    await expect(options.locator('#status')).toContainText('لم يُمنح إذن')
    await expect(options.locator('#status')).toContainText('اختبر الاتصال')
    expect(sent).toBe(0)
  } finally {
    await context.close()
    server.close()
  }
})

test('provider presets are local drafts, with no secret reuse or implicit grants', async () => {
  const context = await launch()
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const config = {
      active: {
        version: 1,
        user: {},
        hosts: {},
        connection: {
          endpoint: 'https://api.openai.com/v1/chat/completions',
          model: 'my-model',
          binding: 'saved-binding',
          headers: [{ name: 'x-private', source: 'secret' }],
        },
      },
      revision: 1,
    }
    await worker.evaluate((config) => chrome.storage.local.set({ config }), config)
    const options = await context.newPage()
    await options.setViewportSize({ width: 320, height: 600 })
    await options.emulateMedia({ colorScheme: 'dark' })
    await options.goto(new URL('/options.html', worker.url()).href)
    const provider = options.locator('#provider')
    await expect(provider).toHaveValue('openai')
    await expect(options.locator('#model')).toHaveValue('my-model')
    await expect(options.locator('#auth')).toHaveValue('saved')
    await expect(options.locator('#reasoningEffort')).toHaveValue('')
    await options.fill('#model', 'gpt-6-luna')
    await expect(options.locator('#reasoningEffort')).toHaveValue('none')
    await expect(options.locator('#auth')).toHaveValue('saved')
    await options.selectOption('#reasoningEffort', '')
    await expect(options.locator('#reasoningEffort')).toHaveValue('')
    await options.click('#custom summary')
    await options.fill('.secret', 'draft-secret')
    await options.selectOption('#auth', 'new')
    await options.check('#protect')
    for (const id of ['password', 'confirmation', 'token'])
      await options.fill('#' + id, 'draft-value')
    for (const [id, endpoint, model] of [
      [
        'opencode-go',
        'https://opencode.ai/inference/go/openai/v1/chat/completions',
        'deepseek-v4.1-flash',
      ],
      ['anthropic', 'https://api.anthropic.com/v1/messages', 'claude-haiku-4-5-20251001'],
      [
        'gemini',
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        'gemini-helium',
      ],
      ['deepseek', 'https://api.deepseek.com/chat/completions', 'deepseek-flash'],
      ['openrouter', 'https://openrouter.ai/api/v1/chat/completions', 'openai/gpt-4.1-mini'],
      ['groq', 'https://api.groq.com/openai/v1/chat/completions', 'openai/gpt-oss-120b'],
      ['zai', 'https://api.z.ai/api/paas/v4/chat/completions', ''],
      ['mistral', 'https://api.mistral.ai/v1/chat/completions', ''],
      ['grok', 'https://api.grok.com/v1/responses', ''],
      ['kimi', 'https://api.moonshot.ai/v1/chat/completions', ''],
      ['qwen', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', ''],
      ['together', 'https://api.together.ai/v1/chat/completions', ''],
      ['perplexity', 'https://api.perplexity.ai/chat/completions', 'sonar'],
      ['lmstudio', 'http://127.0.0.1:1234/v1/chat/completions', ''],
      ['ollama', 'http://127.0.0.1:11434/v1/chat/completions', 'llama3.2'],
      ['openai', 'https://api.openai.com/v1/chat/completions', 'gpt-6-luna'],
      ['custom', '', ''],
    ] as const) {
      await provider.selectOption(id)
      await expect(options.locator('#url')).toHaveValue(endpoint)
      await expect(options.locator('#endpoint')).toHaveText(endpoint)
      await expect(options.locator('#model')).toHaveValue(model)
      await expect(options.locator('#saved')).toBeDisabled()
      await expect(options.locator('#auth')).toHaveValue(
        ['lmstudio', 'ollama', 'custom'].includes(id) ? 'none' : 'new',
      )
      await expect(options.locator('#adapter')).toHaveValue(
        id === 'grok' ? 'openai-responses' : id === 'anthropic' ? 'claude-messages' : 'openai-chat',
      )
      await expect(options.locator('#reasoningEffort')).toHaveValue(id === 'openai' ? 'none' : '')
      if (id === 'anthropic') await expect(options.locator('#effortRow')).toBeHidden()
      if (id === 'zai') {
        await options.click('#test')
        await expect(options.locator('#status')).toContainText('معرّف النموذج')
        await options.fill('#model', 'my-glm')
        await expect(options.locator('#model')).toHaveValue('my-glm')
      }
      if (id === 'opencode-go') {
        await expect(options.locator('.source')).toHaveValue('sessionId')
        await expect(options.locator('.name')).toHaveValue('x-opencode-session')
        for (const key of ['password', 'confirmation', 'token'])
          await expect(options.locator('#' + key)).toHaveValue('')
      } else await expect(options.locator('#headers section')).toHaveCount(0)
      expect(await options.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    }
    await options.click('#revert')
    await expect(options.locator('#model')).toHaveValue('my-model')
    await expect(options.locator('#auth')).toHaveValue('saved')
    await expect(options.locator('.secret')).toHaveValue('')
    expect(await worker.evaluate(() => chrome.permissions.getAll())).toMatchObject({ origins: [] })
    expect(await worker.evaluate(() => chrome.storage.local.get('config'))).toEqual({ config })
    const popup = await context.newPage()
    await popup.setViewportSize({ width: 320, height: 600 })
    await popup.emulateMedia({ colorScheme: 'dark' })
    await popup.goto(new URL('/popup.html', worker.url()).href)
    await expect(popup.locator('#reader')).toBeVisible()
    await expect(popup.locator('#url')).toHaveText(config.active.connection.endpoint)
    expect(await popup.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  } finally {
    await context.close()
  }
})

test('popup checks only on demand, links to trusted GitHub assets and delegates store updates', async () => {
  const context = await launch()
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
    const popup = await context.newPage()
    await popup.setViewportSize({ width: 388, height: 600 })
    let checks = 0
    const repo = 'AbdulazizFF/Perfect-AI-Translator'
    await popup.route('https://api.github.com/repos/' + repo + '/releases/latest', route => {
      checks++
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          tag_name: 'v0.99.10',
          assets: [{ name: 'Perfect-AI-Translator-0.99.10-chrome.zip', browser_download_url: 'https://invalid.example' }],
        },
      })
    })
    await popup.goto(worker.url().replace('background.js', 'popup.html'))
    await expect(popup.locator('#welcome')).toBeVisible()
    expect(checks).toBe(0)
    const icon = popup.locator('#updates')
    await icon.click()
    await expect(popup.locator('#updateLink')).toHaveAttribute('href',
      'https://github.com/' + repo + '/releases/download/v0.99.10/Perfect-AI-Translator-0.99.10-chrome.zip')
    await expect(icon).toHaveClass(/available/)
    await popup.reload()
    await expect(icon).toHaveClass(/available/)
    await popup.evaluate(() => {
      Object.defineProperty(chrome.management, 'getSelf', { value: async () => ({ installType: 'normal' }) })
      Object.defineProperty(chrome.runtime, 'requestUpdateCheck', {
        value: async () => ({ status: 'no_update' }),
      })
    })
    await icon.click()
    await expect(popup.locator('#updateStatus')).toContainText('المتجر')
    await expect(popup.locator('#updateLink')).toBeHidden()
    await expect(icon).not.toHaveClass(/available/)
    expect(checks).toBe(1)
  } finally {
    await context.close()
  }
})
