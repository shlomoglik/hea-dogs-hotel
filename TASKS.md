# Checkpoint · 2026-12-16 20:35 UTC

Branch `feature-bilingual-boarding` · [PR #1](https://github.com/shlomoglik/hea-dogs-hotel/pull/1) against master. Runtime reset unknown.

- Last exercised application and test revision `d5760d0e5a44403841ec54c78eb2de92568f366b`. Node 22 · `npm run build:demo` and `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` passed 7/7 from the root with Auth + Firestore on loopback. Includes two-dog drafts, account boundaries, decision races and 22 synthetic screenshots.
- [CI at 759c638](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/49898118764) passed `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (10 tests), `npm run build` and demo build. Browser stage in progress at checkpoint.
- A/B/C pass locally for this slice. D partial (dates and conflict checks), E partial (profiles, history and multiple dogs). F/G/I pending. H requires checks on this updated head. See [acceptance](ACCEPTANCE.md).
- Next verify updated locale display and final CI on PR #1, then branch from it for occupancy, restricted dates, arrivals, departures and care. [Setup](README.md) includes manual emulator review. No real data, live changes or permission grants. Owner decisions remain open on restrictions, identity matching and approved agreements.
