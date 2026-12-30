# Ory Hydra issuer candidate

## Decision

Keep Ory Hydra OSS on the shortlist as an authorization-only issuer. Hold any Staging selection until a pinned distribution proves RFC 8707 with an unmodified MCP OAuth client. Hydra's documented login and consent delegates could let HEA verify its Firebase user and retain the existing UID. The checked OSS release did not enforce the documented resource allow list in the authorization request, so this experiment stopped before accepting login or consent. No Firebase identity bridge or hosted service was configured. [Hydra](https://www.ory.com/hydra) · [Delegate login and consent](https://www.ory.com/docs/oauth2-oidc/custom-login-consent/flow)

## Observed with OSS v26.2.0

The GitHub Releases API returned v26.2.0 as the latest stable release in this run. The official Linux amd64 SQLite archive matched the published SHA-256 and reported source commit `0b84568fffccf151dc5e6c7955fdfb738555bf4b`. The generic Linux amd64 archive also matched its checksum but failed to start with `dsn: memory` because it was compiled without SQLite support. The SQLite distribution ran locally with the in-memory test store and without containers or system installation. Both listeners bound to `127.0.0.1`, and the public listener returned 404 for the admin client API. [Pinned release](https://github.com/ory/hydra/releases/tag/v26.2.0)

The probe verified OIDC discovery, the advertised S256 method and a static public client, then observed the first redirect and inspected the login challenge over the loopback admin API. The client allow list contained exactly one test resource. Results were identical with `feature_flags.resource_indicators_enabled` set to `false` and `true`.

| Authorization request | Observable result |
| --- | --- |
| Standard `resource` with the allow-listed URI | Login required. The challenge contained no requested resource or audience. |
| Standard `resource` with an unregistered URI | Login required. The challenge contained no requested resource or audience. The request did not return `invalid_target`. |
| Neither resource nor audience | Login required with the same empty lists. |
| Ory `audience` with the allow-listed URI | Login required with precisely the requested URI in the challenge audience list. |
| Ory `audience` with an unregistered URI | Rejected with `invalid_request`. |

The current Ory guide documents enabling resource indicators for self-hosted Hydra, exact allow-list matching and `invalid_target` for unauthorized resources. It documents `requested_resources` on the **consent** request. This experiment inspected the **login** request only. The unauthorized resource reached the login redirect just like the allow-listed resource, so the release did not meet the documented early rejection behavior. Token endpoint behavior, scope selection, Firebase login, account reuse, cross-account denial, expiry and revocation with this issuer remain untested. The existing independent Inspector 2.21.0 proof used a separate reference issuer. [Ory resource and audience guide](https://www.ory.com/docs/hydra/guides/audiences) · [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html) · [HEA local OAuth results](mcp-local-oauth.md)

## Reproduce the compatibility gate

Run from the checkout on Linux amd64 with Node and `ss`. Keep the executable in an ignored directory. Check the archive against the GitHub release digest before extraction. The probe checks the extracted binary hash independently before starting it, uses a fresh private configuration and in-memory database, opts out of telemetry and never follows authorization redirects or accepts challenges. It terminates the process and removes its configuration on normal completion and assertion failure.

```sh
trial_dir="$PWD/.local/hydra-v26.2.0"
mkdir -p "$trial_dir"
asset=hydra_26.2.0-linux_sqlite_64bit.tar.gz
curl -fsSL -o "$trial_dir/$asset" "https://github.com/ory/hydra/releases/download/v26.2.0/$asset"
(
  cd "$trial_dir"
  printf '%s  %s\n' 28baf98c6d5da617c905d5ca77826fe863db9f9edab8f72664c69a56bde56b5a "$asset" |
    sha256sum -c -
  tar -xzf "$asset" hydra
)
HEA_LOCAL_HYDRA_PROBE=1 HEA_TEST_HYDRA="$trial_dir/hydra" node scripts/mcp/probe-hydra.mjs off
HEA_LOCAL_HYDRA_PROBE=1 HEA_TEST_HYDRA="$trial_dir/hydra" node scripts/mcp/probe-hydra.mjs on
```

A passing probe reproduces the compatibility finding for this pin. It does not indicate MCP compatibility. The test contains no approval path and receives no Firebase credential.

## Staging choice and next gate

| Option | What the owner would need to approve |
| --- | --- |
| Self-host a verified Hydra release | A persistent supported SQL database, backups and restore tests, patching and upgrades, HA and incident ownership, compute, TLS and monitoring. The admin API stays on a private network reachable only by the authenticated HEA bridge. The disposable SQLite memory test says nothing about that operating model. |
| Evaluate managed Ory | Confirm the documented resource-indicator feature in the intended tenant and independent client. Review the managed tenancy, usage limits, region and retention, private admin/control access, integration work, and plan terms before opening an account. |
| Compare a different vetted issuer | Use the same RFC 8707 and identity checks. Auth0 documents Custom Token Exchange as a Professional or Enterprise feature. Whether HEA would need that route depends on the bridge design. No account, plan or vendor was selected. |

The next decision is whether to wait for a Hydra OSS build that passes this gate or authorize evaluation of a managed or alternative issuer. For any candidate, first reproduce allowed and rejected resource requests, exact resource binding at token exchange, and narrow introspection under an unmodified Inspector. Then test the HEA bridge with Firebase emulator identity and the existing consent screen. The bridge must bind each pending challenge to the original verified Firebase UID, matching client and resource, selected scopes and a fresh explicit decision. Test denial and replays, same-UID profile reuse, cross-account access, revocation and expiry. Keep the admin control plane private and decline missing or stale consent. If those gates pass, use the existing Staging runbook for a separately approved synthetic HTTPS trial. [Hydra deployment requirements](https://www.ory.com/docs/hydra/dependencies-environment) · [Ory pricing](https://www.ory.com/pricing) · [Auth0 Custom Token Exchange](https://auth0.com/docs/authenticate/custom-token-exchange) · [HEA Staging runbook](mcp-staging-readiness.md)
