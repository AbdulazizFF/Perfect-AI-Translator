import { chromium, expect, test, type Page } from '@playwright/test'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:https'
import type { IncomingHttpHeaders } from 'node:http'
import { resolve } from 'node:path'
import { tls } from './tls'

const go = readFileSync('examples/opencode-go.json')
const cases = [
  'standard',
  'custom path',
  'query',
  'model namespace',
  'economy',
  'deep',
  'host profile',
  'glossary',
  'public and secret headers',
  'Go session',
]
async function apply(options: Page, buffer: Buffer) {
  await options.click('#transfer summary')
  await options.setInputFiles('#importFile', {
    name: 'transfer.json',
    mimeType: 'application/json',
    buffer,
  })
  await options.click('#previewImport')
  await options.click('#applyTransfer')
  await expect(options.locator('#status')).toContainText('طُبّق')
  await expect(options.locator('#saved')).toBeDisabled()
}

test('Go example imports without permission or approval in the original build', async () => {
  const path = resolve('.output/chrome-mv3')
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    locale: 'ar',
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
  })
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    const options = await context.newPage()
    await options.goto(new URL('/options.html', worker.url()).href)
    await expect(options.locator('#test')).toBeEnabled()
    await apply(options, go)
    await options.click('#transfer summary')
    await apply(options, readFileSync('examples/opencode-go-deepseek-v4.1-flash.json'))
    await expect(options.locator('#model')).toHaveValue('deepseek-v4.1-flash')
    await expect(options.locator('#url')).toHaveValue(
      'https://opencode.ai/inference/go/openai/v1/chat/completions',
    )
    await expect(options.locator('#headers .source')).toHaveValue('sessionId')
    expect(await worker.evaluate(() => chrome.permissions.getAll())).toMatchObject({ origins: [] })
  } finally {
    await context.close()
  }
})

for (const adapter of ['openai-chat', 'claude-messages']) {
  for (const name of cases) {
    test(adapter + ' transfer / ' + name, async ({}, info) => {
      const claude = adapter === 'claude-messages'
      const route = claude ? '/v1/messages' : '/v1/chat/completions'
      const session = name === 'Go session'
      const extra = name === 'public and secret headers'
      const path = session
        ? '/inference/go/' + (claude ? 'anthropic' : 'openai') + route
        : name === 'custom path'
          ? '/gateway/custom'
          : name === 'query'
            ? route + '?region=2'
            : route
      const model = name === 'model namespace' ? 'org/demo:small' : 'example-model'
      const credentials = tls(info.outputPath('tls'))
      const requests: { path: string; headers: IncomingHttpHeaders; body: string }[] = []
      const server = createServer(credentials, async (req, res) => {
        if (req.method !== 'POST') {
          res.setHeader('Content-Type', 'text/html')
          return res.end('<html lang="en"><p>The port is blocked.</p></html>')
        }
        let body = ''
        for await (const chunk of req) body += chunk
        requests.push({ path: req.url!, headers: req.headers, body })
        res.end(
          JSON.stringify(
            claude
              ? { content: [{ type: 'text', text: 'ترجمة' }], stop_reason: 'end_turn' }
              : { choices: [{ message: { content: 'ترجمة' } }] },
          ),
        )
      }).listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const url = 'https://127.0.0.1:' + (server.address() as { port: number }).port
        const endpoint = url + path
        const headers = extra
          ? [
              { name: 'X-Region', source: 'public', value: 'east' },
              { name: 'X-Private', source: 'secret', prefix: 'Token ' },
            ]
          : session
            ? JSON.parse(go.toString()).connection.headers
            : undefined
        const hosts =
          name === 'host profile'
            ? { 'docs.example.org': { preferences: { profile: 'deep' } } }
            : name === 'glossary'
              ? {
                  'docs.example.org': {
                    terms: [{ source: 'en', target: 'ar', phrase: 'port', translation: 'منفذ' }],
                  },
                }
              : {}
        const config = {
          version: 1,
          hosts,
          user: { profile: ['economy', 'deep'].includes(name) ? name : 'balanced' },
          connection: { endpoint, model, ...(claude && { adapter }), ...(headers && { headers }) },
        }
        let file = Buffer.from(JSON.stringify(config))
        // Disposable grant for the local fixture only. The original build is tested above.
        const dir = info.outputPath('extension')
        cpSync('.output/chrome-mv3', dir, { recursive: true })
        const manifest = JSON.parse(readFileSync(dir + '/manifest.json', 'utf8'))
        manifest.host_permissions = ['https://127.0.0.1/*']
        writeFileSync(dir + '/manifest.json', JSON.stringify(manifest))
        const errors: string[] = []
        for (const device of ['source', 'destination']) {
          const second = device === 'destination'
          const context = await chromium.launchPersistentContext('', {
            channel: 'chromium',
            locale: 'ar',
            executablePath: process.env.CHROMIUM_PATH,
            args: [
              '--disable-extensions-except=' + dir,
              '--load-extension=' + dir,
              '--ignore-certificate-errors-spki-list=' + credentials.spki,
            ],
          })
          try {
            context.on('weberror', (e) => errors.push(e.error().message))
            context.on('console', (e) => {
              if (e.type() === 'error' || e.text().includes('dummy-')) errors.push(e.type())
            })
            const worker =
              context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
            const options = await context.newPage()
            await options.goto(new URL('/options.html', worker.url()).href)
            await expect(options.locator('#test')).toBeEnabled()
            if (second) {
              await options.getByText('قواعد المواقع', { exact: true }).click()
              await options.fill('#siteName', 'blocked.example.org')
              await options.click('#blockSite')
              await expect(options.locator('#blockSite')).toHaveText('رفع حظر الموقع')
            }
            await apply(options, file)
            await expect(options.locator('#url')).toHaveValue(endpoint)
            await expect(options.locator('#adapter')).toHaveValue(adapter)
            await expect(options.locator('#model')).toHaveValue(model)
            if (second) await expect(options.locator('#blockSite')).toHaveText('رفع حظر الموقع')
            expect(requests).toHaveLength(second ? 1 : 0)
            await options.selectOption('#auth', 'new')
            await options.fill('#token', 'dummy-key-' + device)
            if (extra) {
              await expect(options.locator('#headers .secret:visible')).toHaveCount(1)
              await expect(options.locator('#headers .literal:visible')).toHaveCount(1)
              await options.fill('#headers .secret:visible', 'dummy-header-' + device)
            }
            await options.click('#test')
            await expect(options.locator('#status')).toContainText('نجح')
            await options.click('#previewExport')
            const download = options.waitForEvent('download')
            await options.click('#download')
            file = readFileSync(await (await download).path())
            expect(JSON.parse(file.toString())).toEqual(
              second
                ? { ...config, hosts: { ...hosts, 'blocked.example.org': { blocked: true } } }
                : config,
            )
            if (second) {
              const popup = await context.newPage()
              await popup.goto(new URL('/popup.html', worker.url()).href)
              const article = await context.newPage()
              await article.goto(url)
              await popup.selectOption('#scope', 'passage')
              await popup.click('#go', { force: true })
              await expect(popup.locator('#review')).toBeVisible()
              expect(requests).toHaveLength(2)
              await popup.click('#go', { force: true })
              await expect(article.locator('[data-ai-translation]')).toHaveText('ترجمة')
              await popup.click('#undo', { force: true })
              await expect(article.locator('[data-ai-translation]')).toHaveCount(0)
              await expect(article.locator('p')).toHaveText('The port is blocked.')
            }
          } finally {
            await context.close()
          }
        }
        expect(errors).toEqual([])
        expect(requests).toHaveLength(3)
        for (const [i, request] of requests.entries()) {
          const device = i ? 'destination' : 'source'
          expect(request.path).toBe(path)
          expect(JSON.parse(request.body).model).toBe(model)
          expect(request.body).toContain(
            i === 2 ? 'The port is blocked.' : 'Translate hello into Arabic.',
          )
          expect(request.headers.authorization).toBe(
            claude ? undefined : 'Bearer dummy-key-' + device,
          )
          expect(request.headers['x-api-key']).toBe(claude ? 'dummy-key-' + device : undefined)
          if (extra) {
            expect(request.headers['x-private']).toBe('Token dummy-header-' + device)
            expect(request.headers['x-region']).toBe('east')
          }
          if (session) expect(request.headers['x-opencode-session']).toBeTruthy()
        }
        if (session)
          expect(requests[0]!.headers['x-opencode-session']).not.toBe(
            requests[2]!.headers['x-opencode-session'],
          )
      } finally {
        server.close()
      }
    })
  }
}
