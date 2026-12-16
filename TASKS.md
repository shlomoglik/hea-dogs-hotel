# Checkpoint · 2026-12-16 20:41 UTC

Branch `feature-bilingual-boarding` · [PR #1](https://github.com/shlomoglik/hea-dogs-hotel/pull/1) against master. Runtime reset unknown.

- Last fully verified SHA `ea8af85ab271b16e946e51d9e0b0efad6cf27b9f` · [green CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49898746858). Node 22 · `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (10 passed), `npm run build`, `npm run build:demo`, `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` (7 passed, 22 synthetic screenshots).
- A/B/C pass for the booking slice, D/E partial (dates, conflicts, profiles, history, multiple dogs), F/G/I pending. H passed for the revision above. See [acceptance](ACCEPTANCE.md).
- Next check the expanded [Firestore access test](docs/firestore-access.md) at `bb4487a` and final CI, then continue on `feature-staff-operations` with date flags, occupancy, arrivals and care. No hosted rules reader, live changes, real records or permission grants. Open decisions include restrictions, identity matching and approved agreements.
