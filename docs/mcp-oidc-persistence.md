# Persistent local issuer state

HEA is continuing with the pinned `oidc-provider` library for the OAuth protocol. The Firestore adapter is an opt-in emulator-only slice. It has no HEA route, no hosted issuer settings, and no new runtime package dependency. Storage is scoped to a caller-supplied `local-…` namespace within the fixed demo project. The adapter requires both loopback Firebase emulator addresses. The repository Firestore rules already deny direct access to its collections. The Admin SDK writes issuer state from the server. [Library adapter contract](https://github.com/panva/node-oidc-provider/blob/v9.16.4/docs/README.md#adapter) · [Existing rules](../firestore.rules)

## State and revocation

- A document key is derived from the model name and library identifier. Opaque state and binding identifiers stay out of the document path and test logging. Stored payloads are still sensitive. Access to a backing database or its backups must be restricted separately.
- Lookups require the stored expiration to be in the future and check both grant existence and the revocation marker for state linked to a grant. The stored deadline is the earlier of the library payload expiry and the requested retention. The adapter does not rely on background deletion. Grant-less models such as sessions and replay records use their own deadline.
- Transactions reject consumption of missing, expired, already consumed or revoked records. A stale upsert preserves the consumed marker. Replay-detection writes use a transactional insert-if-absent check for unexpired entries. The exceptions are deliberate because `oidc-provider` does not check the return value of `consume`.
- A grant revocation writes a durable barrier before deleting documents in batches filtered by the grant key. Dependent reads and writes check that barrier in their own transactions. A partial cleanup can be retried without granting access. All grant siblings are invalidated by design. The fixture sets `revokeGrantPolicy: () => true` to match that behavior. The emulator experiment retains barrier records indefinitely. [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions) · [Library revocation implementation](https://github.com/panva/node-oidc-provider/blob/v9.16.4/lib/helpers/revoke.js)

Firestore serializes the adapter's individual transactions. The entire HTTP token exchange spans multiple transactions. An operation already admitted before revocation cannot be undone by the marker. Future tool requests must check live issuer state and live HEA consent. Firestore TTL can help reclaim expired state later. It is asynchronous, and enabling it would require a separate retention and index review. Grant barriers cannot expire on the same schedule as token documents without a policy covering stale requests and restored backups. [Firestore transaction isolation](https://firebase.google.com/docs/firestore/transaction-data-contention) · [Firestore TTL](https://firebase.google.com/docs/firestore/ttl)

## Reproduce the local test

Use Node with Playwright Chromium, the local Firebase emulator dependencies, and a private install of the pinned reference package. The proof uses the documented demo runner with Auth and Firestore only.

```sh
trial_dir="$(mktemp -d)"
npm --cache "$trial_dir/cache" install --prefix "$trial_dir" \
  --ignore-scripts --no-audit --no-fund --save-exact oidc-provider@9.16.4
npm run build:demo
HEA_LOCAL_MCP_OAUTH_PROOF=1 HEA_LOCAL_OIDC_PERSISTENCE=1 \
  HEA_TEST_OIDC_PROVIDER="$trial_dir/node_modules/oidc-provider/lib/index.js" \
  npm run test:mcp:oauth:persistence
```

The fixture signs two synthetic users into HEA in a real browser and reads each user's explicit `dogs:read` approval from the authenticated HEA endpoint. It then seeds grant and authorization-code objects through the library across a private parent-child channel. It starts and stops real loopback issuer processes against the same namespace and uses the actual OAuth token, introspection and revocation HTTP endpoints. This proves persistent issuer state and the existing HEA consent step. The browser's authorization request, issuer login challenge, and consent callback are yet to be connected. No issuer HTTP route in the fixture can grant consent.

The fixture checks authorization code exchange after a restart, wrong-client rejection, narrow subject, client, resource and scope claims, an isolated namespace, storage expiry without deletion, grant invalidation and sibling cleanup after code replay, and token revocation after another restart. It also tests concurrent consumption and replay detection, expiry of alternate lookup results, and direct browser-account read/write denial under the repository's Firestore rules. It uses opaque access tokens. Stable key rotation, signed tokens, external client callback behavior with this adapter, and a hosted deployment remain unverified.

At `2a43f41e82646cb3160caca2efc7da5849bf55a9`, `npm run type-check`, `npm run lint` and `npm run test:mcp:oauth:persistence` passed. The final test took 34.2 seconds including Playwright startup and verified that exchanging a code for a different configured resource returned `invalid_target`. With the test opt-ins unset, the command refused startup. At `bbbe89b56974e6986ee661dac8c986fe50a3b107`, the same implementation passed `npm run build:demo`, the restart suite and the separate `npm run test:mcp:oauth` SDK regression, using system Chromium.

## Identity bridge and Staging gates

The next local bridge should bind a verified Firebase UID to the issuer's subject after normal HEA sign-in. Reuse the existing UID and profile. Couple the issuer's grant ID and verified subject to the exact HEA consent record, client, resource and selected scope intersection. Recheck both user and consent before finishing issuer interaction and when admitting MCP calls. Decline mismatched, stale, revoked or already claimed interactions. A profile lookup or equal email alone grants no access.

Before a hosted trial, approve the ingress and a separate service identity and database boundary, retention, index exclusions for opaque payloads, secrets and backup handling, and project and namespace isolation. Use stable issuer and cookie keys from an approved secret store. Define a signing-key rotation and JWKS transition policy for flows involving signed artifacts. The payload adapter does not store issuer configuration, keys, or secrets for hosted client authentication. Verify client callbacks over real HTTPS, cross-account access checks, resource and scope binding, denial on issuer failures, and restore procedures that preserve revocation. [Staging readiness and owner approvals](mcp-staging-readiness.md)
