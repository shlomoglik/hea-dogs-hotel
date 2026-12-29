# Local assistant tools for dogs and booking drafts

[Issue #16](https://github.com/shlomoglik/hea-dogs-hotel/issues/16) · [Compatibility research #18](https://github.com/shlomoglik/hea-dogs-hotel/issues/18) · [Architecture proposal #19](https://github.com/shlomoglik/hea-dogs-hotel/pull/19)

The [test harness](../tests/e2e/mcp.e2e.ts) starts a temporary server and a real MCP TypeScript SDK client. Normal Next.js startup exposes no MCP endpoint. This exercise uses a synthetic account-link service and two local Firebase emulators. It requires no provider credentials, network tunnel, cloud project or paid service.

## Reproduce

Use the [local prerequisites](../AGENTS.md) and install Chromium as described in the [README](../README.md). Stop other local demo servers first. From the repository root run

```sh
npm run build:demo
npm run test:mcp
```

The second command starts Auth on 127.0.0.1:9099, Firestore on 127.0.0.1:8180 and the HEA demo on 127.0.0.1:3300. It also runs in the full `npm run test:emulator` suite. The browser signs in at `/`, reopens the assisted draft from the bookings list, checks its exact link and follows that link independently. The dog tests open a profile created through MCP, reload after an MCP edit and save another edit through HEA. Inspect `.local/screenshots/{he,en}-{desktop,mobile}-assisted-draft.png` and `.local/screenshots/{he,en}-mcp-dog-profile.png`. All data and agreement copies are synthetic. See [MCP Inspector setup, compatibility and local connection settings](mcp-inspector.md).

## Capabilities

| Scope | Tool | Result |
| --- | --- | --- |
| `bookings:read` | `booking_status` | Own booking ID, current status, revision and authenticated HEA link |
| `bookings:discover` | `find_my_bookings` | Non-archived booking summaries in the customer's workspace |
| `handoffs:read` | `suggest_handoff` | Regular handoff time ideas and sanitized configured windows in Asia/Jerusalem |
| `dogs:read` | `list_my_dogs` | Own dog IDs and names only |
| `dogs:profile:read` | `get_my_dog_profile` | One owned dog's revision, name, breed label and selection, gender, structured age evidence, and signed-in HEA link |
| `drafts:create` | `create_booking_draft` | One saved draft ID and link. No status read on retry without read scope |
| `drafts:update` | `update_booking_draft` | Saved draft ID, committed revision and authenticated HEA link |
| `dogs:create` | `create_dog` | One saved dog ID and its initial revision |
| `dogs:update` | `update_dog` | An owned dog ID and the revision committed by that operation |

A trusted HEA test harness supplies a verified synthetic customer identity and explicit connection consent to the [link service](../scripts/mcp/grants.ts) in process. The MCP endpoint accepts a separate, random, short-lived bearer grant. It never accepts a Firebase token. Grants are held by digest, bound to the fixture issuer, client, resource, scopes and account, rechecked against current account status, revocable and discarded on shutdown. The fixture client is fixed at issue time. There is no HTTP grant endpoint. This demonstrates resource-side checks only.

The [server](../scripts/mcp/emulator.ts) is opt-in and requires both local emulators with the exact demo project. It binds a random loopback port, validates Host and Origin, limits bodies to 64 KiB and supports stateless Streamable HTTP POST with JSON responses. GET returns 405. The SDK pair is pinned to 1.32.2 for the [2025-11-25 transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The handshake test asserts the negotiated version. A successful SDK negotiation says nothing about an external client's onboarding, discovery or authorization.

HEA and the adapter call [the same commands](../src/lib/api/customerBookings.ts). The server chooses the workspace from the authenticated actor, reads saved contact details, checks every selected dog and validates Israeli dates and times. Drafts use the existing HEA rule that date restrictions and any required agreement are enforced when submitting. The assistant can never supply an owner, contact, status or acknowledgement. Connection consent cannot establish agreement evidence. Only an interactive submission in HEA can do so. A draft stays out of staff review.

For one intent, reuse an `idempotencyKey` of 8–128 letters, digits, underscores or hyphens. A receipt keyed by client and key in the customer's workspace is committed atomically with the draft. It stores a fingerprint and the booking ID. Matching retries return the same link, even after the customer submits, without changing the stay. Reusing a key with different input returns `conflict`. A different customer has a separate namespace. There is no time-based eviction in this disposable harness.

A draft edit requires the separate `drafts:update` grant, the booking ID, last known revision, a retry key and a nonempty `changes` object. Only dates, handoff times, dog IDs and notes are accepted. Omitted fields and dog snapshots stay as saved. Use an empty string to explicitly clear an optional time or notes. The same stay and ownership validation is used by the HEA editor. Opening-hours restrictions remain enforced by the existing submission flow.

Draft edits have their own receipt namespace. Reuse the same key with the same patch for a retry. The receipt and edit commit together. While the booking stays an editable draft, a matching retry returns the original committed revision and link without touching the record, even if HEA has saved another edit since. A stale new edit or reused key with different input conflicts. Archived and submitted bookings reject edits, including replays. An accepted edit updates only the customer refresh marker. Denied edits publish no marker, email or notification job.

Both adapters call the same [dog commands](../src/lib/api/customerDogs.ts) and owner-scoped transaction. Dog creation accepts one name, gender, breed label and selection, and structured age declaration. Use a matching localized catalog label and ID, or explicit manual origin. Manual entries use HEA’s existing private suggestion rules. An update requires the dog ID and last known revision, with one or more supported fields. A breed change requires both label and selection. An omitted age or breed stays exactly as saved. The server supplies the Jerusalem anchor date for an explicit reported age. Care, photos and legacy age text remain editable through their existing HEA workflows.

Use a UUID `idempotencyKey` for each dog write and reuse it for retries of that intent. A matching receipt returns the original mutation result even after a subsequent edit. An update with an old revision and a new key conflicts. The read-only dog list still returns IDs and names; take the revision from a successful dog write or the existing authenticated HEA response. Receipts are private and scoped to the account and operation.

The audit sink receives a timestamp, actor, client, allowlisted action and outcome. Booking audit uses its existing target and revision; dog writes leave those fields empty. Unknown tool names, denied targets, tokens, contact information, notes, dog names and payloads are excluded. The tests capture events in memory. No external log service is configured.

## What remains gated

No external account linking, hosted OAuth authorization server, VS Code or ChatGPT integration, public URL, deployed transport, or live consent flow has been verified. A separate review must confirm client interoperability, authorization, identity verification, revocation, transport versions, grants and audit retention before exposing any endpoint. Real first-time customers must register, verify their contact and approve the connection in HEA. Booking submission, signing, dog deletion, staff actions, outbound messages and payments stay outside this adapter.

## Planning a stay

Request new consent for `bookings:discover` and `handoffs:read`. Existing permissions remain exactly as granted. For discovery, pass optional inclusive `from` and `through` **arrival dates**, a booking `status` and a result `limit` from 1 to 20. Results run newest arrival first. If `next` is present, send it as `after` with the same filters. The bounded scan can return a sparse or empty page with a continuation. Each summary includes only the date/time, status, revision, booking ID and its signed-in HEA link.

Call `suggest_handoff` for `arrival` or `pickup`. Supply the preferred local `date` and optional earliest `time`, then the `opposite` endpoint if known. The tool uses the existing booking picker algorithm and valid dated overrides. It searches up to fourteen days for a regular slot, skips unconfigured and closed days, and returns appointment windows as context for coordination. When the opposite endpoint is supplied, the service also checks the resulting chronological stay and applies the regular submission date restrictions and handoff rules. Paired input dates can be at most 366 days apart. Without an opposite endpoint the result covers opening hours only. `capacityChecked` is always false. The result never reserves capacity or a time.

For a complete draft, first find the booking or locate the owner's dogs, then make the handoff requests and call the separately authorized draft create/update tools. The exact booking link opens the draft in HEA. Terms and submission remain in HEA.

For the modern client smoke check, the temporary official Inspector package was pinned with `npm install --prefix "$trial_dir" --cache "$trial_dir/cache" --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.21.0`. A private loopback probe used a fresh synthetic identity and a grant for just the two new scopes. It ran the package's `mcp-inspector --cli "$resource" --transport http` with `--method tools/list` and then `--method tools/call --tool-name` for each operation, supplying the disposable Authorization header in the child process. Inspector found exactly the two permitted tools, returned the empty synthetic account's booking list and a handoff result, hid the out-of-scope `booking_status` tool, and surfaced the server's invalid-date rejection for `find_my_bookings`. The negotiated wire version was `2025-11-25`. The package and cache were removed. Hosted OAuth and later wire versions remain unverified.

Verified implementation `7b8e96e6accf3b996fd2648f2e49bbcd85f32e3f` passed `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (178), `npm run build:demo`, and `npm run test:mcp` (19 with system Chromium and Inspector CLI 1.0.10). A separate fresh Auth/Firestore emulator run of `playwright test next-handoff.e2e.ts` passed both Hebrew mobile and English desktop. The agent journey compared the suggestion against the browser picker and reopened the saved draft through its exact authenticated link. The full browser suite was outside this verification run.

## Reading a dog before editing

Use `list_my_dogs` to find the dog's ID. Then call `get_my_dog_profile` with `{ "dogId": "…" }` under separately approved `dogs:profile:read` consent. Pass its `revision` with the intended change and a fresh UUID to `update_dog`. Use the same UUID and request for retries. On a revision conflict, re-read the profile and review the change against the latest version.

The edit projection includes only ID and revision, name, breed label, existing structured breed selection, gender, structured age evidence and an authenticated HEA link. A null structured field means it is unavailable. Legacy free-text age stays in HEA. To correct age, send a new `ageDeclaration` using the existing date, month or reported-age schema. The server supplies the observation date. Omitting age or breed preserves the existing values, including legacy data. Manual breed changes still follow the shared validation and suggestion rules.

The ordinary HEA form also validates free-text physical descriptions and care instructions. Appearance and care remain in the existing HEA form. The MCP permission excludes those fields, health data, photos and private notes. A successful read records the dog ID and revision for audit. The audit excludes profile contents, tokens and retry keys.

The official Inspector `2.21.0` check used a temporary install outside the repo with `npm install --prefix "$trial_dir" --cache "$trial_dir/cache" --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.21.0`. A loopback fixture authorized only `dogs:profile:read`, `dogs:create` and `dogs:update`. The probe invoked `mcp-inspector --cli "$resource" --transport http --method tools/list` followed by `--method tools/call --tool-name` for each tool, with request fields passed via `--tool-arg`. It kept the disposable Authorization header in the subprocess invocation. Discovery, creation, retrieval, update, an idempotent retry, stale revision rejection and missing-dog rejection passed on wire version `2025-11-25`. The fixture account, data and temporary install were cleaned up.

Implementation `afb4bd2f8a6aec75dc9a015399a412b4316364a3` passed `npm run build:demo` and the 178-test unit suite. Test revision `c59b1aa89ab842c317958cb34ccf4e4afbc26e02` changes only browser coverage and passed `npm run type-check`, `npm run lint` and `npm run test:mcp` with 21 passing on system Chromium and Inspector CLI 1.0.10. The first run had two care-field locator failures. A stable textarea selector and direct breed and age checks verified the saved UI values in the focused repeat and full MCP rerun. Synthetic captures are `.local/screenshots/he-mcp-existing-dog.png` and `.local/screenshots/en-mcp-existing-dog.png`.

An isolated Auth, Firestore and Storage run using `playwright test dog-age.e2e.ts breed-suggestions.e2e.ts` passed all six cases. The full unrelated browser suite, hosted OAuth and newer MCP protocol versions remain outside this verification.
