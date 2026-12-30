# Perfect AI Translator

Start with [Contributing](CONTRIBUTING.md) or [دليل المساهمة](CONTRIBUTING.ar.md). This is a Chromium Manifest V3 extension built with WXT and TypeScript. It translates selected passages and pages through a user-configured provider. Keep it usable with local servers, small models and both Arabic and English interfaces.

## Start a task

1. Inspect `git status -sb`, `git log -3 --oneline` and the target diff. Preserve unrelated work. Check `AGENTS.local.md` if present for checkout-specific context. A normal clone needs no private files, previous chat, BMAD installation or provider credentials.
2. Read the nearest instructions for each area you change. Use [entrypoints](entrypoints/AGENTS.md) for the UI and extension lifecycle, [src](src/AGENTS.md) for contracts and runtime code, and [tests](tests/AGENTS.md) for fixtures and verification.
3. Use the current source, tests and `package.json` for behavior. The README download can point at an earlier public release. [Verification notes](docs/verification.md) describe historical checks and limitations.
4. Keep changes focused. For a bug, reproduce it with a local fixture and check the regression after the fix. Coordinate shared contracts before splitting work across contributors.

## Find the code

| Change | Starting points |
| --- | --- |
| Popup, connection setup, presets | `entrypoints/popup/`, `entrypoints/options/` |
| Translation jobs, cancellation, consent, restore | `entrypoints/background.ts`, `src/platform/ledger.ts` |
| Page extraction and reversible display | `entrypoints/content.ts`, `src/platform/translation-layout.ts` |
| Reader, RTL, fonts, colors | `src/platform/reading-layer.ts`, `src/core/direction.ts`, `src/themes/` |
| Prompts, batches, terms and protocols | `src/core/plan.ts`, `src/core/terms.ts`, `src/providers/` |
| Configuration, import and export | `src/contracts/`, `src/core/config.ts`, `src/core/transfer.ts` |
| Permissions and distribution | `wxt.config.ts`, `public/`, `PRIVACY.md`, `NOTICE` |

## Build and verify

Use Node from `.nvmrc` and npm 11. Run `npm ci` on a fresh checkout. Use `npm run check` for types, `npm test` for unit tests and `npm run build` before targeted browser tests. Install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH`. The complete check is `npm run verify`. Browser tests also require OpenSSL.

Keep provider secrets, private pages and personal configurations out of commits and logs. Use local fixtures for development. Preserve user-controlled sending, site blocks, permission checks, request budgets and local data across updates. Changes to permissions, network destinations or stored data need a privacy review and matching documentation.

## Finish and hand off

- Update both READMEs for user-visible changes. Keep translations and accessibility labels aligned. Preserve MPL-2.0 and third-party notices.
- Record what changed, tests actually run, remaining limitations and next step in the PR or task handoff. For release validation, add a short dated or versioned entry to `docs/verification.md`. Keep machine-specific details local.
- Check `git diff --check` and inspect staged paths. Exclude generated builds, local tooling and credentials. Scope publication to the owner's request. A source commit, a GitHub release and a Chrome Web Store submission are separate actions.
