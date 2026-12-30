# Physical kennels · #66

## Inventory

Operations → Kennels for staff, also Settings → Kennels for managers. Authenticated Pages API reads for staff/admin, strict admin mutations only. No customer, MCP, raw client access or changes to booking care, calendar demand or dog profiles. Start empty. No migration, sample inventory or inferred past stays.

Each kennels/{id} has an opaque generated ID, display label, size S/M/L/XL, positive integer nominal capacity, archive flag and revision. Atomically claim a normalized label (NFKC, compact whitespace, case insensitive), release it on rename and reserve it while archived. Append actor, server timestamp and revision snapshot to private audit. Archive only when no current placements reference this ID. Restore the same ID. No delete. Existing default-deny rules cover all data. Publish only changedAt and the existing private reviewer audience atomically, then refetch via authenticated API on staff marker, focus and reconnect.

Acceptance on local demo only: manager creates, renames, archives and restores, staff sees natural order live without edit controls, customer denied. Race duplicate labels and stale revisions, reject malformed inputs and occupied archive. Check reload and both directions at phone and desktop sizes.

## Placement design · separate release gate

Staff board joins actual checked_in booking dogs to current placements by owner UID and stable dog ID, verifying booking ID. Show unassigned dogs and active compartments with actual count, nominal estimate and remaining nominal spaces. Keep unavailable or inconsistent data explicit. Never assign from dates, approval, dog size or inferred compatibility.

In one transaction read an actor-scoped command receipt (same payload replays, different payload conflicts), booking and dog membership, exact booking and placement revisions, source and target kennels and target occupancy generation. Maintain one current pointer per owner/dog plus a persistent generation even after removal. Serialize changes through each affected kennel generation. Reject stale, missing or archived targets. Above nominal capacity require a fresh warning, explicit staff confirmation and nonblank reason bound to that exact target generation and configuration. Record actor, server time, dog, booking, target count and capacity. Reconfirm after any change.

Open immutable interval with owner/dog/booking IDs, kennel ID, label and size snapshot, actor, reason and server commit time. Move closes once and opens at the same commit instant. On transition to done close every matching pointer in the booking transaction, including multi-dog stays, and invalidate the staff board. Never close another stay. Publish staff changes on check-in too. No retroactive intervals.

Staff-only stay history shows exact intervals and co-location by same kennel ID and positive half-open intersection [max(start), min(end)), bounded by server now for active intervals. Exclude self, touching boundaries and uncertain records. Show historical labels, even after rename. No compatibility conclusions or observations inferred. No sharing through customer responses or assistant tools.

Before release test concurrent placements, moves, checkout races, retries, archive races, stale confirmations, audit and zero-length boundaries, two live staff sessions, history across reload and customer isolation.
