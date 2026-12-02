# AgFlow-SupAss Integration Notes

**Status:** Contract v0.1 proposed; AgChat-side event producer/outbox PoC v0.1 implemented locally; AgFlow-side receiver and end-to-end validation pending.

AgChatSupAss is the technique-side integration and event producer. AgFlow-SupAss is the authoritative Run/Gate lifecycle manager.

The canonical interface contract is maintained in the [AgFlow-SupAss repository](https://github.com/dzuddiyn/AgFlow-SupAss/blob/main/docs/INTERFACE-CONTRACT-v0.1.md). Do not maintain a competing copy here.

## AgChatSupAss implementation responsibilities

- Accept the execution context issued by AgFlow-SupAss, including Run ID, Gate ID, attempt and acceptance criteria.
- Persist outgoing events in a local outbox before delivery.
- Generate a unique event ID and monotonically increasing per-Run sequence.
- Emit lifecycle events, heartbeat and Gate completion proposals using the canonical envelope.
- Retry uncertain deliveries with the same event ID and unchanged payload.
- Remove outbox events only after durable ACCEPTED or DUPLICATE ACK.
- Attach resolvable evidence references and hashes to completion proposals.
- Stop or pause according to authoritative AgFlow-SupAss outcomes and run policy.

## Non-responsibilities

AgChatSupAss must not independently mark a Gate as accepted, infer acceptance from process exit code, or treat ACK as proof of Gate success. AgFlow-SupAss owns authoritative Run/Gate state.

## Current PoC implementation

The local AgChat-side adapter is implemented in `src/agchat-flow-adapter-core.mjs` and exposed through a private MCP stdio server in `src/agchat-flow-adapter-mcp.mjs`. It accepts Run context, validates and queues lifecycle events in SQLite, and applies ACK state transitions. See [AGFLOW-EVENT-ADAPTER-POC-v0.1.md](AGFLOW-EVENT-ADAPTER-POC-v0.1.md).

The adapter is not connected to an AgFlow receiver. Do not add its MCP server to the general SuperAssistant proxy configuration; the intended caller is the future AgFlow-owned Worker process. No task execution is implemented by this adapter.

## MVP validation

The local PoC uses MCP stdio between the future AgFlow-owned Worker and the AgChat adapter. This is an implementation choice for the local single-host integration, not a change to the transport-neutral contract. The first end-to-end test must complete exactly one Gate, demonstrate durable ACK and duplicate replay behaviour, and provide evidence that AgFlow-SupAss recorded the authoritative outcome.
