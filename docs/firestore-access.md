# Firestore access boundary

## What was audited

On baseline `ae20d40`, the checked-in wildcard rule used a date cutoff of 2024-12-31. After that cutoff, this ruleset denies client reads and writes regardless of sign-in. Baseline dog and invitation listeners, staff collection-group listeners, the global users listener and several API writes used the Web SDK. A successful staff API check cannot grant the subsequent Web SDK query any special privileges. Other routes used the Admin SDK, including the former account-cloning endpoint. That endpoint and the cookie debugging routes were removed.

The browser SDK handles Auth and listens for two types of change marker. The browser sends the Firebase ID token as a bearer token to the Next API. The server verifies the token, checks revocation, derives roles from server-only UID allowlists and uses the authenticated UID for customer document paths. Dog IDs are resolved within that workspace. Request input uses strict schemas, and a profile cannot grant roles. Decisions check the current state and revision inside a transaction. Staff operations require the staff or administrator role. Administrator-only endpoints check the narrower role.

The [rules](../firestore.rules) deny all client lists and writes. Only single-document reads of correctly shaped, authorized markers are allowed. The emulator loads that file via `firebase.json`. Server libraries bypass Firestore Security Rules, so each API path must enforce its own authorization. [Firebase access model](https://firebase.google.com/docs/firestore/security/get-started)

| Actor | Direct Firestore | Next API |
| --- | --- | --- |
| Anonymous | Denied | Authentication required |
| Customer | Own booking marker only | Own workspace, no status elevation |
| Staff | Own marker and review marker | Authorized booking and operations routes, no administrator settings |
| Administrator | Own marker and review marker | Authorized operational and administrator routes |

## Booking updates

Use this pattern for an open view where another actor can change the rows. Keep a normal authenticated fetch for static or rarely changing information.

1. Commit a marker with the change in the [same transaction](../src/lib/api/bookingSignals.ts). Creating or editing a booking or changing its status replaces `customerBookingSignals/{uid}` using the verified workspace owner. A request entering or leaving pending review also replaces `staffBookingSignals/review`. Check-in, checkout and [kennel inventory and placement](kennels.md) changes also replace the staff marker. Kennel-only writes never publish to customer markers. Saving a draft leaves the review marker unchanged. Failed writes and idempotent draft replays publish nothing.
2. Limit each marker to a single server timestamp, `changedAt`. A listener can start before the marker exists. Rules reject extra fields, including accidentally copied booking details. They deny direct access to bookings, notes, agreements, audit data and the reviewer list.
3. Bind the listener to the smallest audience. Customers can get only their own marker. The review marker requires membership in `bookingSignalAccess/review`. Only trusted server code writes that private list. [The same role configuration](../src/lib/firebase/target.ts) drives the API and the list, with separate Staging IDs. [POST /api/admin/invitations/watch](../src/pages/api/admin/invitations/watch.ts) requires staff authorization and an empty object. It reconciles membership before the first watch, even on an empty queue. It accepts no UID, emits no marker and returns no roster. Each review change rewrites current membership atomically with the marker.
4. Subscribe on [My bookings](../src/lib/components/Invitations/Invitations.tsx), [booking detail](../src/lib/components/InvitationPage/InvitationPage.tsx), the [staff overview and requests queue](../src/lib/context/operations.tsx), staff kennel inventory, the occupancy board and open placement history dialogs. The [listener](../src/lib/firebase/bookingWatch.ts) ignores cached and locally pending snapshots. The first server snapshot and subsequent changes trigger an authenticated API read. This covers changes between opening the screen and joining the watch. The existing resource replaces its rows, discards superseded responses and keeps filters intact.
5. The [hook](../src/lib/hooks/useBookingUpdates.ts) disconnects when the browser goes offline, the screen unmounts, the role changes or the user signs out. It ignores callbacks from superseded sessions and restarts when online. Booking detail pauses its listener during draft editing to protect unsaved input. A terminal listener error shows a localized notice and rechecks via the API. Manual refresh remains available. No polling or external notifications.

The private list grants only visibility of a timestamp. A configuration change reaches it on the next authorized watch setup or review transaction. A removed reviewer might still see the old timestamp in the meantime. The API verifies identity, revocation and current roles independently on every request. Review changes add a shared marker write, a private list write and rule-dependent reads. Check contention and the cost of reloading paginated bookings before a large rollout.

Calendar, daily care, home summaries, staff notes and other screens retain their existing fetch behavior. Evaluate a separate scope and access policy before extending listeners to any of them.

## Reproduce without customer data

The [booking terms tests](../tests/e2e/terms.e2e.ts) add two admin API routes to the record checks below. They deny anonymous, customer and staff access, check manager and publisher permissions separately, and verify 30 direct Firestore read/write denials on draft, audit and version documents. The server requires a separate local publisher grant on top of the admin role for both activation and policy changes. See the [agreement contract](agreements.md#authority-and-storage).

### Original record checks

Run `npm run build:demo` followed by `npm run test:emulator` with Chromium installed. See [local setup](../README.md). The suite asserts both loopback hosts and the demo project before generating any accounts. In `tests/e2e/firestore.e2e.ts` unprivileged REST reads, lists and writes go to the emulator with ordinary test ID tokens or no token. The same test then verifies authenticated customer and staff operations through Next. `tests/e2e/access.e2e.ts` covers cross-account writes, ID validation and racing approvals.

### Record access baseline before adding the watch endpoint

The final suite checks unauthenticated requests for all 23 Next API routes and 21 direct Firestore operations across each of five identities (105 denials). This includes private notes, date restrictions, legal text and import receipts. Separate tests exercise read-only administrator agreement status, customer-safe date projections and blocked access to private provenance. The migration rehearsal creates two additional direct read denials against an existing source record. No application endpoint exposes the source records.

### Additional checks for booking updates

The record test also requires an anonymous watch request to return 401. [Marker tests](../tests/e2e/booking-signals.e2e.ts) use ordinary emulator tokens to check exact reads, cross-account isolation, denied enumeration and writes, and malformed payloads. One test removes a synthetic reviewer from the test worker’s allowlist. It verifies that the next review commit ends the open listener before delivering a new timestamp and that a fresh get is denied. [Two-session tests](../tests/e2e/realtime.e2e.ts) sign in from `/`, block window-focus refresh, keep the manager queue and customer list and detail open, save a draft, submit and approve. Both locales check that only one row appears and approval reaches both customer tabs without navigation. The reconnect case also checks a separate customer and an account switch. [Lifecycle tests](../src/lib/hooks/useBookingUpdates.test.ts) cover late authorization and listener teardown.

## Hosted comparison remains separate

Source code and emulator results cannot establish what is active in a hosted project. No authorized hosted Firebase Rules reader was available for this review. The [Staging preflight](staging.md) checks the default database and reads the released ruleset for the isolated Staging project only. With approved read-only credentials, a release owner can use [releases.get](https://firebase.google.com/docs/reference/rules/rest/v1/projects.releases/get) for the intended Firestore database, then [rulesets.get](https://firebase.google.com/docs/reference/rules/rest/v1/projects.rulesets/get) for that release's ruleset. Compare the active source and the candidate privately. Record only the comparison outcome, time and candidate commit here. Do not inspect documents, change IAM, publish rules or weaken the local rules to make a test pass. Check any other authorized clients before a future release.
