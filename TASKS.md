# Synthetic migration rehearsal · 2026-12-17 18:20 UTC

`feature-migration-rehearsal-master` starts from verified `origin/master` at `814ce0fbdfb167e2e9615c95b86a40d0b8375468` after [#7](https://github.com/shlomoglik/hea-dogs-hotel/pull/7). No replacement PR yet. Weekly reset time unknown.

**Previous evidence** · A–F and H passed on [#7’s head](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50119027234), `ee1063a95ec086bc4d0229b1fec7a40cd1ff9fe6`. **G pending** on this branch. **I partial** · [Staging gates](docs/staging.md) remain in force. No source, live data or hosted access.

**Resume** · Read `git status --short --branch` and `git log --oneline origin/master..HEAD`. Continue only the remaining commits in [#4](https://github.com/shlomoglik/hea-dogs-hotel/pull/4)’s `6361c22..fb04c21` range in order, `8c986ef cfd05bd 7ea8001 084e45b 4aea805 fb04c21`. Keep #3 and #4 unchanged. Preserve current staff care loading, archived-stay guards, agreement evidence and offline Staging CI. Next run `npm run migration:dry-run`, then AGENTS.md checks including both locales and isolated emulator rollback. Publish a separate PR only after verification.
