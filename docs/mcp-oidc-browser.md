# Local browser OAuth bridge

The opted-in loopback issuer calls `interactionDetails` for the genuine request and cookie before opening a short-lived handoff. HEA's existing sign-in and connection settings verify the Firebase session and show the requested permissions. A customer explicitly chooses scopes. The browser returns the proof only to the configured issuer origin, using an authenticated POST with an exact HEA origin check. The issuer reopens the original cookie-bound interaction, verifies Firebase and consumes the handoff transactionally. `oidc-provider` resumes authorization and emits the registered callback and authorization code. The SDK exchanges the code with PKCE.

The handoff is bound to issuer interaction, client, resource, callback, S256 challenge, state and prompt. The consent prompt additionally requires the account from the issuer session after verified login. Fragment proofs and Firebase tokens stay out of callback query values and logs. The app reuses existing Firebase UIDs and the existing consent action. The scoped grant is associated with the exact HEA record in the isolated Firestore namespace. Grant lookups and MCP authorization recheck whether that connection is live. The replay and expiry semantics in the prior persistence proof still apply. [Persistent adapter](mcp-oidc-persistence.md) · [Staging gates](mcp-staging-readiness.md)

## Reproduce

Use the pinned issuer from the persistence instructions, with local Auth and Firestore and system or Playwright Chromium. The runner fixes the issuer to `127.0.0.1:3312` and the HEA app to the ordinary demo on port 3300. The code paths require explicit browser and persistence opt-ins.

```sh
npm run build:demo
HEA_LOCAL_OIDC_BROWSER=1 HEA_LOCAL_OIDC_PERSISTENCE=1 \
  HEA_TEST_OIDC_PROVIDER="$trial_dir/node_modules/oidc-provider/lib/index.js" \
  npm run test:mcp:oidc:browser-binding
```

This suite exercises binding mismatches, duplicate consumption and expiry. Its routed case uses the SDK's resource discovery and a real browser, SDK S256 code exchange, and the scoped `list_my_dogs` operation. The test builds the loopback issuer fixture from the pinned library and the private route module. No HTTP route supplies fixture approvals, and no code is seeded.

At `ba68cbfe31e6b4e2f7e2fdce59ef7d89b148ac9b`, `npm run type-check`, `npm run lint` and both tests from `npm run test:mcp:oidc:browser-binding` passed (28.2 seconds with system Chromium). The command refused to start without the browser opt-in. The account used the same Firebase UID. The code used the registered callback, and a wrong verifier, unregistered client, wrong account, foreign origin and missing issuer cookie were denied. The test observed a forbidden tool, cancellation without a code, disconnect blocking an issued access token, and disconnect invalidating a code before exchange. Expiry and concurrent single-use behavior were tested at the binding boundary with emulated Firebase. At `109e5292877d4bfe6a30b46910b9cea70b8638f0`, `npm run build:demo`, `npm run test:mcp:oauth:persistence` and `npm run test:mcp:oauth` also passed. The subsequent runtime-holder change affects only the test fixture.

## Inspector and refresh policy

Set `HEA_TEST_INSPECTOR_OAUTH="$trial_dir/node_modules/.bin/mcp-inspector"` to run the same browser suite with `@modelcontextprotocol/inspector@2.21.0` installed beside the pinned issuer. Inspector starts OAuth itself and receives the callback through its own loopback listener. Playwright operates the real HEA sign-in and consent UI. The fixture registers Inspector for authorization code only, and the token endpoint denies refresh. A stale Inspector session needs a fresh interactive authorization. Stored-auth-only calls fail closed.

With the same opt-ins and pinned packages, run `HEA_TEST_INSPECTOR_REFRESH=1 npm run test:mcp:oidc:browser-binding` to exercise the negative case. When the test issuer advertises refresh support, Inspector 2.21.0 asks for `offline_access`. HEA's issuer interaction rejects that request with HTTP 403 and no redirect to consent or to the client callback. The flag reproduces a denial. Keep Inspector on authorization code with PKCE and require new interactive consent when its stored authorization is no longer valid.

The separate SDK fixture enables a rotating refresh token only for the registered local agent and an active, explicit `dogs:read` grant. It issues access tokens for at most 25 seconds and refresh tokens for at most 60 seconds. A 100-second issuer grant cap and the earlier HEA consent deadline bound the whole family, including replacements. It grants no `offline_access` permission and never expands the selected HEA scopes. If SDK refresh returns `invalid_grant`, discard the stale client tokens and start a fresh authorization. The tests use that fallback and require another explicit browser approval.

The provider's ordinary replay path revokes the grant. The Firestore adapter also places a durable grant barrier when concurrent consumption detects an already used refresh token. The barrier denies existing access and late rotations even if an overlapping request has already done part of the token exchange. Client token storage, marker retention and eventual cleanup need a separate operational policy. [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) · [Adapter contract](https://github.com/panva/node-oidc-provider/blob/v9.16.4/docs/README.md#adapter) · [Provider refresh implementation](https://github.com/panva/node-oidc-provider/blob/v9.16.4/lib/actions/grants/refresh_token.js)

The routed proof uses verified synthetic users and opaque tokens. Hosted HTTPS, refresh policy for hosted clients, backup recovery and actual ChatGPT acceptance are separate verification. Local disconnect invalidates grant lookups and tool admission. The interaction and single-use marker records are disposable emulator data. Review retention and deletion before serving any hosted traffic.

At `7ae21b9bba8cb51d52b05c0df15567390f40457c`, `npm run type-check`, `npm run lint`, `npm test -- --runInBand` (178), and `npm run build:demo` passed. The browser command above passed in SDK mode (2 tests, 53.8 s) and Inspector mode (2 tests, 39.5 s). With `HEA_LOCAL_MCP_OAUTH_PROOF=1`, `npm run test:mcp:oauth:persistence` passed, including concurrent refresh consumption, and `npm run test:mcp:oauth` passed the reference SDK regression. Both used the same pinned issuer path. The opted-out browser command refused startup. The routed SDK test checked both token rotation and replay after real issuer-process restarts, and deterministically expired a synthetic HEA consent record while its token records still existed.

The full `npm run test:emulator` at the same implementation revision completed in 20.2 minutes with 121 passed, zero failed and 11 configuration-dependent skips. The OAuth and browser-bridge opt-ins were unset for that run.

The focused rerun at `97fe2368952036ae8ae457159ff4c562dd6137f3` passed `npm run type-check` and `npm run lint`. With system Chromium and the same pinned packages and opt-ins, `npm run test:mcp:oidc:browser-binding` passed both tests in the code-only Inspector mode (30.6 s) and both tests with `HEA_TEST_INSPECTOR_REFRESH=1` (26.6 s). The default-off invocation refused startup. Changes since the full run affected tests and documentation only.
