# Synthetic migration rehearsal · 2026-12-17 18:22 UTC

`feature-migration-rehearsal-master` from `master` at `814ce0fbdfb167e2e9615c95b86a40d0b8375468` after [#7](https://github.com/shlomoglik/hea-dogs-hotel/pull/7). Only the six commits in [#4](https://github.com/shlomoglik/hea-dogs-hotel/pull/4)’s `6361c22..fb04c21` replayed. #3 and #4 unchanged. No replacement PR yet. Reset time unknown.

**G partial** · `npm run migration:dry-run` passed on the code in `a5fa382` with 12 synthetic inputs, 6 eligible, 1 excluded, 5 exceptions and zero writes. A–F and H previously passed on [#7](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50119027234), candidate verification pending. I remains partial. [Mapping](docs/migration.md) · [release gates](docs/cutover.md).

**Next** · Align screenshot checks with #7 and run both languages on desktop and mobile for history. Verify the guarded apply, repeat and rollback in disposable emulators, then run all AGENTS.md checks plus `npm run test:staging:offline` and publish the verified replacement against master. No live workbook, real imports, hosted services or deployment.
