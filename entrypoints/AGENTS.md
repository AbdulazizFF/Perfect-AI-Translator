# Extension entrypoints

Read [the root guide](../AGENTS.md). Keep privileged actions in the extension worker and DOM work in the content script.

## Trace a translation

1. The popup requests a preview or direct translation. The worker's `handle` resolves the active page, connection, site policy and revision. The content script scans the approved scope. A preview alone must not contact a model.
2. Confirmation binds the job to the tab and document. `pump` advances through segments. `translate` builds requests, `request` checks memory, and `network` revalidates permissions and reserves each attempt before sending. Cache-only replay must never fall through to the provider.
3. The content script verifies the selected text again before rendering. Maintain original nodes, event handlers and reversible view changes. Test reused DOM nodes, nested transforms, tables, flex/grid and inline code. Keep the extension's own output out of subsequent scans.

## Change the UI

- Use the existing popup and settings controls, theme variables and `src/i18n`. Arabic source strings map to English in `src/i18n/en.json`. Check dynamic messages, titles and accessible names in both directions.
- Keep the 388 px popup usable with keyboard navigation and long model names. Put advanced options in settings. Keep reader preferences independent of the page view.
- Preserve manual update checks in `popup/updates.ts`. Unpacked builds check the fixed public repository. Store installations use the browser. Avoid background polling and remote executable code.
- Assume a popup may close and the worker may restart during any request. Verify cancellation, reconnect and stale responses. Never retry an uncertain timeout silently.

Related tests live in `tests/browser/first.spec.ts` and `tests/browser/reader.spec.ts`.
