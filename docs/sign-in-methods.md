# Google and email-link sign-in in the HEA demo

[#57](https://github.com/shlomoglik/hea-dogs-hotel/issues/57) adds Google and a passwordless email link to the demo root login. Master already supported email/password and password registration. Both existing paths stay available. Sign-in does not write the HEA profile. The app still reads the previously saved profile, dogs, bookings and private images from the Firebase UID's workspace. Staff access still comes from the configured UID allowlists.

## Account linking and recovery

- Use Firebase's one-account-per-email mode. A signed-out customer can prove their mailbox with a fresh sign-in link or choose a verified Google account. Firebase validates the credential and resolves the UID. HEA never looks up a workspace by email, moves data between UIDs or treats a provider's name or photo as a profile edit.
- Confirm the address on the email link landing page. The app does not take a mailbox address from the URL. A regular sign-in link cannot switch an active HEA session.
- In the profile, the provider list shows Google and Firebase's shared email credential. The SDK reports the same `password` provider identifier for passwords and email links, so this list does not claim to distinguish them. The account setup link requires a verified mailbox and the same active UID and browser that requested it. If the email provider already exists, a valid link reauthenticates that UID. No method-removal control is provided.
- A failed or cancelled Google popup leaves the existing login methods available. If Firebase returns a verified Google credential with its account-conflict response, HEA holds it in memory. The customer must sign in with their original method and explicitly connect Google from the profile. The current Firebase account's mailbox must already be verified and match that Google credential. Firebase validates the provider credential again and may still refuse linking. Closing or reloading the original tab discards the pending state. If the original method is an email link, open it in a second tab of the same browser and return to the original tab after sign-in. An unverified or different account cannot use that recovery.
- Accounts with conflicting UIDs or imported duplicate email records require separately approved, owner-verified reconciliation. Do not migrate or merge them automatically. Verify the existing Firebase account and ownership before authorizing any future production rollout.

## Local verification

```sh
npm run build:demo
npm run test:emulator
```

The full suite includes [the sign-in tests](../tests/e2e/sign-in-methods.e2e.ts). Tests use the Auth Emulator's fake Google chooser and local email action link, Chromium, curl with normal system TLS verification and synthetic people. The Firebase JavaScript SDK still loads Google's public iframe bootstrap script to support its popup resolver. The browser tests allow the static bootstrap scripts and keep account credentials, popup identity data and API traffic on loopback. The emulator has no real Google OAuth, mailbox delivery, production authorized-domain enforcement or production trusted-provider collision behavior. Its widget normally asserts synthetic emails as verified. A separate test supplies an unverified synthetic provider result and expects a collision. The verified collision test simulates Firebase's documented conflict response, then completes linking through the real SDK and emulator.

## Hosted verification and rollout gate

Keep the feature disabled in hosted builds until approved separately.

1. Review the isolated Firebase project's existing Auth accounts and one-account-per-email setting. Resolve any duplicate UIDs and decide what to do with legacy unverified password accounts before enabling another provider. Preserve the existing Firebase project and its UID associations.
2. Confirm environment-specific Firebase Web App ID, API key, project ID and `authDomain`. Enable Google with the correct support email and callback configuration. Keep Email/Password enabled and enable Email link sign-in. Add the exact HTTPS app and callback domains to Firebase Auth's authorized-domain list. Follow Google's domain and redirect URI requirements if using a custom OAuth client or authentication domain.
3. Check the email action link landing URL and template, and verify real delivery in the isolated environment with authorized test users. Confirm Google popup behavior and recovery on supported desktop and mobile browsers. Browser popup policy and storage restrictions vary. Verify both sign-in orders, logout and subsequent login, existing email/password access, UID/role/data continuity and conflicts before considering production.
4. Keep MCP account authorization separate. A user may authenticate to HEA using either method during account linking. The MCP server still needs a separately scoped and revocable grant tied to the verified Firebase UID. Google and Firebase credentials are never MCP grants.

[Google sign-in](https://firebase.google.com/docs/auth/web/google-signin), [email link sign-in](https://firebase.google.com/docs/auth/web/email-link-auth), [account linking](https://firebase.google.com/docs/auth/web/account-linking), [Auth Emulator](https://firebase.google.com/docs/emulator-suite/connect_auth).
