# AgFlow-SupAss Integration Notes

**Status:** Contract v0.1 proposed; implementation pending.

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

## MVP validation

The first integration test must complete exactly one Gate, demonstrate durable ACK and duplicate replay behavior, and provide evidence that AgFlow-SupAss recorded the authoritative outcome. The transport adapter remains an implementation decision pending inspection of the local PoC environment.
