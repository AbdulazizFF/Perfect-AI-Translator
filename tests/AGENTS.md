# Test guide

Read [the root guide](../AGENTS.md). Run commands from the repository root.

| Area | Coverage |
| --- | --- |
| Config and credentials | `unit/sites.test.ts`, `unit/headers.test.ts`, `unit/vault.test.ts`, `browser/vault.spec.ts` |
| Import, export and rollback | `unit/transfer.test.ts`, `browser/transfer.spec.ts` |
| Provider formats, prompts and retries | `unit/providers.test.ts`, `unit/stream.test.ts`, `unit/context.test.ts`, `unit/reader.test.ts` |
| Startup, languages, presets, updates | `browser/first.spec.ts`, `unit/locale.test.ts` |
| Page display, memory, reader and themes | `browser/reader.spec.ts`, `unit/themes.test.ts` |

```sh
npm run prepare
npx vitest run tests/unit/reader.test.ts
npm run build
npx playwright test tests/browser/reader.spec.ts -g "503|504"
```

- Browser tests load the built extension from `.output/chrome-mv3`. Rebuild after source changes. Use temporary profiles, loopback servers, synthetic text and fake keys. Keep real accounts and paid endpoints out of automated tests.
- Reuse the relevant fixture. Some tests grant loopback access to a temporary copy. Test permission prompts, first launch and manifest behavior against the unmodified package where relevant.
- Assert the request count and actual payload as well as UI output for retries, consent and memory. Simulate failures and cancellation. Check that private data stays out of errors and exports.
- Use `npm run verify` for the integrated suite. If Chromium is unavailable, report the missing checks explicitly. Screenshots, test profiles, certificates and generated output stay local.
