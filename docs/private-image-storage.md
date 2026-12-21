# Private image Storage foundation

This [#12](https://github.com/shlomoglik/hea-dogs-hotel/issues/12) slice adds the Storage Emulator and an internal adapter. The gallery and profile avatar still use the existing Firestore backing.

The adapter accepts an authorized owner UID and an avatar or dog scope. The calling API must check dog ownership before invoking it. Object names are generated server-side. The adapter reuses the existing byte validation and WebP sanitizer and returns only an ID and size/dimensions. The Storage rules deny all direct client access. Server access remains restricted to the demo project and exact loopback Storage host.

Run `npm run build:demo` and `npm run test:emulator`. The latter starts Auth, Firestore and Storage on loopback and tests private object isolation, client denials and replacement cleanup. The existing gallery and avatar tests still exercise their Firestore backing.

## Cutover checkpoint

Wire both existing image APIs to the adapter. Stage a fresh immutable object, then transactionally publish its reference and gallery cover in owner-scoped Firestore metadata. Preserve the current reference until the transaction commits. Compensate failed publication, clean superseded objects only after commitment, and retain a retryable cleanup record for interrupted or ambiguous outcomes. Test concurrency, failure, retries and cleanup before removing binary fields. Rehearse any legacy transfer with synthetic data and verify both browser entry points in Hebrew and English.

Hosted setup stays gated. Verify separate private buckets per environment, managed runtime identity with bucket-scoped access and retention/cleanup policy before enabling either interface. This slice performs no hosted actions or data transfer.
