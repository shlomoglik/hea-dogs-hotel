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

The routed proof uses a verified synthetic user and opaque tokens. A refresh-token lifecycle, independent Inspector with the routed bridge, hosted HTTPS and ChatGPT acceptance are separate verification. Local disconnect invalidates grant lookups and tool admission. Hosted revocation of issuer refresh credentials and backup restoration remain rollout gates. The interaction and single-use marker records are disposable emulator data. Review retention and deletion before serving any hosted traffic.
