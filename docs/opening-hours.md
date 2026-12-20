# Manager opening hours

This part of [#8](https://github.com/shlomoglik/hea-dogs-hotel/issues/8) records and previews arrival and pickup hours. Booking submission and approval check clear reception-hour conflicts alongside the existing stay rules. No schedule is installed by default.

## Use the settings

1. Sign in as a manager (existing `admin` role). Open **Staff desk → Settings → Opening hours** or **ממשק צוות ← הגדרות ← שעות פעילות**.
2. Edit a weekday. Choose **Closed** or add one or more time windows for arrivals, pickups or both. Mark each window as regular or **By appointment only**. This label records a coordination requirement. It does not arrange an appointment or send a message.
3. Use 24-hour Israel time (`Asia/Jerusalem`). Enter four digits or `HH:mm`, or open the shared clock picker and apply a minute-precise time. The end must be later on the same day. Windows for the same activity can touch but cannot overlap, even if one needs an appointment. Independent arrival and pickup windows can overlap.
4. Check a date to see which hours apply. A saved exception replaces **all** weekly hours for that date, including on a normally closed day. Use it for shortened hours or a holiday closure. A clock change can make a weekly boundary missing or ambiguous. The preview flags that date and the editor rejects such boundaries on a dated rule.
5. **Use weekly hours** removes an exception. **Clear hours** returns a weekday to **Not configured**. A closed day remains distinct from a day with no configuration. Cancel or Escape leaves the saved rule untouched.

## Storage and concurrency

Only the manager endpoints `GET /api/admin/hours` and `PATCH /api/admin/hours/update` expose schedule settings to the authorized editor. Booking transactions read private rule documents on the server. The app never uses a direct Firestore client for settings.

Each document under `settings/openingHours/days` is keyed by a weekday code or a local ISO date. Its windows contain `start`, `end`, `handoff` and `kind`. An empty array means closed. Clearing writes a null value with a new revision, so a stale save cannot recreate a removed setting. A transaction checks the individual day’s revision and writes its new state plus a private audit entry. A conflict retains the manager’s unsaved inputs until they cancel or explicitly discard them and reload.

## Booking enforcement

Creating a request, submitting a draft and approving a pending request read the current schedule inside their existing Firestore transaction. They read only the arrival and pickup dates and their corresponding weekdays, including missing override documents. An explicit dated rule takes precedence. A closure on an interior day has no effect on handoffs. Existing date restrictions still apply to the stay.

A closed endpoint or a time clearly outside its applicable windows returns a localized arrival or pickup error. A configured day with windows only for the other activity is outside hours for that endpoint. If a valid window exists for the activity, leaving its time blank remains allowed under the existing stay validation. Unconfigured dates and ambiguous closing boundaries remain allowed. A clock change or malformed stored rule that prevents a clear decision leaves the affected endpoint for review. The other endpoint is still checked.

An appointment-only window may be submitted or approved. The decision itself provides no evidence that an appointment has been coordinated. When hours change before approval, a pending request at a now-blocked time stays pending and staff see which endpoint needs review. Saving a draft and reading or managing an already approved stay apply their existing rules.

## Customer booking picker

The signed-in booking form requests one month and one handoff at a time through `GET /api/handoff-availability`. The response is limited to applicable hours or status codes for the requested dates. It contains no booking or occupancy data, private audit fields, notes or revisions. Manager settings stay behind the existing admin endpoints.

Dates with a clear closure or no window for the chosen activity are crossed out and unavailable in that date picker. Selecting an available date shows its regular and appointment-only windows. The clock lists those windows and prevents applying a clearly outside-hour time. Exact closing times that still need policy remain selectable with a staff-review note. An unconfigured or unclear day remains selectable. Empty times remain optional under the current validation, and an interior closure does not constrain the duration of a stay.

Availability is an advisory view of current configuration, with no slot reservation or appointment confirmation. Manually typed values and drafts keep their existing behavior. Submission and approval continue to check the current rules in their transactions. If the preview cannot load, staff still check the current hours through the existing server path. The **Find next regular time** action searches up to 14 Jerusalem civil days starting at the selected date, or the displayed month when no date is selected. It uses only known regular windows and preserves the ordering of the other handoff, including same-day time order. Appointment-only time, closures, unconfigured days and ambiguous times cannot yield a suggestion. A suggestion fills both date and time only after the customer chooses to use it. Booking restrictions, occupancy and final approval stay separate.

## Checks

Run the [local emulator checks](../AGENTS.md) with synthetic fixtures. The schedule tests cover time boundaries and Jerusalem clock changes. The browser suite uses the root sign-in flow in both languages and verifies saved weekly hours, overrides, clearing, access and stale edits. The [handoff integration tests](../tests/e2e/hours-access.e2e.ts) cover failed submissions and approvals, staff authorization, unchanged booking audit and notification state after denial, and the localized staff approval errors.
