# Agreement evidence

The owner must supply approved text for each supported language, decide whether acknowledgement is required and separately authorize any publication. There is no publisher in this application. The settings page is read-only for agreements. The repository contains no legal text. Synthetic tests use disposable markers on the emulator.

## Record contract

- A trusted release process creates a new immutable `settings/agreements/{locale}/{version}` document per approved text. Store exactly `approved: true`, `approvedAt` (UTC ISO timestamp) and `text` (original UTF-8 plain text). Each language has its own sequence. Never replace the bytes at an existing version. Preserve old approved documents when switching versions.
- The policy in `settings/agreements` has a boolean `required` and an `active` map keyed by `he` or `en`. Each pin contains `version` and the lowercase hexadecimal SHA-256 `digest` over the exact UTF-8 text. Missing policy leaves booking available with no acknowledgement. An invalid policy fails closed for submissions. A required agreement with no verified copy in the selected language permits drafts only. There is no fallback translation.
- The server offers only a matching approved version. A checkbox applies only to the displayed language, version and digest. Switching languages keeps the booking form and a separate choice per language. A draft records no acknowledgement. The server rechecks approval, pin and digest inside the submission transaction for new bookings and both draft submission routes. A stale selection is rejected.
- The submitted booking records `acknowledgement.locale`, `version`, `digest` and server UTC `at`. The customer and staff can reopen the original text. The server authorizes the booking, validates its evidence and checks the original bytes again. Missing or altered originals show an error. Existing bookings retain the evidence they actually have. A legacy checkbox, document link or imported form response is never promoted to this evidence.
- This records a signed-in user's affirmative action. Legal sufficiency, any requirement to renew consent for an existing stay and the operational approval process remain owner decisions.

The emulator checks in `tests/e2e/agreements.e2e.ts` cover the root customer experience, status submission routes, stale and unapproved text, cross-account reads, independent versions, preserved inputs and access after a version change. No external document access is needed.
