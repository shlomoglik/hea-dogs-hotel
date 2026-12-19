# Booking dates and times · 2026-12-18 14:27 UTC

[PR #25](https://github.com/shlomoglik/hea-dogs-hotel/pull/25) · `feature-booking-date-time` on master `2aedd68702604d63805a1ef66086c81dc8cca0fa` after merged #22 and #23. [Interaction guide](docs/booking-date-time.md) · [Acceptance](ACCEPTANCE.md). Usage reset unknown.

**A–H pass with synthetic fixtures** · Verified `c965f2ff5cd45855fc5d38aa2cba3795e99da427` locally and in [Boarding checks](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50314549013). Node 22, Java 21 and `HEA_CHROMIUM=/usr/bin/chromium`. Ran `npm run migration:dry-run` (12 inputs, 6 eligible, 1 excluded, 5 exceptions, 0 writes), `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (41), `npm run build`, `npm run test:staging:offline` (3), `npm run build:demo` and `npm run test:emulator` (44).

**#11 booking only** · From `/`, checked Hebrew RTL and English LTR at 390 × 844 and 1360 × 920. Typed and selected times keep minute precision. Keyboard, touch, focus return, cancellation, field errors, locale switches and draft reload passed. Four baseline views captured on master. [CI evidence](https://github.com/shlomoglik/hea-dogs-hotel/actions/runs/50314549013/artifacts/17235018671) includes 24 booking images (including compact and rotated views) within 104 distinct screenshots, the revision and reconciliation summary.

**I partial** · [Recovery and release gates](docs/cutover.md). No physical phones, other engines, screen readers, hosted checks, real sources, approved terms, backup restore, deployment or cutover.

**Next** · Confirm the checkpoint head and CI in the PR before review. Keep #11 dropdowns and other forms separate from #8 hours. [#24](https://github.com/shlomoglik/hea-dogs-hotel/pull/24) remains an independent draft pending #9 owner decisions. #16 stays emulator-only. #18 research is in draft #19. Continue #13, #14, #15, #10, #12 and #17 as dependencies allow. #20 remains research only. No outbound messages.
