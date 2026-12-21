# Private image Storage foundation

This [#12](https://github.com/shlomoglik/hea-dogs-hotel/issues/12) slice adds the Storage Emulator and an internal adapter. The gallery and profile avatar use the adapter in the demo.

The adapter accepts an authorized owner UID and an avatar or dog scope. The calling API must check dog ownership before invoking it. Object names are generated server-side. The adapter reuses the existing byte validation and WebP sanitizer and returns only an ID and size/dimensions. The Storage rules deny all direct client access. Server access remains restricted to the demo project and exact loopback Storage host.

Run `npm run build:demo` and `npm run test:emulator`. The latter starts Auth, Firestore and Storage on loopback and tests private object isolation, client denials and replacement cleanup. The gallery and avatar browser tests exercise the Storage-backed APIs.

## Emulator integration

The gallery and avatar now write immutable Storage objects and publish metadata in Firestore. Their existing authenticated APIs still serve the image to the owning account. Older synthetic Firestore bytes remain readable until their individual image is replaced or removed. No bulk rewrite runs.

The publication transaction removes the staging journal entry and records any superseded ID for deletion. A failed or ambiguous commit reclaims the attempted object only if its staging entry still exists. Completed retirement is retried on subsequent writes to that manifest. Use the same UUID Idempotency-Key for a retry of the same mutation. Receipts contain the mutation hash and metadata response. The demo does not expire receipts automatically.

An upload interrupted before confirmation may leave a pending journal entry. Stop all image writers and let outstanding emulator requests settle before reclaiming those entries. From an isolated demo emulator shell with its usual project and loopback variables, run `node_modules/.bin/tsx scripts/recover-private-images.ts --confirm-writers-stopped demo-owner [DOG_ID]`. Without a dog ID, the command selects the avatar. Repeat to drain bounded batches after interruption. The command is for synthetic data only and requires the operator to confirm quiescence.

For future hosted Staging and production, require an explicit bucket per project and reject fallback or cross-project configuration. Before enabling writes, verify the project and bucket identity using owner-authorized read-only metadata, public access prevention, bucket-level access, and managed server identity. Review image retention, receipts, cleanup scheduling and existing binary metadata counts separately. No hosted preflight or bucket provisioning was performed here.
