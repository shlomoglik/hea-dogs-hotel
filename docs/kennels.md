# Physical kennels · [#66](https://github.com/shlomoglik/hea-dogs-hotel/issues/66)

Open **Operations → Kennels** from the signed-in home page. Managers can also enter through **Settings → Kennels**. **Current placements** shows checked-in dogs. Open **Placement history** from a placed dog or expand a checked-in or completed booking in staff bookings. No deployment, seed data or migration is required for the local demo. Existing stays start without placement evidence. There is no backfill.

## Access and storage

All routes below are under `/api/admin/kennels`. The existing Pages API verifies bearer tokens and server roles. The Firestore client receives only the staff timestamp through [the existing marker policy](firestore-access.md). The default-deny rule covers every new collection. No customer or MCP path receives these records. Booking care, customer responses, dog profiles, advance reservations and calendar demand remain separate.

| Route | [Capability](permissions.md) | Contract |
| --- | --- | --- |
| GET / | deskRead | Read inventory in numeric-aware order, including archived rooms. |
| PATCH /update | manageKennels | Create, edit, archive or restore. Validate the exact revision for existing rooms. |
| GET /board | deskRead | Read one consistent snapshot of active rooms, current placements and checked-in stays. |
| POST /place | placeDogs | Place or move one dog. Replay only the identical command for that actor and request ID. |
| GET /history | deskRead | Read a stay by owner and booking ID. Return its intervals and factual overlaps without private notes, reasons or contact data. |

A generated document ID identifies each physical room. `kennels` holds its display label, S/M/L/XL size, positive integer estimate, archive flag and revision. `kennelLabels` reserves each normalized label atomically (NFKC, compact whitespace, case insensitive). Rename releases the previous claim. Archive retains the claim and requires an empty room. Restore preserves the ID. Every revision writes an audit snapshot, actor and server timestamp. No destructive delete.

## Actual occupancy and concurrency

1. Read non-archived `checked_in` bookings through the `invitations.status` collection-group index. Show each dog as placed, unassigned or blocked by another stay. Remaining estimated spaces are based on actual count. Staff choose the room manually. There is no size-based selection or compatibility advice.
2. Read the actor-scoped `placementCommands` receipt, stay, current pointer, target and occupancy generation in a transaction. Verify dog membership, booking revision and status. One `currentPlacements` document per owner/dog holds the booking and active interval ID. Compare that exact ID (or null for unassigned). Concurrent moves cannot both replace the same interval.
3. Recount the target and check its exact configuration revision and `kennelOccupancy` generation. Every arrival and departure advances the affected generation, even if the count later returns to the same value. Above capacity the owner requires a warning, explicit staff confirmation and nonblank reason. Verify the submitted count and capacity too. On conflict reopen the editor against a refreshed board and confirm again.
4. Write a `placementIntervals` record with owner, booking, dog and room IDs, dog name, label and size snapshots, actor, count, capacity, override evidence and server commit time. A move closes the prior interval once at the same commit instant. The existing `done` transaction closes and clears only pointers belonging to the checked-out stay, including multi-dog stays. Unassigned dogs need no invented entry.
5. Check-in, checkout, placement and inventory transactions publish the private bootstrap audience and timestamp together. Delegated access depends on the current deskRead grant. Re-read via authenticated API on marker changes, focus and reconnect. An open editor keeps its original revisions. The shared marker also refreshes staff review screens.

## Historical evidence

Use the historical label even after rename or archive. Intersect intervals only for different owner/dog identities in the same stable kennel. For half-open spans the intersection exists only when `max(startA, startB) < min(endA, endB)`. Bound open spans by the server read time. Compare UTC microseconds before formatting in Asia/Jerusalem. Touching endpoints, zero-duration spans and equal labels in unrelated rooms establish no shared time. A shared interval says nothing about suitability. No observations are inferred.

## Acceptance and operational limits

The [emulator checks](../tests/e2e/kennels.e2e.ts) cover role boundaries, direct record denial, normalized label races, empty and occupied archive, restore, check-in, competing assignments and moves, idempotent replay, stale occupancy and configuration, explicit overage evidence, two live staff views, multi-dog checkout, checkout races, reload and cross-owner history. [Interval tests](../src/lib/boarding/placementHistory.test.ts) check exact boundaries and identity. See [TASKS.md](../TASKS.md) for commands and evidence.

History currently reads all intervals for each distinct kennel used in the selected stay. Measure read volume and shared-marker contention before a large rollout. The demo cannot verify hosted index readiness. A future release must ensure the checked-in query index is ready and all checkout writers understand placements before enabling the board. Rolling back to an older checkout writer with active placements could orphan pointers. Keep placement writes disabled during such a rollback and reconcile active stays first.
