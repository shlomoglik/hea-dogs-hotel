# Kennel screen review · #66

These are unmodified Chromium captures of synthetic emulator sessions from the [kennel tests](../../tests/e2e/kennels.e2e.ts). Phone viewports are 390 × 844. Desktop viewports are 1360 × 920. Desktop lists use full-page capture. History dialogs use viewport capture.

| Workflow | Hebrew phone | Hebrew desktop | English phone | English desktop |
| --- | --- | --- | --- | --- |
| Manager editor | [RTL](kennel-editor-he-mobile.png) | [RTL](kennel-editor-he-desktop.png) | [LTR](kennel-editor-en-mobile.png) | [LTR](kennel-editor-en-desktop.png) |
| Inventory | [RTL](kennels-he-mobile.png) | [RTL](kennels-he-desktop.png) | [LTR](kennels-en-mobile.png) | [LTR](kennels-en-desktop.png) |
| Current placements | [RTL](kennel-board-he-mobile.png) | [RTL](kennel-board-he-desktop.png) | [LTR](kennel-board-en-mobile.png) | [LTR](kennel-board-en-desktop.png) |
| Stay history | [RTL](kennel-history-he-mobile.png) | [RTL](kennel-history-he-desktop.png) | [LTR](kennel-history-en-mobile.png) | [LTR](kennel-history-en-desktop.png) |

The [Hebrew mobile warning](kennel-override-he-mobile.png) shows a proposed second dog in a kennel with estimated capacity one. Staff must enter a reason and tick the confirmation box. The server rechecks the exact room and occupancy revisions when the user submits.

The [history scenario](../kennels.md#historical-evidence) uses two synthetic owners with equal local dog and stay IDs. Hazel moves out and back before Lime arrives. The room is renamed before Lime joins. Only the second visit to North 11 shows shared time. The archived room retains its historical label in the timeline.
