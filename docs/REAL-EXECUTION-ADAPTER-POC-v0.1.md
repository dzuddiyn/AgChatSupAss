# AgChatSupAss — Real Execution Adapter integration boundary

**Status:** Architecture boundary recorded; implementation and real-task execution NOT YET TESTED.

The canonical architecture decision and execution contract are maintained in the [AgFlow-SupAss repository](https://github.com/dzuddiyn/AgFlow-SupAss/blob/poc/core-runtime-v0.3/docs/REAL-EXECUTION-ADAPTER-POC-v0.1.md).

AgFlow-SupAss remains the Run/Gate authority and owns the one-shot Worker. The Worker is planned to spawn Desktop Commander as a private MCP stdio child for a human-approved, manifest-bound task. AgChatSupAss remains a separate private event/context adapter; it is not the task executor.

The private Worker-to-Desktop-Commander path is distinct from the already-proven ChatGPT → SuperAssistant → SSE proxy route (Tests 43 and 46). The general proxy configuration is not to be changed for this integration.

Before real execution, AgFlow must persist an immutable task manifest and bind its SHA-256 digest to explicit human Gate approval. The initial executor scope is limited to workspace-confined file write/read and a narrowly allowlisted test command. No arbitrary shell, browser automation, network access, package installation, credential access, persistent Worker or automatic retry.

**Antigravity is unrelated to AgChatSupAss and explicitly out of scope.** No Antigravity component is to be invoked or integrated.

Current status: design boundary only. Manifest approval binding, executor implementation and real coding task remain NOT IMPLEMENTED/NOT TESTED.

## Latest implementation checkpoint

AgFlow-SupAss schema v0.5 now stores the canonical execution manifest and binds its SHA-256 digest to Gate approval. The AgFlow core/receiver suite passed 23/23 tests, and the existing AgFlow database migrated to v0.5 with SQLite integrity_check = ok. The Worker still does not consume or execute the manifest; real execution remains pending.

AgFlow manifest-binding implementation is available on branch `poc/core-runtime-v0.3`, commit `8fefa6d`. This does not yet enable real task execution: Worker-side digest verification and private Desktop Commander MCP execution remain pending.

## AgFlow Worker execution checkpoint

AgFlow-SupAss now implements a manifest-bound one-shot execution path. The Worker uses separate private MCP stdio children for AgChatSupAss event transport and Desktop Commander execution. AgChatSupAss remains only the context/event adapter; it is not the executor.

Worker/manifest integration tests pass using a mock Desktop Commander MCP server, including successful test execution, digest-tamper rejection, missing approval rejection and failed-test blocking. Actual Desktop Commander tool schemas were discovered, but no real task has been executed through the actual Desktop Commander child. The first real task requires explicit approval of its exact manifest digest. Auto Execute remains OFF.
