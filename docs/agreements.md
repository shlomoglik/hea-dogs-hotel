# Booking terms and acknowledgement evidence

[Issue #15](https://github.com/shlomoglik/hea-dogs-hotel/issues/15) adds a local rehearsal to the [existing checkbox workflow](https://github.com/shlomoglik/hea-dogs-hotel/pull/7). There is no legal text, automatic translation, document upload or signature pad in this feature.

## Review in the local emulators

Use the [demo setup](../README.md#safe-local-setup) and a disposable local password for `npm run dev:demo`. Use separate browser profiles for the following accounts. Keep all input synthetic. Stopping the emulators discards the rehearsal.

1. Sign in at `/` as `manager@example.test`. Open **Staff desk → Settings → Booking terms** (ממשק צוות ← הגדרות ← תנאי ההזמנה). Select the text language, enter a test identifier such as `v1` and some synthetic text. Preview, save and reopen it. The interface language and draft language are independent. Each language has one shared manager draft.
2. Sign in as a synthetic customer. A draft alone makes no change to booking. With no configured policy, the booking form still accepts requests without a checkbox.
3. As `publisher@example.test`, open the same settings. Choose **Review for activation** and check the saved language, version and exact text. Cancelling makes no change. **Activate version** creates an immutable approved copy and makes only this language active. Repeat separately for the other language. The initial policy remains optional.
4. Review **Require acknowledgement** and explicitly confirm the separate change for both languages. The local editor will not enable a requirement with zero available copies. With just one available, it warns about the other language. A required language with no matching approved copy allows draft saves only. **Make acknowledgement optional** also requires confirmation.
5. As the customer, try submitting without checking the box, then check it and submit. Activate `v2` in that language. From **Staff desk → Bookings**, expand the booking and select **Read acknowledged version**. Check the original `v1` text, language, version and time in Israel. The customer can also reopen the original from **My bookings**. A missing versioned acknowledgement on a legacy booking is identified explicitly. A draft never displays consent.

## Authority and storage

- The [demo launcher](../scripts/demo.mjs) configures the existing admin role for two synthetic identities. Only `demo-publisher` is also on the server-only `HEA_DEMO_TERMS_PUBLISHER_UIDS` list. An empty list grants no publishing permission. This grant cannot confer an admin role. The [server check](../src/lib/api/termsAccess.ts) requires the local demo project and both loopback emulators for management. Staff and customers cannot open the editor API or submit changes. Direct Firestore reads and writes stay closed to every browser.
- The [editor](../src/pages/api/admin/agreements/editor.ts) returns private drafts, verified active versions and the 20 most recent changes. The [change endpoint](../src/pages/api/admin/agreements/change.ts) accepts one strict operation at a time. A stale draft or policy revision returns a conflict. Review any local edits before discarding them and loading the new state.
- Each [transaction](../src/lib/api/terms.ts) writes its change and a new audit event under `settings/agreements/audit`. The event records the verified actor UID, Firestore commit timestamp, action, text language or both languages for policy, previous and next active pins and required flags, and the affected draft pins. Audit entries include digests and omit draft bodies. All entries remain in the emulator until it stops.
- Draft documents under `settings/agreements/drafts/{locale}` are separate from the active pins. Saving text never changes the customer policy. Activation rechecks the saved text digest and creates `settings/agreements/{locale}/{version}` with only `approved: true`, server-generated UTC `approvedAt` and the original plain `text`. A previously used version cannot be overwritten. Activation removes the published draft. It preserves the other language, the acknowledgement requirement and all prior approved documents.

## Customer contract

The existing [agreement service](../src/lib/api/agreements.ts) reads `required` and `active` in `settings/agreements`. Each pin binds a version to the SHA-256 digest of the exact UTF-8 text. A missing policy defaults to optional with no copy. An invalid policy fails closed for submissions. An unapproved, missing or altered copy is never offered as valid. There is no fallback translation.

A checkbox applies only to the displayed language, version and digest. Switching languages preserves separate choices and other form inputs. Saving a booking draft discards the checkbox and draft reads ignore stray evidence. New bookings and both draft submission routes recheck the current policy and selection inside the transaction. A stale choice is rejected. The customer can reload the agreement and review it again.

Submission records `acknowledgement.locale`, `version`, `digest` and server UTC `at` only for an affirmative selection. Staff decisions cannot add or replace it. [Historical reads](../src/pages/api/agreements/recorded.ts) authorize access to the booking and check the acknowledged version against its original digest. Missing or changed originals show an error. No linked document, legacy response or imported checkbox becomes versioned evidence.

## Verification and real-policy gate

Run `npm run build:demo` and `npm run test:emulator`. The [management tests](../tests/e2e/terms.e2e.ts), [agreement tests](../tests/e2e/agreements.e2e.ts) and [archive checks](../tests/e2e/migration.e2e.ts) use only synthetic fixtures. Inspect `.local/screenshots/{he,en}-{desktop,mobile}-terms-*.png` alongside the historical stay screenshots.

Hosted management is disabled. Before any future rollout, the owner must privately preserve and confirm the dated source, approve exact text independently for each language, decide the form of consent and any renewal requirement, designate who may publish, and separately authorize publication and the required-policy change. Do not use OCR or inferred translations as approved copy. A hosted workflow would need its own reviewed access controls, backups of the original versions and evidence, and a rehearsed recovery procedure. Preserve prior approved versions on recovery. Never import these test records, recreate missing assent or rewrite acknowledged text. No legal sufficiency determination or release approval follows from these tests.
