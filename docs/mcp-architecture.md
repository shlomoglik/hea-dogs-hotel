# ADR: Make HEA booking commands available to authorized assistants

Status: proposed, no production configuration. Track [MCP foundation #16](https://github.com/shlomoglik/hea-dogs-hotel/issues/16), [manager push #17](https://github.com/shlomoglik/hea-dogs-hotel/issues/17) and [client/auth compatibility #18](https://github.com/shlomoglik/hea-dogs-hotel/issues/18) on GitHub.

## Decision

Keep both UI and MCP in the same repository. MCP is a narrow adapter over shared application commands, not a generic database proxy. Avoid committing to one deployable: separate the MCP deployment if transport, security isolation or hosting warrants it. Keep Firestore private and continue to enforce identity, workspace/ownership, staff role, validation, booking state and revision at the shared server boundary. Only trusted infrastructure may emit notification events. MCP grants are scoped, revocable and separate from Firebase credentials; select an interoperable issuer/account linking design after testing actual clients.

| Workflow | Via assistant | Interactive HEA boundary |
| --- | --- | --- |
| First-time setup | Start onboarding | Create/verify account, grant access in a trusted flow |
| Dog profile | Read/create/update the user's dogs, with targeted permissions | Higher-impact operations (e.g. deletion) remain in HEA initially |
| Booking | Read own status, prepare or update a draft; submit only if policy permits non-interactive submission | Required terms acceptance/signing is always the person, on the exact booking and agreement version |
| Staff review | Read an authorized queue; receive minimal push and open the exact booking | First release: approve in HEA. Later, allow explicitly confirmed staff actions on compatible clients after policy and audit review |
| Administration | Return a safe sign-in link to the relevant view | Permissions, legal publication and other high-impact changes |

Never include credentials or consent capabilities in deep links. Re-authenticate and recheck permissions and revision on arrival; opening a link never mutates state. Record user, acting integration, operation, revision and outcome without secrets or private payloads. Use stable retry keys or equivalent atomic deduplication. Keep email/push delivery separate from tool responses and live UI snapshots, and trigger only on committed changes.

## Delivery

1. Research supported client authorization/transport, Firebase identity linkage and hosting with Work/Chat; no external setup. Reference the [MCP release notes](https://blog.modelcontextprotocol.io/posts/2026-07-28/) and [TypeScript authorization guide](https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization/) when comparing implementations.
2. Emulator-only vertical slice: read own dogs and create one booking draft through a scoped adapter; verify UI parity, wrong ownership/roles, revocation, retry and audit. No hosted endpoint, Firestore rules deployment or public tokens. Expand tools only after this works.
3. Add booking deep links and authorized staff notifications with fake transport; keep external approval behind explicit product and security review.

## Work routing

- Chat handles bounded documentation, acceptance criteria, checklists and routine small changes when a safe isolated editor/test path is available. For code delegation, use Lune for routine work, Sol for medium complexity and Astra for hard architecture/auth changes.
- Use Work/Chat for deep, read-only research; keep evidence and compatibility gaps visible.
- Reserve Astra for cross-cutting implementation or migrations. A quota block stops that workstream, not independent tasks. Keep GitHub issues as the queue, avoid overlapping PRs, and record exact tests and commit evidence. No automatic merge or deployment.

## Compatibility research (documentation verified; runtime not tested)

Keep Firebase sign-in; link a separate MCP OAuth grant to the verified Firebase UID, client, resource and scopes. Use a documented OAuth authorization server and never pass the Firebase ID token to MCP tools. For the first interactive test use VS Code with a loopback Streamable HTTP test server and synthetic accounts, targeting 2025-11-25 first; record actual negotiation. Start with read-only booking status before the draft write. ChatGPT setup is a distinct verification step: test ordinary tool calls and account-linking support in the intended account before claiming compatibility. Do not expose the emulator for that check.

First hosting candidate is the existing Next.js app on Firebase App Hosting, subject to ingress and billing verification. If it does not fit, a separate handler deployment can still share this repository and server commands. No hosted authorization provider was chosen, no browser OAuth flow was exercised, and no service was deployed.

References: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [VS Code MCP configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), [ChatGPT connection](https://developers.openai.com/plugins/deploy/connect-chatgpt), [Firebase account linking](https://firebase.google.com/docs/auth/web/account-linking), [App Hosting architecture](https://firebase.google.com/docs/app-hosting/about-app-hosting).
