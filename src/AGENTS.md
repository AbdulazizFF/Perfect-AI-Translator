# Shared implementation

Read [the root guide](../AGENTS.md). Follow the existing boundaries when extending a feature.

## Configuration and providers

- Keep policy and transformation logic in `core/`. Site blocking wins. Preference precedence is tab, site, user, defaults. Test defaults and old settings before changing persisted fields.
- For a configuration change, update `contracts/config.schema.json`, TypeScript types, validation, UI, transfer and rollback as applicable. Regenerate `contracts/generated.cjs` via `npm run prepare`. Update `contracts/messages.ts` when message shapes change.
- For a compatible service, begin with `../entrypoints/options/providers.ts`. A new wire format also needs `providers/protocol.ts`, request headers, schema, settings and response tests. Keep transport in `platform/transport.ts`. Reject malformed batches and preserve segment IDs.
- Maintain the HTTPS and local loopback boundary. Keep secrets bound to their approved destination. Never place credentials in examples, portable JSON, content scripts, status text or logs. Maintain permission and credential checks on retries.

## State and rendering

- Review `platform/vault.ts`, `platform/device-key.ts` and `platform/memory.ts` together for changes to key storage. Preserve existing encrypted data, expiry, deletion and private browsing behavior. Use existing crypto APIs.
- Treat provider and page text as untrusted. Render text safely, keep code separate and use bundled resources. Theme imports are data. Keep third-party notices with redistributed files.
- Detect direction per passage. For layout changes, measure before writing a batch and preserve the source when switching modes. Add a browser fixture for the altered markup.
