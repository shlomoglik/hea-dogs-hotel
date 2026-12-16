# HEA Dogs Hotel

A Hebrew and English boarding app built with the Next.js Pages Router, React, TypeScript, Material UI, Firebase Auth and Firestore.

[Workflow map](REQUIREMENTS.md) · [Acceptance](ACCEPTANCE.md) · [Current checkpoint](TASKS.md) · [Agent guidance](AGENTS.md)

## Safe local setup

Use Node 22, Yarn Classic 1.22.22 and Java 21. Builds use local fonts. No Firebase credentials are required for the following commands.

```sh
corepack yarn install --frozen-lockfile --non-interactive
node_modules/.bin/firebase setup:emulators:firestore
npm run type-check
npm run lint
npm test -- --runInBand
npm run build
```

Use `npm run dev:demo` for local development on `http://127.0.0.1:3300/`. Only disposable synthetic accounts belong in this environment. The demo config selects the demo project explicitly. It requires Auth on 127.0.0.1:9099 and Firestore on 127.0.0.1:8180. It never needs the default Firebase project.

For a manual staff review, set the environment variable `HEA_DEMO_PASSWORD` to a disposable local value of at least six characters before starting `npm run dev:demo`. Only that command seeds `desk@example.test` and `manager@example.test` when the variable is set. Register a synthetic customer in a separate browser context. Stop the process to discard emulator state. Never use a real password.

## Reproduce the browser and access checks

Stop the development server first. The test runner owns its emulator instances and a production Next server on loopback. It uses a clean demo database each time. Run the demo build last so the browser bundle has local Auth settings.

```sh
node_modules/.bin/playwright install chromium
npm run build:demo
npm run test:emulator
```

With an installed Chromium, skip the browser download and run `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` instead. The tests start from `/`, use separate customer and staff browser contexts and collect synthetic screenshots in `.local/screenshots/`. They also check server authorization, Firestore rules and competing decisions. The demo build is for local verification only.

## Request lifecycle

1. Register or sign in. Add dogs from My dogs or inside the request form. Saved contact details prefill the form.
2. Save a draft for later or submit it. The customer can edit the draft. A submitted request awaits staff review and remains visible under My bookings.
3. Authorized staff open Staff desk and review the details before deciding. Reopening the customer booking shows its status and history.

The server verifies an ID token and obtains the UID from it. It checks the server-only `ADMIN_UIDS` and `STAFF_UIDS` allowlists. Neither profile data nor a browser flag can grant a role. Direct browser database access is denied. All status changes validate the expected record revision in a transaction.

## Firestore model

```text
workspace/{uid}                    profile, contact and revision
  dogs/{dogId}                     pet details, care and revision
  invitations/{bookingId}          stay, dog snapshots, revision and timeline
    audit/{eventId}                server-recorded staff or customer action
```

Existing dog and invitation paths and the legacy `dogBread` spelling remain compatible. Owner identity numbers are strings distinct from the Auth UID. Booking snapshots preserve the instructions supplied for each stay. Server-only data must stay out of customer-facing projections.

## Contributing

Check the remote default branch before branching. Use `feature-…`, `dev-…` or `hotfix-…` followed by at least three lowercase characters, digits, underscores or hyphens. Prefix TypeScript types with `I` and enums with `E`. Keep the Firestore tree above aligned with model changes. Open focused review requests with the tested SHA and evidence. Avoid external actions, production tests or real data.
