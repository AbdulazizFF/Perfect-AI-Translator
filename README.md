<p align="center" dir="ltr"><strong>English</strong> · <a href="README.ar.md">العربية</a></p>

<h1 align="center">
  <img src="public/icon/128.png" width="72" height="72" alt=""><br>
  Perfect AI Translator
</h1>

<p align="center" dir="ltr">Translate web pages or selected text with your own AI provider. Read the translation on its own or compare it with the original.</p>

<p align="center">
  <a href="https://github.com/AbdulazizFF/Perfect-AI-Translator/releases/download/v0.5.6/Perfect-AI-Translator-0.5.6-chrome.zip"><strong>Download for Chromium · v0.5.6</strong></a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="LICENSE">MPL-2.0</a> ·
  <a href="https://github.com/AbdulazizFF/Perfect-AI-Translator/issues/new">Report an issue</a>
</p>

![A Spanish article with English translations beneath each paragraph](assets/screenshots/bilingual-en.png)

*The screenshots show a sample article with prepared translations from a local test server.*

## What's new in 0.5.6?

- Click the circular arrow beside **Settings** to check for updates. A dot on the icon indicates that the last check found a newer version.
- Unpacked installations offer a GitHub download. Store installations ask the browser to check for updates. No new permissions are required.
- The [contribution guide](CONTRIBUTING.md) explains how to build and test the extension without an API key.

## Download

Under [release assets](https://github.com/AbdulazizFF/Perfect-AI-Translator/releases/tag/v0.5.6), choose `Perfect-AI-Translator-0.5.6-chrome.zip`. The **Code → Download ZIP** and **Source code** archives require a build. Loading either directly can cause a missing manifest error.

## First install

1. Extract the release ZIP to a permanent folder. Open `chrome://extensions` or `brave://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the folder containing `manifest.json` and `background.js` directly.
3. Open a public article, click the extension, choose **Set up connection**, enter your provider details and select **Test and save connection**. Wait for confirmation. Your provider may charge for tests and translations.
4. Return to the article. Choose **Preview** to review the text or **Translate now** to send it immediately.

## Update and keep your settings

**Chrome Web Store:** Your browser installs available updates automatically. GitHub and store versions may differ while a release is under review.

**GitHub:** If you have version 0.5.5 or earlier, use the download link above. Starting with 0.5.6, you can also check from the popup. Follow these steps after downloading the ZIP.

1. Keep the same browser profile and installation folder. **Do not remove the extension.** Removal clears local data. Exported JSON excludes keys.
2. Close the popup and settings. Extract the new ZIP separately, then copy the contents into the original installation folder. Replace the old files, keeping `manifest.json` at the same path.
3. On the extensions page, click **Reload ↻** on the existing extension card. Verify version `0.5.6`, refresh open web pages and check the saved model. A saved key stays hidden.
4. If setup opens again, check the original profile and installation path before entering credentials.

Check the installation path in **Details**. If you selected a different provider by mistake, return to the saved connection before saving. For an unknown field error, reload the extension and reopen settings. See Chrome’s [installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) and [storage reference](https://developer.chrome.com/docs/extensions/reference/api/storage).

[Report an issue](https://github.com/AbdulazizFF/Perfect-AI-Translator/issues/new) with your browser, model and steps to reproduce. Omit keys and private page content.

## Remember your view

Choose the original and translation together or the translation alone in **View**. The extension remembers your choice on this device across browser restarts and cached restores. Switching views makes no new translation request. Reader mode remembers its own preference.

## One-click translation

Choose a scope and language, then **Translate now** to send text and context within your request budget. Page scope can include more text as you scroll. This action applies to the current translation. Use **Preview** to review a sample or request a summary. Raising the attempt budget requires separate approval.

## Interface language

The popup, settings and reader default to Arabic for Arabic browsers and English otherwise. Choose **Interface language** to override this without changing the translation language. Save edits first because the popup reloads.

See the [media feasibility study](docs/media-feasibility.md) for local experiments with image and YouTube translation.

## Try it locally without a key

From the project root, run `npm run mock` with Node.js 24.24. Open the [sample article](http://127.0.0.1:8080) and select a custom connection.

| Field | Value |
| --- | --- |
| Request format | OpenAI Chat Completions |
| Full endpoint | `http://127.0.0.1:8080/v1/chat/completions` |
| Model ID | `local-small` |
| Authentication | No key |

Choose **Test and save connection** and grant local host access. Return to the article, set the target to `ar`, choose the first paragraph, preview the text and confirm. You should see “المنفذ محجوب.” Choose **Restore original** to undo the change. Stop the server with Ctrl+C. The mock returns the same phrase for every input.

## Choose a provider

![English settings for choosing a provider and model](assets/screenshots/settings-en.png)

Presets include OpenCode Go with DeepSeek, OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Z.ai, Mistral, Grok, Kimi, Qwen, Together AI, Perplexity, LM Studio and Ollama. Each preset fills the endpoint and request format. Enter an available model ID if the field is empty. You can edit the endpoint and format. The OpenCode Go preset adds the session header automatically. Keys stay with their original connection.

Use a custom connection for another provider, or edit the [preset list](entrypoints/options/providers.ts) without secrets and rebuild.

## Reader mode

![English reader with the translated article and reading controls](assets/screenshots/reader-en.png)

Open **Reader mode** to see available translations without another request. Show the original, adjust typography and track reading progress. Press Escape or **Close** to return.

To translate only the article, open the reader first, reopen the popup, choose page scope and preview before confirming. Extraction follows the page structure and can include other text when the article has no clear boundary. Reopen the reader to include newly added sections.

Images use their original URLs and may reload. Where supported, the original video player moves into the reader and returns on close. Embedded frames stay on the page with a shortcut back. Only approved text and context go to the provider. Image and audio translation are outside this release.

## Appearance and paragraph direction

In **Appearance**, hover or use the keyboard to preview a theme, then select it to save. Escape closes the panel first. System mode can use different day and night themes. Each theme remembers Arabic and Latin fonts, spacing, width, alignment, media size and image dimming.

Show the translation alone, the original before or after it, two columns on wide screens, or the original on hover and focus. Smart RTL in the popup adjusts individual translated paragraphs in the tab and reader immediately. It weighs letters while ignoring links and numbers. The setting persists and leaves the site's interface intact. The classifier draws on [Perfect RTL](https://github.com/AbdulazizFF/perfect-rtl).

### Default font by language

Select a translation language and open the language and font controls, or enter a language code in settings. The font preview applies to the base language, so `ar` and `ar-SA` share a choice. It applies to page translations, the reader and the matching interface language. Choose automatic to restore the theme font.

Tajawal, Cairo, Almarai and Noto Naskh Arabic work offline. The package includes Arabic and Latin WOFF2 files at weights 400 and 700 from Fontsource 6.0.0 with their [licenses](public/licenses). Only the selected family loads.

You can use generic fonts, enter an installed family manually or ask the browser to list installed fonts. The browser may request permission. The list stays in memory and is never sent to a provider. Missing fonts or characters use a fallback.

### Import themes

Import [Midnight Reader](examples/midnight-reader.json) in reader theme settings or follow the [theme schema](src/themes/theme.schema.json). Use `extends` to inherit a [built-in theme](src/themes/presets). Export saves resolved colors, layout and fonts as standalone JSON. You can also apply the colors to the popup and settings.

VS Code JSON and JSONC color themes up to 1 MB are supported. Missing colors fall back to a light or dark palette. Transparency, external includes, token rules and VSIX packages are ignored. Reopen the reader after importing. You can save up to 30 imported themes locally.

### Technical articles and Markdown

The reader preserves headings, lists, quotes and simple tables. Code blocks run left to right with a copy button. Local highlighting supports labeled JavaScript, TypeScript, Python, Bash, JSON, CSS, HTML/XML and SQL. Other languages use monospace. The reader excludes `pre` and `code` from model requests and displays missing inline code beside the translation. Links and emphasis depend on matching text.

Raw Markdown pages and preformatted blocks labeled `md` or `markdown` render without running embedded HTML. **Copy Markdown** copies simplified text and code when the clipboard is available. Video players are excluded. See [third-party notices](public/licenses).

## Connect a translation service

New installations suggest OpenAI with `gpt-6-luna` and reasoning effort `none`. Updates keep existing connections. To change models at the same endpoint, edit the model ID, keep the saved key, then test and save.

Automatic reasoning removes `connection.reasoningEffort`. Explicit levels use `reasoning_effort` for Chat Completions and `reasoning.effort` for Responses. Claude Messages omits this field. Check your model's supported levels before reusing [Luna settings](https://developers.openai.com/api/docs/models/gpt-6-luna).

Copy the complete endpoint, including any path, port and public query parameters.

| Format | Example endpoint | Authentication |
| --- | --- | --- |
| OpenAI Chat Completions | `https://api.openai.com/v1/chat/completions` | `Authorization` with a `Bearer ` prefix |
| OpenAI Responses | `https://api.openai.com/v1/responses` | `Authorization` with a `Bearer ` prefix |
| Claude Messages | `https://api.anthropic.com/v1/messages` | `x-api-key` plus the automatic `anthropic-version` header |

When linking a new key, enter only its value. Check the destination and headers first. A successful test saves it locally without a password by default. Your provider may charge for the test prompt, translations, retries and summaries. If authentication fails or the endpoint redirects, check the final URL and relink.

### OpenCode Go example

Review the [key-free example](examples/opencode-go.json) before importing because import replaces settings. Alternatively, copy its endpoint, choose Chat Completions and replace `example-model` with an available ID. Keep one `x-opencode-session` header with an automatic session ID. Link your key locally if your provider permits this use. Local tests cover import and a simulated endpoint. Live gateway and account compatibility remain unverified.

DeepSeek V4 on the example Go endpoint uses streaming with a 25-second response start timeout and a 100-second total timeout. Text appears when complete. Check the popup before retrying because the previous attempt may be billable. Test a short first paragraph to isolate connectivity from page batching.

## Fast page translation

Fast batching starts enabled unless you customized batch size or text limits. The popup saves your override. Each request groups up to 12 compatible segments and 1,500 text characters within the overall input limit. Disable batching for models that struggle to return an ordered JSON array with IDs.

Verified batches appear as they finish. A short page may fit in one request. On failure, completed batches remain visible. When attempts run out, preview the remaining text with the same language pair and explicitly approve a new budget to continue. Additional requests may incur charges.

### When a provider is busy

During translation, a 503 response retries only the current request up to twice, after 1 and 2 seconds. A 429 response retries once. The extension respects a longer `Retry-After` and stops if the requested wait exceeds 20 seconds. The popup shows the remaining wait. Choose **Stop** to cancel. Every attempt counts toward the approved limit and may incur charges.

A 504 response or an uncertain timeout is never retried automatically. If part of the page is already translated, preview the rest in the same tab with the same languages before confirming. Completed passages stay in place. Connection tests in settings run once.

For 401, check the key and authentication format. For 403, check provider permissions. For 404, check the full endpoint and model ID.

## Save credentials locally

The extension encrypts keys and secret headers in your browser profile. A non-exportable IndexedDB key allows automatic access after restart. Anyone using the unlocked profile may use the connection. Keep secrets out of the extension folder and JSON files. Keys are excluded from export and sync.

To migrate an existing password vault, unlock once and choose to save on this device without a password. This keeps the connection and memory locally without contacting the provider.

On shared devices, choose password protection during setup. The vault normally locks after 15 minutes of inactivity, worker shutdown or manual locking. Keeping it open stores the decryption key in extension session memory until full browser exit, manual lock or extension reload. Anyone using that profile has access during this period. The passphrase is never saved and cannot be recovered.

## Control text and privacy

- Review the destination. The provider receives the requested passages, selected context, instructions and matching terms and may retain them. Stop to prevent further work. Sent text cannot be recalled.
- The extension skips text in elements with ellipsis or line clamping to avoid sending hidden continuations.
- Choose minimal context, nearby context or expanded context with an optional summary. Start with one paragraph per request for small models. Adjust the default 30-attempt budget, including retries, in context settings.
- Block a site, save a profile for it or add glossary entries per language pair. Check translations for mistakes.
- Use HTTPS. HTTP is limited to `localhost`, `127.0.0.1` and `[::1]`. Local HTTP cannot authenticate the receiving process. Keep secrets out of URLs, model IDs, instructions, prefixes and public fields.

## Encrypted local translation memory

New installations retain results for 30 days by default. Previous explicit opt-outs persist. Change and save the setting in translation memory options. Private browsing and JSON transfers exclude memory.

- Reload the same URL in the active tab after confirming a page translation. With matching settings, site access and an unlocked connection, cached results return without new requests. Restore stops after 100 missing batches. Stop or restore the original to cancel automatic reuse.
- For new tabs and restarts, enable automatic restore for the site **before translating**. This requires site permission on HTTPS or supported local hosts. The site origin is saved locally and resume data is encrypted. Matching pages restore when loaded in the active tab. Missing text stays unsent. Disable the rule and revoke browser access as needed.
- For other pages, selections and reader mode, use **Translate now** or preview. Matching results are reused and only missing text is sent. To replace cached results, select the retranslation option before previewing.
- Matching considers the full URL, connection, model, profile, text, language, context, instructions and terms. A change may affect a whole batch and adjacent context.
- Choose 1, 7, 30 or 90 days. Expired entries stop matching immediately. Cleanup runs on worker startup, hourly while the browser runs and on save. Older results are evicted above an estimated 100 MiB. Clear one site or all results. Disabling memory clears it but leaves displayed translations visible.
- IndexedDB stores AES-GCM encrypted results with fresh initialization values. HMAC indexes inputs and hosts. Time and size remain visible. Linked connections use their data key. Connections without secrets use a local non-exportable key accessible through the open profile.

## Transfer settings and undo

Preview JSON before exporting. Site names, glossaries, instructions and endpoints may be personal. Exports exclude secrets, credential bindings, session values and browser permissions.

Import a UTF-8 file up to 4 MiB following [schema v1](src/contracts/config.schema.json). Review additions, removals and the destination. Unknown or duplicate fields and conflicts are rejected. Import replaces settings, stops translation, locks a password vault and preserves existing site blocks. You can preview and undo the last import even after later edits. The local rollback snapshot retains disabled header definitions excluded from export. After import or rollback, relink secrets locally and test. You can restore the original page before relinking.

## Build and contribute

Use Node.js 24.24, npm 11 and OpenSSL for local test certificates. Run from a clean checkout.

```sh
npm ci
npx playwright install chromium
npm run verify
```

Use `npm run dev` for interactive development. For a map of the code and testing conventions, see [AGENTS.md](AGENTS.md).

Set `CHROMIUM_PATH` to a compatible browser executable to skip the download. The browser command builds and runs Playwright with temporary profiles. Packaging creates `.output/ai-translator-extension-0.5.6-chrome.zip`. After building, run `npx playwright test tests/browser/transfer.spec.ts` for transfer tests alone.

- **Provider support** — Configure the endpoint, model and headers for compatible services. For a new protocol, update the schema, [connection type](src/core/config.ts), [settings](entrypoints/options/index.html), [serialization](src/providers/protocol.ts) and [headers](src/core/headers.ts). Keep network access in the [transport layer](src/platform/transport.ts). Test partial responses, destination changes, relinking and export.
- **New rules** — Update the schema and `resolve` in [config.ts](src/core/config.ts). Preserve precedence from blocks through tab, host, user and defaults. Update controls and messages. Cover limits, conflicts and rollback in [unit](tests/unit) and [browser tests](tests/browser). Regenerate `generated.cjs` through the build.

See [verification notes](docs/verification.md) for test coverage and limitations.

<p align="center"><strong>English</strong> · <a href="README.ar.md">العربية</a></p>
