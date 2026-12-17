# Checkpoint · 2026-12-17 02:39 UTC

Branch `feature-agreement-evidence` stacked on [PR #2](https://github.com/shlomoglik/hea-dogs-hotel/pull/2) and [PR #1](https://github.com/shlomoglik/hea-dogs-hotel/pull/1). Both bases ready, unmerged. Usage/reset unknown.

- Last fully verified `d3bd837300ba6e35a4378b65f2f233aca8ac3f47` · [green CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49960554668) · [synthetic screenshots](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49960554668/artifacts/17072274888). Node 22, Java 21. `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (15 passed), `npm run build`, `npm run build:demo` and `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` (18 passed in 2.1m).
- [A/B/C/D/E/H](ACCEPTANCE.md) pass for that revision, both languages on mobile and desktop. F implemented in `5b74a1e3ed9e8e9cc7c0b2d0e40e055d74ab9a37`. 17 unit tests and 4 focused emulator tests pass with [agreement evidence](docs/agreements.md). Next verify the expanded suite including stale drafts and confirm the new PR head and CI. Then G/I migration dry run, rollback rehearsal and cutover documentation.
- [Hosted Firebase rules](docs/firestore-access.md), owner policies, approved legal copy and real identity mapping remain unverified. No production changes or transfer.
