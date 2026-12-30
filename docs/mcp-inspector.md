# Local MCP client compatibility

The HEA MCP adapter is an opt-in prototype bound to `127.0.0.1`. It uses synthetic Firebase Auth and Firestore and accepts an in-memory, scoped HEA grant. The draft response contains an ordinary link to the authenticated HEA booking summary. A user's assent to boarding terms and booking submission still happen inside HEA.

| Client or layer | Transport and authorization | Scope of evidence |
| --- | --- | --- |
| Official MCP Inspector CLI | Streamable HTTP to the ephemeral `/mcp` endpoint, with a synthetic grant as the Bearer header | The local compatibility test exercises the separately installed CLI process. |
| VS Code | Official `mcp.json` configuration describes `type: "http"`, `url`, and optional `headers`. VS Code also documents remote OAuth. | Configuration reviewed. The VS Code client was unavailable in this workspace. [VS Code reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) |
| ChatGPT | OpenAI documents full custom MCP in developer mode on ChatGPT web for Business and Enterprise/Edu, with workspace controls. Eligibility and support can differ for other MCP features. | Documentation only. HEA's loopback harness is local, and this check establishes no Plus entitlement or live connection. [OpenAI plan and workspace guidance](https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta) |
| Firebase Auth | HEA verifies the Firebase ID token when establishing the local link and binds the grant to the resulting UID. The harness checks current account eligibility. | Emulator only. The Firebase ID token is neither accepted as the MCP access token nor forwarded to the client. [Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) |

The [MCP lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) negotiates the protocol version during `initialize`; subsequent Streamable HTTP requests carry `MCP-Protocol-Version`. The local server uses one endpoint with stateless JSON responses and returns 405 for the optional GET stream. See the [2025-11-25 Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The newer 2026-07-28 protocol carries version and client capabilities in per-request metadata. That wire format remains outside this test. [Current Streamable HTTP specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

A protected hosted MCP endpoint would need OAuth support, including protected-resource metadata discovery via the `WWW-Authenticate` challenge or the well-known URL, authorization-server metadata or OpenID Connect discovery, authorization code with PKCE, and validation of the granted scopes and intended resource. The default loopback endpoint returns a simple Bearer challenge. The separately opted-in SDK test exercises discovery and OAuth code exchange with a local reference issuer. See the [local proof and limits](mcp-local-oauth.md). See the [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

The local connection prototype below exercises the grant lifecycle before any selection of a hosted OAuth issuer.

## Reproduce the independent CLI check

Use the [local setup](../AGENTS.md) from the repository root. Install the [standalone Inspector CLI](https://www.npmjs.com/package/@modelcontextprotocol/inspector-cli/v/1.0.10) in a disposable directory, outside the HEA dependencies.

```sh
inspector_dir="$(mktemp -d)"
npm --cache "$inspector_dir/cache" install --prefix "$inspector_dir" \
  --ignore-scripts --no-audit --no-fund --save-exact \
  @modelcontextprotocol/inspector-cli@1.0.10
npm run build:demo
HEA_INSPECTOR_CLI="$inspector_dir/node_modules/@modelcontextprotocol/inspector-cli/build/index.js" \
  npm run test:mcp
```

Set `HEA_CHROMIUM=/usr/bin/chromium` if using system Chromium. If `HEA_INSPECTOR_CLI` is absent, the compatibility test is skipped and the in-repository SDK suite still runs. The test verifies the installed CLI version and starts a fresh CLI process for each call. It captures output without printing CLI arguments, synthetic grants or bearer headers. The screenshot is saved locally at `.local/screenshots/mcp-inspector-owned-summary-en.png`.

Inspector 1.0.10 is deprecated and reaches end of life on January 1, 2027. Use it only for this disposable loopback reproduction. The full current Inspector 2.21.0 install was attempted separately with `npm install --prefix <scratch-path> --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.21.0` and failed with npm exit 228 and `ENOSPC` while unpacking dependencies. A [subsequent local review](mcp-local-review.md) verified discovery and one scoped read with Inspector 2.21.0 using temporary memory-backed storage.

## Local connection settings

The synthetic customer opens **Home → Connect my agent**. A trusted loopback client first prepares a short-lived request for that verified demo account. The customer chooses a subset of the proposed operations and checks a separate connection permission box before enabling that client. Changing the selection clears the checkbox. An existing grant cannot expand its scope. The settings show the client, scopes, expiry and current state, with a revoke action on active grants.

The browser and authenticated settings API handle grant metadata only. The trusted local client retains its opaque credential in memory, outside the browser and logs. Firestore holds pending/active/revoked metadata under the authenticated account, with direct browser Firestore access denied by existing rules. MCP checks the live record and current account eligibility before each request. Revocation and expiry reject new calls, including from an already-connected client. An operation already authorized and dispatched may complete. The five-minute lifetime starts when the request is staged and is never extended by approval. Orderly client shutdown removes its metadata from the disposable Firestore emulator.

### Try it manually

From the repo, start the loopback demo with Auth, Firestore and Storage emulators in the first terminal.

```sh
HEA_LOCAL_MCP_CONNECTIONS=1 npm run dev:demo
```

In a second trusted shell, supply `HEA_MCP_DEMO_PASSWORD` privately as an environment variable with a disposable password of at least eight characters, then run

```sh
npm run demo:mcp-client
```

Sign in at `http://127.0.0.1:3300` as `demo-mcp-local-customer@example.test`. Open **Home → Connect my agent**, choose the scopes and allow the connection. Press Enter in the client terminal to list its tools. Revoke in the browser and press Enter again to see the connection denied. Type `quit` to finish and remove the synthetic account and grant. This helper expects a fresh demo session with no pre-existing fixture account.

For automated evidence, use `npm run build:demo` and `npm run test:mcp` on the clean demo emulators. `HEA_CHROMIUM=/usr/bin/chromium` selects system Chromium. `HEA_INSPECTOR_CLI` adds the previously documented standalone Inspector interoperability check. The local lifecycle tests are in `tests/e2e/mcp-connections.e2e.ts`, with Hebrew mobile and English desktop captures at `.local/screenshots/mcp-connection-{he,en}-{consent,revoked}.png`.

The screen and management APIs require the explicit local opt-in, the exact demo project and both loopback emulators. No OAuth discovery, public client registration, hosted credential delivery, or full Inspector 2.x write coverage is established. Connection permission cannot acknowledge booking terms, submit a booking, or authorize staff operations.

### Verified run

On implementation commit `7aaa8f8941e25276a2bf05629997765a5da26f40`, type-check, lint, 178 unit tests and the demo build passed. The clean Auth and Firestore run passed 14 Playwright tests, including the local client lifecycle and the previously verified Inspector 1.0.10 interoperability test. Both settings APIs and the settings page returned 404 on a separate local Next process with the opt-in disabled. No GitHub Actions run was started.

## First-time handoff

With the local demo running and the same connection opt-in set, ask the local client to prepare a request for a disposable mailbox that ends in `@example.test`.

```sh
HEA_MCP_HANDOFF_EMAIL=demo-first-connection@example.test npm run demo:mcp-client
```

Open the HEA link displayed by the client. The fragment carries a request identifier, and the client keeps its independent bearer grant in memory. HEA uses the standard Email Link sign-in and asks for the mailbox address on the callback page. Retrieve the verification link from the local Firebase Auth Emulator mailbox (`/emulator/v1/projects/demo-hea-boarding/oobCodes` on port 9099). Use a disposable browser and keep the emulator verification link private. No external email is sent. Same-tab verification resumes the request automatically. If verification opens a separate browser tab, reopen the original HEA handoff link after signing in.

Ordinary password registration leaves the email unverified. The handoff only accepts a current verified Firebase customer whose email matches the intended mailbox. If the account existed before the request, HEA also requires its original UID. Request staging creates no account, workspace profile or grant. The customer can decline, or can review and explicitly allow a subset in **Local assistant connections**. Each request can be claimed or declined once, within its original five-minute window. Neither action confers access on its own. Tool permissions become active only after the separate scope consent. An existing verified account still uses its single surviving workspace and profile.

The local server logs claim and decline outcomes with the synthetic actor UID, client, action and a fingerprint of the request target. It keeps email addresses, scopes, verification codes, links, and credentials out of those events. Sign-in proof here comes from consumption of an emulator mailbox action with the normal Firebase flow. Live delivery, real email ownership, production client onboarding, OAuth and Inspector 2.x onboarding remain outside this test.

The new browser coverage is `tests/e2e/mcp-handoff.e2e.ts` and runs under `npm run test:mcp` after `npm run build:demo`. Its screenshots are `.local/screenshots/mcp-handoff-{he,en}-{sign-in,consent,owned-dog}.png`. The MCP test runner filters Firebase CLI mailbox action URLs from its transcript and discards the private temporary CLI debug directory.

Verified implementation: `8ecdfa52cc6879fdc3e5da2dc3a0180e4d07cb12`. The clean MCP suite passed 17 Playwright tests, including three onboarding tests and Inspector 1.0.10. Type-check, lint, the demo build and all 178 unit tests passed. A separate loopback Next process with the opt-in unset returned 404 for both onboarding routes.
