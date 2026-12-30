# Local MCP OAuth interoperability proof

The existing HEA loopback harness continues to use its trusted synthetic grant flow. An additional, explicitly enabled test exercises OAuth with the official MCP TypeScript SDK and a separate local instance of `oidc-provider` 9.16.4. The test suite installs neither an issuer nor new dependencies in the HEA app.

## Basis

The MCP authorization spec requires resource metadata discovery, authorization server discovery and audience-bound tokens. The client uses the SDK's Streamable HTTP OAuth support and `finishAuth`, while the reference library implements authorization codes, PKCE, introspection and revocation. [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) · [Current authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) · [Resource indicators](https://www.rfc-editor.org/rfc/rfc8707.html) · [Reference library](https://github.com/panva/node-oidc-provider)

Firebase identity is checked separately by the existing HEA server. The proof creates a disposable verified emulator customer and uses the real HEA browser connection screen to select and approve just one scope. The test automates the issuer login and consent redirects with a private fixture. There is no new issuer consent screen in HEA. Firebase credentials and the old in-process consent credential stay out of OAuth token transport. [Firebase ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Firebase Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth)

## Run locally

Install the pinned issuer outside the checkout and use the exact demo emulators. The issuer install and its cache can be discarded after the run.

```sh
trial_dir="$(mktemp -d)"
npm --cache "$trial_dir/cache" install --prefix "$trial_dir" \
  --ignore-scripts --no-audit --no-fund --save-exact oidc-provider@9.16.4
npm run build:demo
HEA_LOCAL_MCP_OAUTH_PROOF=1 \
  HEA_TEST_OIDC_PROVIDER="$trial_dir/node_modules/oidc-provider/lib/index.js" \
  npm run test:mcp:oauth
```

Set `HEA_CHROMIUM=/usr/bin/chromium` to use system Chromium. The runner starts local Auth and Firestore only. The reference issuer uses loopback, an in-memory token store, a preregistered public fixture client and a private test introspection credential. HEA's existing permission record is checked again per MCP request. The old synthetic grant is rejected as an OAuth bearer in proof mode. The separate OAuth harness has no Next.js routes and requires the same demo-project checks plus its own opt-in.

## Ahead of any hosted trial

A separately approved rollout would require HTTPS and stable resource and issuer identifiers, a vetted persistent issuer, an authenticated browser redirect and consent experience, explicit client registration and callback rules, protected token/session storage, and operational revocation, monitoring and abuse controls. The loopback server and automated interaction exist only for this proof. A real email, hosted Firebase, ChatGPT client onboarding and the 2026-07-28 wire protocol are outside this run.

## Observed result

At `633ac7c58a24425e51ed90bce82286ff70d7cd97`, the named **HEA official SDK OAuth proof** client used `@modelcontextprotocol/sdk` 1.32.2 and negotiated Streamable HTTP `2025-11-25`. The 14.5-second proof passed. It discovered RFC 9728 resource metadata and the separate issuer, requested two scopes and received only the one selected in HEA. The client initialized and listed and called `list_my_dogs`. A valid HEA token and the internal consent handle both failed as OAuth bearers. The tests rejected wrong audience, foreign issuer, unapproved scope, invalid verifier and code replay. Simulated expiry, issuer revocation and HEA revocation each blocked access. The initial run replayed the code before consuming the successful response at MCP, which triggered the reference issuer's replay protection. The passing run verifies the successful call before replay.

The test reads the current transport's localhost and Origin guidance. The reference issuer issues opaque tokens. It checks the resource via authenticated introspection, and HEA independently checks active account and consent on each request. The fixture interaction and preregistered client are local test boundaries. [Current Streamable HTTP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

The implementation at `b6002883e1863453cf75a9c18b050ac3a67320df` passed `npm run build:demo` and `npm test -- --runInBand` (178 unit tests). At the proof test revision above, `npm run type-check`, `npm run lint`, `npm run test:mcp:oauth` and the ordinary `npm run test:mcp` passed. The ordinary run used system Chromium with standalone Inspector CLI 1.0.10 and passed all 21 tests. The dedicated proof command also refused to start with both test variables unset. The bounded npm install was removed after testing. A duplicate regression launch failed to bind the already-used Auth port during disk recovery. The original regression completed successfully.

## Independent Inspector client

The same reference fixture can exercise the official Inspector CLI 2.21.0. In the disposable install directory, add the exact package alongside the issuer using the same npm options.

```sh
npm --cache "$trial_dir/cache" install --prefix "$trial_dir" \
  --ignore-scripts --no-audit --no-fund --save-exact \
  oidc-provider@9.16.4 @modelcontextprotocol/inspector@2.21.0
HEA_LOCAL_MCP_OAUTH_PROOF=1 \
  HEA_TEST_OIDC_PROVIDER="$trial_dir/node_modules/oidc-provider/lib/index.js" \
  HEA_TEST_INSPECTOR_OAUTH="$trial_dir/node_modules/.bin/mcp-inspector" \
  npm run test:mcp:oauth
```

This option requires Linux `script` to supply the interactive CLI a pseudo-terminal. It disables automatic browser launch and uses a private disposable Inspector state and secret directory. The test follows only the local issuer redirects. The HEA consent screen runs in a real browser. The reference issuer login and callback navigation are scripted. Inspector itself discovers the resource and issuer, chooses S256, receives the callback, exchanges the code, stores the credentials, and authenticates later calls. The fixture supplies no Bearer header to Inspector.

Inspector 2.21.0 negotiated Streamable HTTP `2025-11-25`, listed and called the approved `list_my_dogs` and `create_dog` tools, reopened the created record through the list tool, rejected the unavailable booking tool, and lost access after HEA revocation. The SDK mode remains independent and verifies the other OAuth negatives. The initial parallel Playwright attempts stopped before OAuth because of PATH and then working-directory configuration. Running Next from the repository root corrected both. Hosted client interoperability, a hosted identity redirect and newer MCP wire versions remain unverified. [Official Inspector CLI](https://github.com/modelcontextprotocol/inspector/tree/main/clients/cli) · [Staging readiness](mcp-staging-readiness.md)

### Regression evidence

- At `287f4387d51c293f338124ed902118f129cd9c8f`, both OAuth test modes passed using a second local Next process on port 3301, the same disposable Auth and Firestore emulators, and system Chromium. The command was `node_modules/.bin/playwright test --config .local/oauth-parallel.config.ts mcp-oauth.e2e.ts`, with the demo project, loopback emulator variables and the test package paths above. The ignored temporary config changed only the Next port, output directory and runner paths. Both modes are reproducible with the dedicated command above. The SDK test took 19.5 seconds including startup. The Inspector test took 22.4 seconds including startup. With the explicit opt-in and library path unset, `npm run test:mcp:oauth` refused startup. `npm run type-check`, `npm run lint` and `npm test -- --runInBand` (178 tests) passed.
- At `45a7b3ca225d8b328082e912af58adf757a8eb44`, which adds only a checkpoint document, `npm run build:demo` passed. The full `npm run test:emulator` run completed with 120 passed, 8 opt-in skips and 1 failure. The failure was a missing focus return to **Add exception** after inheriting weekly hours on English desktop. The first full attempt passed that test but picked up an OAuth test title change after discovery and hit an opening-hours fixture collision in MCP planning. The clean run correctly skipped the OAuth proof and passed planning after reserving a separate date range and cleaning up only its own fixtures. The full run covered Google and email-link sign-in, same-UID/profile checks, booking, live approval and the MCP disabled-state checks.
- At the same revision, `npm run test:mcp` passed all 21 tests with system Chromium and `HEA_INSPECTOR_CLI` pointing to standalone Inspector CLI 1.0.10. This includes Hebrew and English registration and consent, revocation, ownership, dog create and edit, draft create and edit, booking discovery, and handoff suggestions compared with the HEA picker. This dedicated run and the Inspector 2.21.0 OAuth run exercise different client modes.
- The manager hours focus failure reproduced twice in three focused runs at `45a7b3ca225d8b328082e912af58adf757a8eb44`. The archived base at `d93f90e37637ff118312386efa3b5c4a391ecb21` passed nine runs of the same English desktop case. Revision `082540ef82606ec498927e7364a3d881ccbcbfa4` restores focus after the dialog unmounts. The demo build, TypeScript, ESLint, 178 unit tests, and `playwright test hours.e2e.ts --repeat-each 2` on fresh demo emulators (16 tests) passed. Both documented `npm run test:mcp:oauth` modes passed on fresh emulators, with the pinned dependencies and system Chromium. The SDK command took 10.3 seconds and the Inspector 2.21.0 command took 16.4 seconds including browser startup.
- At the same final implementation revision, the full `npm run test:emulator` passed 121 tests in 13.7 minutes. Eight configuration-dependent cases were skipped with the connection and OAuth opt-ins disabled and no Inspector path. The subsequent `npm run test:mcp` passed all 21 tests in 1.8 minutes with the pinned standalone Inspector CLI. The two dedicated commands covered the eight default-off skips. Later commits change documentation only. No GitHub Actions run or PR exists for this branch.
