# Application access · #67

## Enforcement inventory

All authenticated Pages API routes enter [endpoint](../src/lib/api/endpoint.ts). It verifies the Firebase ID token with revocation checks against the validated server project and resolves access anew via [access](../src/lib/api/access.ts). Server-only bootstrap UIDs come from one runtime list per environment. No browser input, Auth profile, email, token claim or stored capability can add administrators. Only a bootstrap administrator can call admin/check and admin/access (GET directory, POST search and change). Bootstrap recovery does not read the actor's grant. Keep at least one approved recovery identity privately verified.

The shared [capability catalog](../src/lib/boarding/access.ts) defines the exact positive grants. A missing grant or empty array leaves only owner access. No wildcard or inherited roles. Unknown keys, duplicates and missing prerequisites are invalid. Malformed or unavailable stored grants cause a generic failure. Only an administrator can replace a complete set for a different registered non-admin UID. Revocation saves an empty array and increments the revision, preserving the user and business history. Disabled accounts may be cleared only. Never recycle UIDs.

| Key | Operations and disclosure | Requires |
| --- | --- | --- |
| Signed in | Own profile, dogs, private photos, own bookings and drafts, safe scheduling projections, offered agreement and own accepted text. All customer writes retain UID, ownership, policy and transition checks. | Verified account |
| deskRead | Staff overview, booking queue and watch, kennel inventory, occupancy and co-housing history, daily care, calendar, restrictions read, dog and customer directory, history, private notes read, recorded agreement by owner ID, reports derived from those rows. No separate export endpoint. | — |
| placeDogs | Place and move checked-in dogs including confirmed over-capacity exceptions | deskRead |
| manageKennels | Create, edit, archive and restore kennel inventory | deskRead |
| bookingDecide | Approve or decline pending requests | deskRead |
| stayCare | Check in or out and append private notes | deskRead |
| notifyReview | Own opt-in, simulated delivery and receipt-bound booking link in the local emulator only | deskRead |
| manageRestrictions | Edit restrictions with revision checks | deskRead |
| manageHours | View and edit opening hours and exceptions | — |
| manageBreeds | Review breed suggestions | — |
| termsRead | Summary, private editor, active and draft copy, recent audit | — |
| termsEdit | Save a named draft | termsRead |
| termsPublish | Activate the reviewed, saved copy | termsRead |
| termsPolicy | Explicitly require or relax acknowledgement | termsRead |

The Staff preset selects deskRead, bookingDecide and stayCare. Editor and Publisher each select termsRead plus their single action. Presets replace the selection. Removing a prerequisite deselects its dependents. A role label of staff means desk access for existing UI compatibility. Other delegates have their ordinary account and a Settings link. Customer routes never infer staff authority from being in Settings. The #73 loopback MCP adapter rechecks the identity and rejects privileged accounts on each use, including settings-only delegates. The verifiedCustomer API guard requires both customer role and an explicitly verified email in the revocation-checked token. Connection, handoff and OIDC interactions additionally check the active synthetic Auth profile, zero delegated capabilities and local-only service flags. A temporary grant blocks MCP use while held. Revoke the separate assistant connection to invalidate it permanently, as restoring ordinary access leaves any unexpired, unrevoked customer consent intact. OIDC issuer, client, scopes, audience, consent and expiry remain independent. No tool can acknowledge terms, administer permissions or decide a booking. No changes to email transport, private image IAM, deployment automation or offline migration privileges.

## Review and revocation

Use Settings → Users & permissions. Auth pages contain up to 25 accounts. Search name or part of an email across pages with Next users, or use an exact email for a direct lookup. Only UID, display name, email, status, supported-ID flag, derived access and revision reach the admin screen. No customer records are loaded by this endpoint. Check the actual registered identity, preview current and proposed access, then save. Reopen after a conflict and review again. To restore customer access choose Customer access only. To reverse a change, review and apply the earlier set against the latest revision. Never restore a database snapshot to roll back a grant.

The private applicationGrants/{uid} and audit/{revision} subdocument commit together. A successful change records actor, target, server time, before/after, action and outcome. No-op saves do not write. No direct client read or write to either collection. No access cache. A request authorized before a change may finish, including a transaction retry. Subsequent requests see committed grants without new tokens. Navigation refreshes on focus or reload. Previously delivered data cannot be recalled. Rules depend directly on the private grant for delegated review timestamps, so revocation also invalidates open watches. The server refreshes bootstrap membership before watches and with each review marker. After bootstrap rotation drain old processes, restart, reconcile through an authorized watch, and verify removed identities before resuming traffic. Clear any earlier delegated grants before adding a bootstrap UID, as bootstrap precedence leaves prior data intact. Notification delivery rechecks grants within the inbox transaction, and access to even an old receipt requires current permission.

## Migration review only

No automatic importer or startup migration. Run `npm test -- --runInBand scripts/access-plan.test.ts` for the [pure dry run](../scripts/access-plan.ts). Its synthetic matrix covers each environment separately. It reads no env values or services and writes nothing.

1. Before rollout, inventory the one approved project, registered UIDs, protected admins, any existing grant revisions including revocations, and prior approved lists privately. Map STAFF_UIDS or HEA_STAGING_STAFF_UIDS to Staff candidates only in their original project. HEA_DEMO_TERMS_PUBLISHER_UIDS is demo-only. An interim TERMS_PUBLISHER_UIDS is only a candidate for its explicitly confirmed source. Never infer a grant from email or business records.
2. Reject cross-project input. Deduplicate, quarantine unmatched UIDs, exclude protected admins and skip all recorded assignments, including empty tombstones. Publisher proposals include read and publish only. Require separate owner decisions for editing and policy. Compare each old administrator's now broader agreement access with owner intent before enabling the new server. Remove unintended bootstrap assignments through configuration first.
3. Review candidates with the owner. After separate approval and rules verification, apply each approved set through Settings only if still unassigned at revision zero. Compare UID, effective capabilities and audit, then independently exercise allowed and denied actions. Stop on drift. Retire old variables. They provide no fallback. Do not roll back to a server that honors legacy lists or a ruleset that reads stale reviewer rosters.
4. Before release verify IAM, backups, rules, revocation and synthetic recovery as in [Staging](staging.md). Pause conflicting traffic during the rules/application transition. Rehearse a compatible rollback without changing immutable versions or acknowledgement evidence.

## Integration boundaries

The reconciliation includes master 18dfd64 through #72 and #77. Day care and overnight bookings use the same decision and care permissions. The operations provider retains its selected day, actual and planned occupancy. Historical rows keep placement history and never expose decision or note actions. The #74 demo preference uses notifyReview on both GET and PATCH and stays hidden outside Demo.

The Staff preset and migration proposals do not automatically include either kennel mutation. Grant them explicitly after review. The disposable demo desk fixture includes placeDogs for the placement walkthrough. Checkout still requires stayCare and closes all open placements atomically even without placeDogs. Follow the [kennel rollback precautions](kennels.md) to avoid orphaning active intervals.

Invitations and delivery are deferred pending provider, IAM and delivery approval. A follow-up should bind short-lived single-use hashed credentials to verified same-project email and UID on explicit acceptance, recheck revocation/expiry transactionally, rate-limit retries, audit all lifecycle changes and prohibit administrator invitations. No invitation permission is required here.
