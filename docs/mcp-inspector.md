# Local MCP client compatibility

The HEA MCP adapter is an opt-in prototype bound to `127.0.0.1`. It uses synthetic Firebase Auth and Firestore and accepts an in-memory, scoped HEA grant. The draft response contains an ordinary link to the authenticated HEA booking summary. A user's assent to boarding terms and booking submission still happen inside HEA.

| Client or layer | Transport and authorization | Scope of evidence |
| --- | --- | --- |
| Official MCP Inspector CLI | Streamable HTTP to the ephemeral `/mcp` endpoint, with a synthetic grant as the Bearer header | The local compatibility test exercises the separately installed CLI process. |
| VS Code | Official `mcp.json` configuration describes `type: "http"`, `url`, and optional `headers`. VS Code also documents remote OAuth. | Configuration reviewed. The VS Code client was unavailable in this workspace. [VS Code reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) |
| ChatGPT | OpenAI documents full custom MCP in developer mode on ChatGPT web for Business and Enterprise/Edu, with workspace controls. Eligibility and support can differ for other MCP features. | Documentation only. HEA's loopback harness is local, and this check establishes no Plus entitlement or live connection. [OpenAI plan and workspace guidance](https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta) |
| Firebase Auth | HEA verifies the Firebase ID token when establishing the local link and binds the grant to the resulting UID. The harness checks current account eligibility. | Emulator only. The Firebase ID token is neither accepted as the MCP access token nor forwarded to the client. [Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) |

The [MCP lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) negotiates the protocol version during `initialize`; subsequent Streamable HTTP requests carry `MCP-Protocol-Version`. The local server uses one endpoint with stateless JSON responses and returns 405 for the optional GET stream. See the [2025-11-25 Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The newer 2026-07-28 protocol carries version and client capabilities in per-request metadata. That wire format remains outside this test. [Current Streamable HTTP specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

A protected hosted MCP endpoint would need OAuth support, including protected-resource metadata discovery via the `WWW-Authenticate` challenge or the well-known URL, authorization-server metadata or OpenID Connect discovery, authorization code with PKCE, and validation of the granted scopes and intended resource. Today the loopback endpoint returns a simple Bearer challenge and supplies none of that discovery or OAuth functionality. See the [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

The smallest next onboarding slice is a synthetic in-app view of one's own local grants, showing client, allowed operations, expiry, and explicit revoke. Require confirmed current identity and scope selection for new grants, and prove that revocation prevents further calls without changing data. This would exercise user control before adding a standards-compliant OAuth authorization server or choosing any hosted provider.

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

Inspector 1.0.10 is deprecated and reaches end of life on January 1, 2027. Use it only for this disposable loopback reproduction. The full current Inspector 2.21.0 install was attempted separately with `npm install --prefix <scratch-path> --ignore-scripts --no-audit --no-fund --save-exact @modelcontextprotocol/inspector@2.21.0` and failed with npm exit 228 and `ENOSPC` while unpacking dependencies. Current Inspector v2 runtime compatibility remains open.
