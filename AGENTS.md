# AGENTS.md — AgChat operating instructions

These instructions apply to agents and assistants working in this repository and the associated Xubuntu SuperAssistant test environment.

## 1. Browser policy — mandatory

- Use **Google Chrome only**, with the **Rdeeen** Chrome profile.
- The dedicated working profile is:
  `/home/dzu/AgChat-Testing/session-2/chrome-user-profile-clone`
- This profile is a working clone of the Chrome profile signed in as `Rdeeen@gmail.com`; it preserves the test extension and browser session.
- Do **not** launch, switch to, or use Vivaldi for AgChat work.
- Do not use Firefox or another browser as a substitute.
- If Vivaldi is already running from a pre-existing desktop session, do not interact with or focus it. Do not terminate it without explicit permission because it may contain unsaved work. Continue using the approved Rdeeen Chrome session only.
- Before browser automation, verify the active Chrome process has the expected `--user-data-dir`, then inspect CDP targets and select the exact ChatGPT conversation.
- CDP endpoint in the current setup: `http://127.0.0.1:9222`.
- Do not start another Chrome instance with a conflicting debugging port or a different profile. Reuse the already-running Rdeeen profile session.
- Do not change the user's original Chrome profile or install/modify the original Web Store extension when an isolated test copy is intended.

## 2. Development method

The task is to build, configure, test and troubleshoot **MCP SuperAssistant on Xubuntu**. RDC, CDP, GUI automation, shell/process inspection and Git are our development instruments; they are not the SuperAssistant product itself.

- RDC is the host-control plane for files, processes, ports, logs and screenshots.
- CDP controls Chrome tabs, DOM, extension service-worker contexts and browser state.
- `agchat-gui.py` and X11 utilities handle native desktop/window operations.
- Use AT-SPI2 where the native accessibility tree is exposed.
- Use the SuperAssistant extension and local MCP proxy to validate the actual ChatGPT-to-MCP route.

Detailed procedure: [docs/AGCHAT-WORKING-METHOD.md](docs/AGCHAT-WORKING-METHOD.md).

## 2A. Long-message handling

- **Test 47 PASS:** ChatGPT composer converts clipboard-pasted ASCII payloads at 10,000 characters into a `Teks ditampal` attachment; 9,999 remains inline.
- Exactly 10,000 characters inserted through the non-clipboard text-input path remained inline. Evidence narrows the behaviour to large-paste handling in the ChatGPT composer; do not attribute it to SuperAssistant without new evidence.
- Use a conservative inline-paste ceiling of 8,000 characters. For larger payloads, use a reviewed file and a short path-based instruction, or split the content.
- Verify attachment identity/completeness before acting; never rely on a truncated preview or blindly resend an ambiguous submission.
- Full evidence: [docs/TEST-47-LONG-PASTE-THRESHOLD.md](docs/TEST-47-LONG-PASTE-THRESHOLD.md).

## 3. Continue from verified checkpoints

- Do not repeat setup or tests already marked PASS unless new evidence invalidates them.
- Current verified milestone: **Test 43 PASS** — ChatGPT → SuperAssistant → SSE proxy → AgChat Orchestrator → Desktop Commander.
- **Test 44 PARTIAL** — controlled failure (exit 7) and success (exit 0) verified through the same MCP route; duplicate guard output and state count 1 verified, duplicate exit 17 not recoverable after process session expiry.
- **Test 45 PASS** — out-of-scope filesystem listing `/home/dzu/Documents` denied through the same proxy route; this does not sandbox shell execution.
- **Test 46 PASS** — two Python files created through MCP, four unit tests passed (exit 0), both files read back and targeted Git status/hashes recorded.
- **TEST A V1 PoC gate: PASS WITH LIMITATIONS.** Generic transport exactly-once, proxy reconnect recovery and OS-level shell isolation are not claimed.
- Test 43 evidence: [docs/TEST-43-PROXY-ORCHESTRATOR-RESULTS.md](docs/TEST-43-PROXY-ORCHESTRATOR-RESULTS.md).
- Test 44 evidence: [docs/TEST-44-COMMAND-FAILURE-DUPLICATE-RESULTS.md](docs/TEST-44-COMMAND-FAILURE-DUPLICATE-RESULTS.md).
- Test 45 evidence: [docs/TEST-45-WORKSPACE-BOUNDARY-RESULTS.md](docs/TEST-45-WORKSPACE-BOUNDARY-RESULTS.md).
- Test 46 evidence: [docs/TEST-46-PRACTICAL-CODING-LOOP-RESULTS.md](docs/TEST-46-PRACTICAL-CODING-LOOP-RESULTS.md).
- **Overall TEST A: PASS for the agreed V1 PoC scope, with limitations.** Next work is the next concrete AgChat implementation requirement, not more setup or repeat testing. See [docs/TEST-A-PLAN.md](docs/TEST-A-PLAN.md) and [the roadmap audit](docs/AGCHAT-RESEARCH-AND-PLAN.md).
- Inspect current process, port, ledger and file state before any side-effecting action. Never rerun a fixture because a response is delayed or ambiguous; inspect its original PID, output, ledger and proof first.
- AgFlow adapter PoC v0.1 now exists in `src/agchat-flow-adapter-core.mjs` and `src/agchat-flow-adapter-mcp.mjs`. It persists contract v1.0 events to a local SQLite outbox but has no AgFlow receiver or task executor. Keep this MCP server private to a future AgFlow-owned Worker; do not add it to the general SuperAssistant proxy.

- Delivery bridge tests: npm run test:delivery-bridge; full suite: npm test. The bridge tests cover ACCEPTED, lost-ACK/DUPLICATE, transport failure, and sequence-gap RETRY/recovery.

## 4. Approval and safety

- **Auto Execute must remain OFF.**
- Tool execution requiring approval must be manually reviewed and run; never enable automatic execution to speed up testing.
- Preserve the user's files and original browser profile. Use the disposable AgChat workspace.
- Do not repeat writes/process launches where the prior effect may already have occurred.
- `allowedDirectories` constrains Desktop Commander filesystem tools; it is not an OS sandbox for arbitrary shell commands.
- Do not expose credentials, cookies, tokens or profile secrets in logs or documentation.

## 5. Communication and evidence

- Keep visible replies concise; do not reduce the actual investigation, execution, verification or documentation.
- Avoid narrating every tool call and avoid repeating completed setup.
- Distinguish PASS, PARTIAL, FAIL and NOT TESTED. A proxy startup or tool discovery alone is not end-to-end proof.
- Record exact commands/configuration where useful, file paths, tool route, exit/result status, hashes and Git commit references.
- Update this repository's SoT when verified evidence changes the status or working method.


## AgFlow Gate-start adapter

- The AgChat adapter exposes agchat_start_gate in DRY_RUN mode only and agchat_get_execution_status for read-back.
- Only the AgFlow-owned Worker may call it in the normal flow, after durable approval and lease claim.
- DRY_RUN records local adapter state; it never invokes a browser, Desktop Commander, terminal, shell or coding executor.
- Keep the adapter private to the Worker; never register it in the general SuperAssistant proxy.

## AgFlow Real Execution Adapter boundary

- Canonical architecture decision: [AgFlow Real Execution Adapter PoC v0.1](docs/REAL-EXECUTION-ADAPTER-POC-v0.1.md); AgFlow-SupAss remains the canonical Gate/approval authority.
- AgFlow Worker will spawn Desktop Commander as a private MCP stdio child; the AgChat event adapter remains a separate private child.
- Keep both private children out of the general ChatGPT/SuperAssistant proxy configuration.
- This Worker-to-Desktop-Commander path is distinct from the proven Test 43/46 ChatGPT → SuperAssistant proxy path; do not conflate their evidence.
- Real execution requires an immutable task manifest whose SHA-256 digest is bound to the Gate approval. Current approver labels are audit labels, not authenticated principals.
- Initial allowlist is limited to workspace-confined `write_file`, `read_multiple_files`, a narrow approved `start_process` test command, and `read_process_output`.
- Use a new disposable workspace; do not claim Desktop Commander filesystem allow-lists provide OS-level shell isolation.
- Auto Execute OFF; no persistent Worker, scheduler, arbitrary shell, browser automation, network access, credential access, package installation or automatic retry.
- Antigravity is explicitly unrelated and excluded from this project.
- Status: design boundary recorded only. Manifest binding and real task execution remain NOT IMPLEMENTED/NOT TESTED.

## AgFlow manifest-binding integration status

AgFlow-SupAss schema v0.5 now persists a canonical execution manifest and binds its SHA-256 digest to Gate approval. Manifest submission and approval tests pass. This is only the control-plane prerequisite: the AgFlow Worker does not yet consume or execute the manifest. Do not claim real execution or run the coding fixture until Worker-side digest verification and the private Desktop Commander MCP executor are implemented and tested.

AgFlow implementation checkpoint (2 Dec 2026): commit `8fefa6d` adds schema v0.5 execution-manifest persistence and SHA-256-bound Gate approval. AgFlow core/receiver tests: 23/23 PASS; existing DB migration and SQLite integrity check PASS. The Worker still does not execute manifests. Keep the executor boundary and status accurate.

## AgFlow Real Execution Adapter — current implementation status

AgFlow Worker now supports manifest-bound `execute-manifest`. It verifies both stored and approved SHA-256 digests, then uses separate private MCP stdio children for AgChat event transport and Desktop Commander file/process operations. Worker/manifest tests pass against a mock Desktop Commander MCP server; actual Desktop Commander tool schemas have been discovered, but the first real task has not been run and remains pending explicit approval of its exact manifest digest. AgChatSupAss remains the event/context adapter, not the task executor. No private child is registered in the general SuperAssistant proxy. Auto Execute OFF. Antigravity remains explicitly unrelated and out of scope.
