# AgChatSupAss — Real Execution Adapter integration boundary

**Status:** Architecture boundary recorded; implementation and real-task execution NOT YET TESTED.

The canonical architecture decision and execution contract are maintained in the [AgFlow-SupAss repository](https://github.com/dzuddiyn/AgFlow-SupAss/blob/poc/core-runtime-v0.3/docs/REAL-EXECUTION-ADAPTER-POC-v0.1.md).

AgFlow-SupAss remains the Run/Gate authority and owns the one-shot Worker. The Worker is planned to spawn Desktop Commander as a private MCP stdio child for a human-approved, manifest-bound task. AgChatSupAss remains a separate private event/context adapter; it is not the task executor.

The private Worker-to-Desktop-Commander path is distinct from the already-proven ChatGPT → SuperAssistant → SSE proxy route (Tests 43 and 46). The general proxy configuration is not to be changed for this integration.

Before real execution, AgFlow must persist an immutable task manifest and bind its SHA-256 digest to explicit human Gate approval. The initial executor scope is limited to workspace-confined file write/read and a narrowly allowlisted test command. No arbitrary shell, browser automation, network access, package installation, credential access, persistent Worker or automatic retry.

**Antigravity is unrelated to AgChatSupAss and explicitly out of scope.** No Antigravity component is to be invoked or integrated.

Current status: design boundary only. Manifest approval binding, executor implementation and real coding task remain NOT IMPLEMENTED/NOT TESTED.
