# Synthetic migration rehearsal · 2026-12-18 09:13 UTC

[PR #22](https://github.com/shlomoglik/hea-dogs-hotel/pull/22) on `feature-migration-rehearsal-master` from master `814ce0fbdfb167e2e9615c95b86a40d0b8375468` after #7. Replayed only #4’s six migration commits in `6361c22..fb04c21`. #3 and #4 remain unchanged. Reset time unknown.

**A–H pass on synthetic fixtures** · Verified `6fb6de2b71718accd6bdce64825e37954b3255ce` locally with Node 22, Java 21 and `HEA_CHROMIUM=/usr/bin/chromium` and in [CI](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50263237722). `npm run migration:dry-run`, `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (38), `npm run build`, `npm run test:staging:offline` (3), `npm run build:demo` and `npm run test:emulator` (34). The migration test also passed through `npm run dev:demo`. [Evidence](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50263237722/artifacts/17211951389) includes the revision, reconciliation and 76 synthetic screenshots including Hebrew and English history on phone and desktop.

**G** · Dry run wrote nothing. Current 5 → 3 eligible, 0 excluded, 2 exceptions. Historical 7 → 3 eligible, 1 excluded, 3 exceptions. The emulator created 18 documents, replay wrote 0, rollback removed 18, repeat removed 0. A changed receipt, a changed record or a new child stopped removal. The unrelated stay survived. [Mapping](docs/migration.md) · [coverage](ACCEPTANCE.md).

**I partial** · [Recovery and release gates](docs/cutover.md). No real source parity, identity bindings, hosted Firebase checks, backup restore, production import, deployment or cutover. Keep those gated.

**Next** · Check the exact checkpoint head and its CI in #22 before review. #18 research is complete and #19 holds draft recommendations. Continue #16 in its own emulator branch. Then #9, #11, #8, #13, #14, #15, #10, #12 and #17 as dependencies allow. #20 is separate research only, with no WhatsApp implementation or messages.
