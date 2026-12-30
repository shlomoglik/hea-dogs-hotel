# Run HEA Dogs Hotel on a Mac

## Already set up? One command

From an up-to-date checkout with dependencies installed and isolated Staging credentials configured, run `npm run dev:staging`, then open [localhost:3400](http://localhost:3400/). It runs the Staging checks automatically and starts the full Next.js app locally. Use `npm run check:staging` only when you want to verify the hosted configuration **without** starting the app. Startup checks are read-only; using the app may write to Staging, so use synthetic data.

If you need a disposable local environment rather than hosted Staging data, run `npm run dev:demo` after the one-time emulator setup. `firebase serve --only hosting` is for classic [Firebase Hosting](https://firebase.google.com/docs/hosting/test-preview-deploy), not this repository's full Next.js runtime and authenticated server API. Firebase CLI login does not replace the server's isolated Google Application Default Credentials (ADC).

Use a separate checkout and start one server at a time. Both commands open the same bilingual app at `/`. They set Firebase options in the child process. Leave your existing `.env.local` where it is.

| Goal | Command | Open | Data |
| --- | --- | --- | --- |
| Everyday development | `npm run dev:demo` | http://127.0.0.1:3300/ | Disposable Auth and Firestore emulators |
| Verify hosted settings | `npm run check:staging` | Terminal only | Read-only Staging configuration |
| Run Next locally against Staging | `npm run dev:staging` | http://localhost:3400/ | Persistent Staging Auth and Firestore |

Use only synthetic accounts and records. The last command can write to **hea-dogs-hotel-staging** when you use the app. Stop with **Control-C** before switching. Do not use plain `npm run dev`, `firebase use` or an unscoped Firebase command in the repository root. The root Firebase alias belongs to a different environment.

## 1. Prepare a clean checkout once

In macOS Terminal (zsh), start in your existing repository. These steps assume Git and [nvm](https://github.com/nvm-sh/nvm) are installed. Pick a new, empty destination. Git worktrees leave ignored files in the original checkout.

```sh
git fetch origin master
git worktree add --detach ../hea-staging-review FETCH_HEAD
cd ../hea-staging-review
nvm install
nvm use
corepack yarn@1.22.22 install --frozen-lockfile --non-interactive
```

If you already have a clean, up-to-date review checkout, reuse it. On later runs, enter that directory and use Node 22 (`nvm use` if needed). Skip copying env files, tokens or credentials.

## 2. Start the emulators

Use JDK 21. If missing, install it with `brew install --cask temurin@21`. Run the Firestore download once. No Google login or billing is needed.

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export PATH="$JAVA_HOME/bin:$PATH"
java -version
node_modules/.bin/firebase setup:emulators:firestore --project demo-hea-boarding --non-interactive
npm run dev:demo
```

Open http://127.0.0.1:3300/ and register a synthetic customer. The demo uses `demo-hea-boarding` with Auth on `127.0.0.1:9099` and Firestore on `127.0.0.1:8180`. Stopping discards the data.

For a staff review, start the demo this way instead. Choose at least six disposable characters when prompted. The subshell keeps the password out of shell history and later runs.

```sh
(
  read -rs 'HEA_DEMO_PASSWORD?Disposable demo password: '
  echo
  export HEA_DEMO_PASSWORD
  npm run dev:demo
)
```

Register a customer, add a dog and submit a stay. In a private window, sign in as `desk@example.test` with the disposable password and approve the request. Reopen the booking as the customer. The seeded administrator is `manager@example.test`. Neither account is created in Staging.

## 3. Connect to Staging only after owner verification

Use the same review directory in a clean Terminal tab. First confirm the [project prerequisites](#project-prerequisites) and access below. The server uses **Application Default Credentials (ADC)**. A Firebase CLI login alone cannot authenticate the local Admin SDK.

Install the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) if needed. For a user login, use an **existing, approved Staging Desktop OAuth client** stored privately outside the checkout. Firebase Authentication rejects the default gcloud end-user OAuth client. If there is no approved client or existing delegated identity, stop here and use the demo.

```sh
(
  umask 077
  export CLOUDSDK_CONFIG="$HOME/.config/hea-dogs-hotel-staging"
  mkdir -p "$CLOUDSDK_CONFIG"
  chmod 700 "$CLOUDSDK_CONFIG"
  read -r 'client_file?Full path to the approved Desktop OAuth client file: '
  gcloud auth application-default login --project=hea-dogs-hotel-staging \
    --client-id-file="$client_file"
)
```

Enter the absolute file path locally and complete sign-in in Google's browser window. If already authorized to impersonate a dedicated Staging service account, skip the `read` line and replace the `--client-id-file` flag with `--impersonate-service-account="$STAGING_SERVICE_ACCOUNT"` using that account's email. Do not create a service-account key or grant roles.

The launcher accepts only keyless user ADC or delegation to this project's service account in `~/.config/hea-dogs-hotel-staging/application_default_credentials.json`. It ignores default Google credentials and pins the quota project to Staging. Keep all login files, output and codes private.

```sh
npm run dev:staging
```

The launcher checks the exact Staging project and settings before starting Next. Open http://localhost:3400/ in a separate browser profile. Use only authorized synthetic Staging identities. The bootstrap list defaults to empty. For local use put `HEA_STAGING_ADMIN_UIDS=<firebase-uid-one>,<firebase-uid-two>` in the gitignored root `.env.local.staging` with privately verified Staging Firebase UIDs, never emails. Restart the server after configuration changes. Explicit exports including empty values take precedence. The launcher reads only this setting, HEA_STAGING_WEB_APP_ID and the two Staging feature settings before preflight. Keep ADC isolated. Do not add secrets, credentials, real examples or legacy roles. Use Settings → Users & permissions for all other grants without restarting. Review the [migration and rollback gates](permissions.md).

- **No login, 401 or 403** — Verify the dedicated ADC profile, approved OAuth client, enabled APIs and [permissions](#access-for-owner-review). A failed lookup does not prove the resource is absent.
- **Multiple Web Apps** — Select an existing verified app using `HEA_STAGING_WEB_APP_ID` in this shell. The preflight matches its project number, ID and config. It refuses an incomplete listing.
- **Wrong target, database or rules** — Stop and compare the settings below. Never bypass the preflight or point it at another project.
- **Emulator variables present** — Stop the demo and open a fresh Terminal tab. Do not pass flags or project names to the Staging commands.

## Project prerequisites

An owner with access should inspect **only hea-dogs-hotel-staging**. The check reads seven metadata endpoints. It never lists users, queries documents, creates resources, changes settings or publishes rules.

1. Verify the exact active project and an existing active Web App with the default `hea-dogs-hotel-staging.firebaseapp.com` Auth domain. Reuse the app. Resolve ambiguous results before registering anything.
2. In Authentication, verify **Email/Password** is enabled. **Email link (passwordless sign-in)** may also be enabled remotely; local development continues to use password authentication and does not activate email-link or Google sign-in. Hosted sign-in feature activation is controlled separately by its explicit build opt-in and hosted checks. Do not change shared Firebase authentication settings merely to run the local application. The check warns if `localhost` is missing. Review a hostname alone, without a scheme or port, if a redirect or email-action flow later requires it. Check any Web API key referrer restrictions for the intended local origin separately.
3. Confirm a Firestore Native database named `(default)`. If absent, get the owner's location and edition decision first. Compare the active `cloud.firestore` rules release against [firestore.rules](../firestore.rules). Only [scoped timestamp reads](firestore-access.md#booking-updates) are allowed. All record reads, lists and writes by browser clients remain denied. A release denying even marker reads differs from this candidate and requires separate owner review. The check accepts a single matching rules file, ignoring whitespace and comment lines. A missing or different release blocks startup pending separate review.
4. The application checks permissions on the server. Firestore rules do not limit the Admin SDK. Never loosen database rules to fix an Admin SDK failure.

### Official Firebase plugin

To let the plugin inspect settings, **sign in privately in the same trusted workspace where the plugin runs**. From the review root after installing dependencies, use the pinned CLI in the isolated Staging directory.

```sh
cd scripts/staging
FIREBASE_DEBUG_PATH=/dev/null ../../node_modules/.bin/firebase login
```

For a trusted remote terminal without a local browser, use `login --no-localhost` and complete the flow there. Keep links, codes and tokens out of chat. A Mac login does not authenticate another machine.

If needed in Codex CLI, install [Google's Firebase plugin](https://firebase.google.com/docs/ai-assistance/agent-skills) with `codex plugin marketplace add firebase/agent-skills` and `codex plugin add firebase@firebase`. Restart Codex in `scripts/staging`. Its local `.firebaserc` and `firebase.json` isolate discovery from the root alias. Check `firebase_get_environment` first. Proceed to `firebase_get_project` only with the exact Staging ID and a signed-in account. Stop on a mismatch. Return to the review root for npm commands.

### Access for owner review

Review existing access on **Staging only**. These are the permissions to check for current operations. No grant is part of this change.

| Identity or use | Permissions to review |
| --- | --- |
| Preflight operator | `firebase.projects.get`, `firebase.clients.list`, `firebase.clients.get`, `firebaseauth.configs.get`, `datastore.databases.getMetadata`, `firebaserules.releases.get`, `firebaserules.rulesets.get` and `serviceusage.services.use` for the quota project |
| Next server | `firebaseauth.users.get` for token revocation checks and paginated registered-user lookup, `datastore.databases.get` for transactions and `datastore.entities.get`, `datastore.entities.list`, `datastore.entities.create`, `datastore.entities.update` and `datastore.entities.delete` on the default database where scoping is supported |
| Optional impersonation | Existing permission to generate access tokens on the dedicated Staging identity only |

The local server uses the same ADC identity for both checks and runtime. The managed server needs runtime access only. Activation creates the immutable version, updates policy, deletes the pending draft and creates audit in one transaction. Verify effective entity deletion for both isolated local ADC and hosted runtime, scoped to the intended database where supported. A custom role definition alone does not prove a binding. Missing delete permission was a hypothesis for SDK code 7. The specific reported Staging fix has not been independently verified. Before rollout separately approve a synthetic denial, re-review and successful activation check with both identities. No IAM administration, rules publication, Auth user mutation, password hash export or broad Firebase Admin role is required by these features. See [Firebase permissions](https://firebase.google.com/docs/projects/iam/permissions), [Firestore IAM](https://docs.cloud.google.com/firestore/native/docs/security/iam) and [Firebase Admin local authentication](https://firebase.google.com/docs/admin/setup#testing_with_gcloud_end_user_credentials).

## App Hosting review

[apphosting.staging.yaml](../apphosting.staging.yaml) is for a full-stack Next.js backend with the exact environment name `staging`. A future approved backend must link the verified Staging Web App. The default project alias is unchanged.

With Next.js 16.3.0, Turbopack can reject the Firebase App Hosting framework adapter’s `node_modules` symlink when it points outside the build root. The app, demo and offline Staging builds use `next build --webpack` to keep the adapter and filesystem boundary intact. Local `next dev` still uses Turbopack. See [Next.js discussion #85214](https://github.com/vercel/next.js/discussions/85214).

- **Build** — `HEA_BUILD_PROJECT` pins the project. [next.config.ts](../next.config.ts) reads the App Hosting-provided `FIREBASE_WEBAPP_CONFIG`. Only project ID, app ID, Auth domain and the public Web API key are compiled into the browser. Rebuild when the linked Web App changes.
- **Runtime** — `HEA_RUNTIME_PROJECT` must match the compiled project. The server checks the provider's project configuration and uses the managed runtime identity through ADC. Bootstrap configuration is omitted. If approved, configure only HEA_STAGING_ADMIN_UIDS at runtime. Existing project grants remain authoritative. Never upload a key, set a credential file path on the backend or copy local env files into a build.
- **Gates** — App Hosting [requires Blaze](https://firebase.google.com/docs/app-hosting/costs). Stop for explicit owner approval before changing billing or IAM, publishing rules, connecting a backend, enabling automatic deployment or starting a rollout. This file alone provisions nothing. Review [environment selection](https://firebase.google.com/docs/app-hosting/multiple-environments), [automatic variables](https://firebase.google.com/docs/app-hosting/configure) and the [CI/CD runbook](cicd.md) (which implements the owner-approved target Staging/Production deployment policy while keeping cloud deployments disabled until owner bootstrap).

## Verify and stop

With servers stopped, run `node_modules/.bin/playwright install chromium` once, then `npm run test:staging:offline`. It builds with synthetic settings, checks the browser bundle, verifies local rejection of a malformed token and intercepts password sign-in from `/` in Hebrew and English. It cannot establish hosted readiness. Rebuild with `npm run build:demo` before `npm run test:emulator`. Both builds use the same Next output directory.

To return to local development, stop Next, close the Staging browser profile and terminal, then start the demo in a new shell. No env file needs restoring. To end a dedicated user ADC session, use `CLOUDSDK_CONFIG="$HOME/.config/hea-dogs-hotel-staging" gcloud auth application-default revoke` only for the dedicated profile. Stopping a local server leaves any Staging records intact.

## Private images and additional sign-in methods

Both features remain off in the checked-in App Hosting configuration. Schedule activation separately after the read-only checks and owner review.

- **Private images.** The owner confirmed that `gs://hea-dogs-hotel-staging.firebasestorage.app` exists. Verify its actual location and storage class, public access prevention, uniform bucket-level access, and the exact bucket-specific release of `storage.rules`. Compare bucket and Firebase project numbers. Review the App Hosting runtime identity and its effective object create, read and delete permissions scoped to this bucket. The App Hosting opt-in is `HEA_STAGING_PHOTO_BUCKET=hea-dogs-hotel-staging.firebasestorage.app` at both BUILD and RUNTIME. The server requires the same bucket in both phases and uses managed ADC.
- **Google and email links.** Keep Email/Password enabled, enable email-link sign-in and Google, and confirm one account per email. Review Google support email, the environment's linked Web App and the Firebase OAuth callback. Add the actual App Hosting hostname to Auth authorized domains and review the email action template and `/auth/email` return. The BUILD-only opt-in `HEA_STAGING_SIGN_IN_ORIGIN` accepts the exact HTTPS `backend--hea-dogs-hotel-staging.region.hosted.app` origin. The browser checks the actual origin before using either new method. Custom domains and localhost are outside this opt-in.
- **Read-only proof.** With already authorized isolated ADC, pass the proposed settings as environment variables to `npm run check:staging`. The check uses GET only and verifies the selected provider/domain and bucket/rules metadata. Verify effective runtime IAM and the intended bucket region/class separately against the Console. `dev:staging` leaves these hosted feature opt-ins off in the localhost app. No direct hosted metadata was obtained for this change.

After independent rollout approval, verify the actual hosted login and private image journeys with authorized synthetic accounts. Production retains its existing configuration. A rollback removes the opt-ins and rebuilds with the previously approved settings. Preserve existing object data and review cleanup and retention before any hosted deletion.
