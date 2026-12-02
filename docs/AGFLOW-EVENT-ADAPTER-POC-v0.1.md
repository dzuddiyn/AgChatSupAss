# AgFlow Event Adapter PoC v0.1

**Status:** Event adapter, bounded local delivery bridge, and DRY_RUN-only Gate-start interface implemented and tested. No task executor or persistent Worker exists.

## Purpose

Provide the smallest AgChatSupAss-side implementation of the canonical AgFlow-SupAss Interface Contract v0.1: accept an AgFlow-issued Run context, produce contract events, persist them before delivery, preserve event identity across retries, and retire outbox records only after an ACCEPTED or DUPLICATE ACK.

This is a technique-side event producer, not an executor, task scheduler or Gate authority.

## Files

- `src/agchat-flow-adapter-core.mjs` — SQLite store, context validation, event envelope, sequence allocator, durable outbox and ACK handling.
- `src/agchat-flow-adapter-mcp.mjs` — MCP stdio server exposing the adapter methods.
- `tests/agchat-flow-adapter.test.mjs` — core persistence and contract tests.
- `tests/agchat-flow-adapter-mcp-smoke.mjs` — real MCP client/server smoke test using stdio.
- `package.json` / `package-lock.json` — pinned runtime dependencies.

## Setup and test

Node.js 24 was used for the local PoC.

```bash
npm ci
npm test
npm run test:mcp-smoke
npm run test:delivery-bridge
```

Run the adapter as a stdio child process:

```bash
AGCHAT_FLOW_DB_PATH=/path/to/agchat-flow.sqlite npm run adapter:mcp
```

The database defaults to `.data/agchat-flow-adapter.sqlite` relative to the project.

## MCP tools

| Tool | Purpose |
|---|---|
| `agchat_flow_set_context` | Persist AgFlow-issued Run/Gate/attempt identity and criteria |
| `agchat_flow_emit_event` | Validate and durably queue one AgChat event |
| `agchat_flow_outbox` | Read events awaiting delivery or retry |
| `agchat_flow_ack` | Record an ACK from AgFlow; ACCEPTED/DUPLICATE archive the event and remove it from outbox |
| `agchat_flow_status` | Show pending, rejected and delivered counts |
| agchat_start_gate | Accept an AgFlow-authorized Gate start request in DRY_RUN mode only; records local state and launches no executor |
| agchat_get_execution_status | Inspect the recorded DRY_RUN state for a Run/Gate/attempt |

The `RUN_CONTEXT` is passed as typed MCP arguments rather than as a separate event envelope. The adapter stores the canonical identity constants and context fields.

## Event envelope and persistence

Each event contains:
- `schema_version=1.0`
- unique `event_id` generated once when queued
- `event_type`, UTC RFC3339 `occurred_at`, and `producer=AgChatSupAss`
- identity with `ecosystem_id=dzuAgC`, `technique_id=AgChatSupAss`, `flow_id=AgFlow-SupAss`, `run_id`, `gate_id`, `attempt` and per-Run `sequence`
- event-specific `payload`

SQLite uses WAL and `synchronous=FULL`. Event insertion and sequence increment occur in one `BEGIN IMMEDIATE` transaction. On restart, unacknowledged events remain in the outbox with the same event ID and payload.

ACK behaviour:
- `ACCEPTED` / `DUPLICATE`: archive the event and remove it from the active outbox in one transaction.
- `RETRY`: retain the event for retry with the exact same ID and payload.
- `REJECTED_INVALID` / `REJECTED_UNSUPPORTED`: retain it for inspection, but exclude it from the normal retry queue.

## Security and authority boundary

- This adapter does not invoke Desktop Commander, run shell commands or execute coding tasks.
- It does not decide Gate acceptance, rejection or completion.
- `agchat_flow_ack` must only be called by the AgFlow-owned Worker after it receives the actual AgFlow ACK. Do not register this server in the general ChatGPT/SuperAssistant proxy configuration. The intended parent is the future AgFlow Worker, which will spawn the adapter as a private local MCP child.
- A direct/manual call to the ACK tool is not proof that AgFlow committed an event.
- The local bridge invokes a fixed AgFlow CLI path as a child process with shell:false, sends one exact event envelope over stdin, parses the returned ACK and calls the adapter ACK handler only when the event ID and ACK status match. It does not accept arbitrary commands or start an executor. The bridge is a one-event transport primitive and test harness, not a persistent delivery loop. There is no network transport, authenticated IPC, heartbeat scheduler, watchdog or autonomous retry worker.
- The MCP SDK and Zod dependencies are pinned in package metadata; the local Node.js runtime version should be recorded by the deployment bootstrap.

## Verification

Local verification on dzu-miniPC:
- Core tests: **13 passed, 0 failed**.
- MCP stdio smoke test: **PASS** — seven tools discovered; context stored; event queued; synthetic ACK recorded; outbox drained; delivered count incremented.
- Syntax checks: passed.
- Test databases are temporary and removed by the tests.

This proves local context handling, durable event creation, outbox recovery and ACK state transitions. It does **not** prove AgFlow-SupAss event ingestion, durable remote ACK, end-to-end retry, or authoritative Gate acceptance.

## Gate-start adapter PoC v0.1

The AgFlow-owned Worker now supports --action start-dry-run. After it verifies durable Gate approval and obtains the AgFlow lease, it sets the AgFlow-issued Run context and calls agchat_start_gate over private MCP stdio. The adapter records DRY_RUN_STARTED idempotently in SQLite; agchat_get_execution_status reads it back. The adapter rejects modes other than DRY_RUN.

This proves the approval → Worker claim → private MCP → AgChat Gate-start handshake only. It does not prove a real coding task has started, nor does it emit a false RUN_STARTED/GATE_STARTED lifecycle event. No browser, Desktop Commander, terminal, shell command or coding executor is invoked. Actual executor integration is a separate Gate.

## AgFlow-Owned Worker integration

Verified on dzu-miniPC: AgFlow Worker starts this adapter as a private MCP stdio child and invokes the outbox and ACK tools. The Worker never writes an ACK based on assumption; it uses the event_id and ack_status returned by the AgFlow receiver. If the receiver call or response is uncertain, the adapter outbox is not acknowledged.

The Worker requires an already-approved Gate, claims through AgFlow's existing lease/fencing primitive, and processes at most one matching event. It does not mark Gate completion or launch any execution process.
