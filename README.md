# HEA Dogs Hotel

A Hebrew and English boarding app built with the Next.js Pages Router, React, TypeScript, Material UI, Firebase Auth and Firestore.

[Workflow map](REQUIREMENTS.md) · [Acceptance](ACCEPTANCE.md) · [Current checkpoint](TASKS.md) · [Agent guidance](AGENTS.md) · [Mac setup for emulators and Staging](docs/staging.md)

## Safe local setup

For a clean worktree and separate Mac commands, see the [Staging guide](docs/staging.md). Use `npm run dev:demo` for disposable data. `npm run check:staging` verifies hosted settings with authorized credentials. `npm run dev:staging` repeats that check and runs the app against persistent Staging services. Neither launcher writes `.env.local`.

Use Node 22, Yarn Classic 1.22.22 and Java 21. Builds use local fonts. No Firebase credentials are required for the following commands.

```sh
corepack yarn install --frozen-lockfile --non-interactive
node_modules/.bin/firebase setup:emulators:firestore --project demo-hea-boarding --non-interactive
npm run type-check
npm run lint
npm test -- --runInBand
npm run build
```

Use `npm run dev:demo` for local development on `http://127.0.0.1:3300/`. Only disposable synthetic accounts belong in this environment. The demo config selects the demo project explicitly. It requires Auth on 127.0.0.1:9099 and Firestore on 127.0.0.1:8180. It never needs the default Firebase project.

For a manual staff review, set the environment variable `HEA_DEMO_PASSWORD` to a disposable local value of at least six characters before starting `npm run dev:demo`. That command seeds `desk@example.test` (staff), `manager@example.test` (administrator) and `publisher@example.test` (second bootstrap administrator), plus `editor@example.test` (draft editor) when the variable is set. Register a synthetic customer in a separate browser context. Stop the process to discard emulator state. Never use a real password.

## Reproduce the browser and access checks

Stop the development server first. The test runner owns its emulator instances and a production Next server on loopback. It uses a clean demo database each time. Run the demo build last so the browser bundle has local Auth settings.

```sh
node_modules/.bin/playwright install chromium
npm run build:demo
npm run test:emulator
```

With an installed Chromium, skip the browser download and run `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` instead. The tests start from `/`, use separate customer and staff browser contexts and collect synthetic screenshots in `.local/screenshots/`. They also check server authorization, Firestore rules and competing decisions. The demo build is for local verification only.

## Booking email previews

The local demo records a pending-review receipt on submission and a separate confirmation on approval for verified synthetic contacts. It sends no mail. See [preview examples, access checks and recovery](docs/booking-email.md) for the English and Hebrew review files and the bounded `npm run email:retry` command.

## Request lifecycle

1. Register or sign in. Add dogs from My dogs or inside the request form. Saved contact details prefill the form.
2. Save a draft for later or submit it. The customer can edit the draft. A submitted request awaits staff review and remains visible under My bookings.
3. Authorized staff open Staff desk and review the details before deciding. A submission appears in the open pending queue. Approval updates the customer's open booking list and detail page. Drafts stay private.

The server verifies an ID token and obtains the UID from it. Only bootstrap administrators use server-only Firebase UID configuration, `ADMIN_UIDS` for the isolated demo or existing legacy server and `HEA_STAGING_ADMIN_UIDS` for Staging. For local Staging see [private configuration](docs/staging.md). Open **Staff desk → Settings → Users & permissions** to review and change registered users’ grants. See the [capability matrix and migration rehearsal](docs/permissions.md). Neither profile data nor a browser flag can grant a role. Browsers may watch only the [scoped booking change markers](docs/firestore-access.md#booking-updates). The authenticated API supplies all records. All status changes validate the expected record revision in a transaction.

## Agreement review

Customers see only independently approved Hebrew and English versions. No legal copy is installed by default. The server pins each acknowledgement to the language, version, exact text digest and acceptance time. Customers and authorized staff can reopen that specific version. With a required agreement and no available copy for the selected language, a customer can still save a draft. See [agreement evidence](docs/agreements.md) for approval boundaries and test coverage.

In the local demo, open **Staff desk → Settings → Booking terms** to prepare and preview synthetic drafts. Grant draft editing, publication and acknowledgement policy separately. Settings-only delegates enter through Settings directly. See the [review walkthrough](docs/agreements.md#review-in-the-local-emulators). Hosted use requires separate deployment, IAM and policy review.

## Staff operations

Use **Staff desk** from a staff account. The overview opens the pending queue. Each metric opens its matching bookings. Staff can approve or decline pending requests, check in approved guests, then check them out. The current dog count is based on actual check-ins. A scheduled arrival or departure stays visible on its original day after a status change. A late or unexpected arrival needs staff review. An alert alone never changes a booking.

- In **Daily care**, search by customer, dog, breed, email or phone. Compare saved care instructions with newer profile details. Notes here stay private to staff.
- In **Calendar**, the grid counts distinct scheduled overnight dogs. A stay is searchable on both boundary dates. Its last day counts as a departure and does not use a bed that night. The reporting view totals booked dog nights within the selected range. It does not infer occupancy limits, actual billing or payments.
- The booking list supports overlapping dates, a fully contained range, future arrivals, status and sex. Customer profiles link dogs to booking history. The staff API pages lists by document path and excludes private drafts. Large workbooks still require a separate performance rehearsal before cutover.
- An administrator can add an advisory flag, block arrivals, block departures, block overnight stays or block all stays touching a specific date. A new flag defaults to review only. Blocking rules are checked during submission and approval. They leave existing approvals unchanged and surface affected stays to staff. Clear a rule to remove its effect. Revisions and an audit event prevent silent overwrites.
- In **Settings → Opening hours**, a manager can set weekly arrival and pickup windows, mark appointment-only times and closed days, and override a single date. [Opening hours](docs/opening-hours.md) are separate from booking restrictions and do not change submissions, approvals or overnight stays.

## Offline planning and isolated rehearsal

Run `npm run migration:dry-run` to reconcile the built-in current and historical examples with **zero writes**. Use only synthetic examples in this workspace. The regular emulator suite includes the fixed fixture-only rehearsal, authenticated history checks, idempotency and rollback. [Mapping and reconciliation](docs/migration.md) · [Backup, cutover and recovery](docs/cutover.md). The existing system stays authoritative until separately approved cutover.

## Firestore model

```text
customerBookingSignals/{uid}       timestamp only, readable by that account
staffBookingSignals/review         timestamp only, readable by reviewers
bookingSignalAccess/bootstrap      private bootstrap reviewer UIDs
applicationGrants/{uid}             private capabilities and revision
    audit/{revision}                immutable assignment event
workspace/{uid}                    profile, contact and revision
  bookingRequests/{keyDigest}      private form retry fingerprint and booking reference
  dogs/{dogId}                     pet details, care and revision
  invitations/{bookingId}          stay, dog snapshots, revision and timeline
    bookingEmails/{kind}           local receipt or approval job and synthetic preview
    audit/{eventId}                server-recorded staff or customer action
    staffNotes/{noteId}            private append-only staff notes
settings/agreements                acknowledgement policy and active version pins
  {locale}/{version}               immutable approved plain text and approval time
  drafts/{locale}                  private working text and version in the demo
  audit/{eventId}                  server-recorded draft, activation or policy change
settings/calendar                  change counter for date rule conflicts
  restrictions/{localDate}         active or cleared date rule and revision
    audit/{eventId}                server-recorded administrator change
settings/openingHours/days/{day}   weekday or ISO date, windows and revision
  audit/{eventId}                  private manager change with actor and time
importReceipts/{runId}             private ownership and reconciliation receipt
  sources/{bookingId}              private provenance and opaque references
```

Existing dog and invitation paths and the legacy `dogBread` spelling remain compatible. Owner identity numbers are strings distinct from the Auth UID. Booking snapshots preserve the instructions supplied for each stay. Server-only data must stay out of customer-facing projections.

## Contributing

Check the remote default branch before branching. Use `feature-…`, `dev-…` or `hotfix-…` followed by at least three lowercase characters, digits, underscores or hyphens. Prefix TypeScript types with `I` and enums with `E`. Keep the Firestore tree above aligned with model changes. Open focused review requests with the tested SHA and evidence. Avoid external actions, production tests or real data.

### Stay type (#69)

Valid same-day requests require two ordered Jerusalem times and are day care. Boarding spans at least one night and keeps optional handoff times. Switching to day care uses the arrival date for both handoffs and retains the previous boarding pickup date for switching back. Invalid legacy values remain unknown. UI, MCP drafts and imported stays use the same dates with no extra API field, scope or backfill. Opening hours and restrictions still apply at handoff. Day care contributes zero booked nights and has no new pricing policy.

### Calendar (#70)

The grid and detail filters share one date projection. Pending counts are requests overlapping either handoff or any day between. Other operational counts use distinct dogs per group. Groups overlap, especially day care and pickups. No pending request reserves space. Past cards are read-only and forecast cards allow only request decisions.

### Occupancy (#71)

Staff see separate current presence, approved plan and pending demand. Today and future forecasts include active confirmed and checked-in plans, even early arrivals, until completion. Historical occupancy uses recorded instants only and labels unverified plans. A night belongs to the day before the midnight boundary crossed. Each owner/dog counts once. Distinct planned daytime dogs include both handoff dates even for midnight pickup. Peak uses half-open intervals clipped to consecutive Jerusalem midnights, processes departures first at ties and counts overlapping intervals for the same dog once. A missing or invalid boundary time makes peak unavailable. A continuing stay needs no handoff time on an interior day. No capacity, kennel allocation, price or approval decision follows from the display.
