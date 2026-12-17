# Checkpoint · 2026-12-17 02:17 UTC

Branch `feature-staff-operations` stacked on [PR #1](https://github.com/shlomoglik/hea-dogs-hotel/pull/1) which is ready for review. Runtime usage/reset unknown.

- Last verified SHA `ae0bfb9c8263961900bc1a2e3d8f432fa47b5aea` · [green CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49899883308) and [22 synthetic screenshots](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49899883308/artifacts/17044753791). Clean rerun after resumption with Node 22, Java 21. `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (10 passed), `npm run build`, `npm run build:demo`, `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` (8 passed in 52.2s).
- A/B/C/H pass for PR #1. Both languages and phone/desktop pass from the root, including approval, account isolation and 45 direct Firestore denials. See [access audit](docs/firestore-access.md) and [acceptance](ACCEPTANCE.md). AGENTS.md in f6653e9 and 9374470, rules tests in bb4487a.
- D/E partial, F/G/I pending. Next wire the restrictions in `a33e1cd` into staff calendar, daily care and dashboard and exercise them on this branch. Hosted Firebase rules unverified, owner policies and approved agreement text pending. No deployment, data transfer or live change.
