# Booking email rehearsal

[Issue #14](https://github.com/shlomoglik/hea-dogs-hotel/issues/14) covers two customer messages. This branch captures previews with local Firebase emulators only. There is no external transport, provider account, credential, scheduled sender or public mail endpoint. The source and dependency audit found Firebase Auth for sign-in, in-app notices and no existing transactional email service. No provider is needed for this rehearsal.

## Review the previews

After [local setup](../README.md#safe-local-setup), stop any running demo server and run the following from the repository root.

```sh
npm run build:demo
npm run test:emulator
```

The [root booking tests](../tests/e2e/booking.e2e.ts) mark synthetic guests verified in the Auth emulator. They [open both stored HTML messages](../tests/e2e/emailPreview.ts) in the owner's browser session and follow the booking links. Inspect the eight `{he,en}-{desktop,mobile}-email-{receipt,approval}.png` files under `.local/screenshots/` or in the matching CI artifact. The same run writes the synthetic HTML and plain text with subjects to `.local/email-previews/`. These files stay local and the links need the original, temporary demo session. The [template tests](../src/lib/api/emailPreview.test.ts) also check the plain text, language, direction and link destination. Browser rendering does not establish inbox compatibility.

| Committed change | Private job | English subject | Hebrew subject |
| --- | --- | --- | --- |
| Customer submits a new stay or a saved draft | `receipt` | Booking request pending review | בקשת האירוח ממתינה לאישור |
| Authorized staff approve the pending stay | `approval` | Booking approved | ההזמנה אושרה |

The form supplies its current language at submission. Approval reuses that language even when staff work in another language. Hebrew is the fallback for older requests. The [template](../src/lib/api/emailPreview.ts) uses the booking reference, local arrival and departure dates and a fixed loopback link to `/app/invitations/{id}`. The link contains no login token. Signed-out visitors see sign-in and another customer cannot open the stay. Care, notes, contact details and agreement evidence stay out of the content.

## Commit and recovery

- The [new booking service](../src/lib/api/customerBookings.ts) and [draft and decision handlers](../src/lib/api/bookings.ts) create a [private job](../src/lib/api/bookingEmail.ts) in the booking transaction. The two possible keys are under `workspace/{uid}/invitations/{id}/bookingEmails`. Draft saves, rejected requests, failed commits, declines and check-in or check-out produce no job. Neither direct browser access nor the API exposes the mailbox.
- The [form](../src/lib/components/InvitationForm/InvitationForm.tsx) creates one UUID per mounted form. A replay with the same owner, key and validated payload returns the original booking. Reusing the key with different input returns 409. A new form or a legacy POST without a key is a separate create request. Identical stays are never merged by guessing. Existing revision checks guard edits and staff decisions.
- After commit the [fake mailbox](../src/lib/api/previewMailbox.ts) rechecks the current Firebase Auth account for the owner identified by the booking path. The enabled account must have a verified `@example.test` address matching the saved booking email exactly. Normal sign-up alone does not verify an address. Missing, deleted, disabled, unverified and mismatched recipients end in `skipped`. There is no fallback to the reviewer or a profile field.
- The worker checks the job version and booking revision and status before recording a preview. A late pending receipt after approval becomes `superseded`. Capture and the `previewed` state commit in one private write. Repeated or competing workers cannot create another accepted copy of that job. Delivery failures never reverse the booking.
- A temporary account lookup or fake transport failure records `retry`, then `failed` on the third recorded attempt, including the first. A process interruption or a failed storage write can leave the job pending without consuming a recorded attempt. With the same isolated demo still running, use `npm run email:retry` for [one pass](../scripts/retry-email.ts) over at most 50 pending or retry jobs. Each invocation can consume one attempt per job and rechecks the owner’s verification. There is no timer or automatic backoff. Terminal jobs stay closed. Stopping the disposable emulator discards its data.

[Failure and access tests](../tests/e2e/email.e2e.ts) exercise these boundaries. A future provider call cannot be atomic with Firestore. It would require separate approval, a trusted hosted URL, a stable provider idempotency key per booking transition, reconciliation of uncertain outcomes and an operational retry policy. The local test makes no exactly-once claim for real email. No release may replay these synthetic previews.
