# Contributing to Perfect AI Translator

**English** · [العربية](CONTRIBUTING.ar.md)

You can build, test and translate a sample page without an API key. For a first contribution, try correcting a translated label, adding a provider preset or reproducing a layout bug with a small HTML fixture.

## Start locally

Fork the repository if you need write access. Clone your fork and create a branch from the current public `main`. Run these commands in the project root with Node.js 24.24.0 (see `.nvmrc`), npm 11 and OpenSSL available on your PATH. With nvm, run `nvm install` first.

```sh
git switch -c fix/reader-layout
npm ci
npm run build
```

Load `.output/chrome-mv3` using **Developer mode → Load unpacked** at `chrome://extensions` in a test profile. Use a separate profile to keep your everyday settings safe. After editing, rebuild, reload the extension and refresh the test page. Alternatively, `npm run dev` starts the WXT development environment.

For a key-free walkthrough, run `npm run mock` in another terminal and follow [the local example](README.md#try-it-locally-without-a-key). It returns a fixed response to test the workflow. Stop it with Ctrl+C.

## Choose a change

- **Provider preset** — edit [providers.ts](entrypoints/options/providers.ts) and test the provider picker. For a new protocol, follow the [shared implementation guide](src/AGENTS.md).
- **UI or translation** — check [the entrypoints guide](entrypoints/AGENTS.md). Review Arabic and English, both text directions, keyboard access and light/dark themes.
- **Bug fix** — add a failing example using synthetic text and local responses. See [the test guide](tests/AGENTS.md) for targeted commands.

## Verify

```sh
npx playwright install chromium
npm run verify
```

On Linux, use `npx playwright install --with-deps chromium` if the browser needs system libraries. You can instead set `CHROMIUM_PATH` to a compatible executable that supports extensions. The full check runs TypeScript, unit tests, the extension build, Chromium tests and ZIP packaging. For quick feedback, run `npm run check` and `npm test`. The installable archive is `.output/ai-translator-extension-<version>-chrome.zip`.

## Submit a pull request

1. Keep one change per branch. Coordinate larger work in a GitHub issue. Include a minimal reproduction, browser version and expected behavior.
2. Review `git diff` and `git diff --check`. Update both READMEs for visible behavior and [privacy disclosures](PRIVACY.md) if data handling changes. Keep generated files out of commits. Include lockfile changes with dependency updates.
3. Open a pull request against `main` with the tests you ran and any limitations. Use synthetic screenshots for UI changes. Never attach provider keys, personal settings exports, private pages or browser profiles.
4. Leave release version changes and publishing to the maintainer. Contributions follow [MPL-2.0](LICENSE). Keep third-party attribution and licenses intact.
