import { createServer } from 'node:http'

export const article = `<!doctype html><html lang="en"><meta charset="utf-8">
<h1>Firewall rules <span hidden>PRIVATE-HEADING</span></h1>
<p>The <a href="#port">port</a> is blocked.<code>PRIVATE-CODE</code>
<span style="display:none">PRIVATE</span><span style="visibility:hidden">PRIVATE</span>
<span style="opacity:0">PRIVATE</span><input value="PRIVATE">
<textarea>PRIVATE</textarea><span contenteditable>PRIVATE</span></p>
<p>Check the TCP settings.<span hidden>PRIVATE-CLUE</span></p>
<div id="port"></div></html>`

export function mock(onRequest = (req, body) => ({})) {
  return createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' })
      res.end(article)
      return
    }
    let body = ''
    for await (const chunk of req) body += chunk
    const { status = 200, headers = {}, content = 'المنفذ محجوب.' } = await onRequest(req, body)
    res.writeHead(status, { 'content-type': 'application/json', ...headers })
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }))
  })
}
if (import.meta.main) {
  mock().listen(8080, '127.0.0.1', () => console.log('Sample page http://127.0.0.1:8080'))
}
