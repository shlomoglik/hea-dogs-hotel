# Checkpoint · 2026-12-17 02:45 UTC

Branch `feature-migration-rehearsal` based on [PR #3](https://github.com/shlomoglik/hea-dogs-hotel/pull/3) → [#2](https://github.com/shlomoglik/hea-dogs-hotel/pull/2) → [#1](https://github.com/shlomoglik/hea-dogs-hotel/pull/1). All three ready, unmerged. Usage/reset unknown.

- Last fully verified `6361c22023b79d602f0485a26148216d28195a90` · [green CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49961239575) · [synthetic screenshots](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49961239575/artifacts/17074790537). Node 22, Java 21. `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (17 passed), `npm run build`, `npm run build:demo` and `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` (22 passed in 2.4m).
- [A/B/C/D/E/F/H](ACCEPTANCE.md) pass on synthetic records. G partial. `npm run migration:dry-run` reconciled 12 synthetic rows to 6 eligible, 1 excluded and 5 exceptions with zero writes. `npm test -- --runInBand` passed 24 tests. Next rehearse idempotent apply, verify via the app, prove guarded rollback and document cutover for I.
- [Hosted Firebase rules](docs/firestore-access.md), owner policies, legal copy, real identity matching, integrations and actual migration parity remain unverified. No live operations.
