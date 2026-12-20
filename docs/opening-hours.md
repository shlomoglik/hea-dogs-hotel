# Manager opening hours

This part of [#8](https://github.com/shlomoglik/hea-dogs-hotel/issues/8) records and previews arrival and pickup hours. Booking requests, approvals, occupancy and the separate date restrictions continue to use their existing rules. No schedule is installed by default.

## Use the settings

1. Sign in as a manager (existing `admin` role). Open **Staff desk → Settings → Opening hours** or **ממשק צוות ← הגדרות ← שעות פעילות**.
2. Edit a weekday. Choose **Closed** or add one or more time windows for arrivals, pickups or both. Mark each window as regular or **By appointment only**. This label records a coordination requirement. It does not arrange an appointment or send a message.
3. Use 24-hour Israel time (`Asia/Jerusalem`). Enter four digits or `HH:mm`, or open the shared clock picker and apply a minute-precise time. The end must be later on the same day. Windows for the same activity can touch but cannot overlap, even if one needs an appointment. Independent arrival and pickup windows can overlap.
4. Check a date to see which hours apply. A saved exception replaces **all** weekly hours for that date, including on a normally closed day. Use it for shortened hours or a holiday closure. A clock change can make a weekly boundary missing or ambiguous. The preview flags that date and the editor rejects such boundaries on a dated rule.
5. **Use weekly hours** removes an exception. **Clear hours** returns a weekday to **Not configured**. A closed day remains distinct from a day with no configuration. Cancel or Escape leaves the saved rule untouched.

## Storage and concurrency

Only the manager endpoints `GET /api/admin/hours` and `PATCH /api/admin/hours/update` access these settings. Existing server authentication and role checks apply to both. The app never uses a direct Firestore client for settings.

Each document under `settings/openingHours/days` is keyed by a weekday code or a local ISO date. Its windows contain `start`, `end`, `handoff` and `kind`. An empty array means closed. Clearing writes a null value with a new revision, so a stale save cannot recreate a removed setting. A transaction checks the individual day’s revision and writes its new state plus a private audit entry. A conflict retains the manager’s unsaved inputs until they cancel or explicitly discard them and reload.

## Scope and checks

No customer picker or booking validation reads this schedule. Decisions about missing optional times, changes before approval, and how to arrange appointments belong to the booking work that follows. Existing stays are unchanged.

Run the [local emulator checks](../AGENTS.md) with synthetic fixtures. The schedule tests cover time boundaries and Jerusalem clock changes. The browser suite uses the root sign-in flow in both languages and verifies saved weekly hours, overrides, clearing, access and stale edits. Direct Firebase access and the unchanged booking path are also tested.
