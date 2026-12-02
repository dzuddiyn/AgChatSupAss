import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openStore, closeStore, setRunContext, emitEvent, listOutbox,
  acknowledgeEvent, getAdapterStatus
} from "../src/agchat-flow-adapter-core.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "agchat-flow-adapter-"));
  const dbPath = join(dir, "adapter.sqlite");
  let db = openStore(dbPath);
  t.after(() => {
    try { closeStore(db); } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get db() { return db; },
    reopen() { closeStore(db); db = openStore(dbPath); return db; }
  };
}
const context = (overrides = {}) => ({
  run_id: "run_test_001",
  gate_id: "gate_test_001",
  attempt: 1,
  acceptance_criteria: [{ id: "AC-1", description: "fixture test passes" }],
  heartbeat_interval_seconds: 30,
  ...overrides
});
const eventInput = (overrides = {}) => ({
  ...context(),
  event_type: "GATE_PROGRESS",
  payload: { summary: "PoC progress checkpoint" },
  ...overrides
});

test("stores RUN_CONTEXT idempotently", t => {
  const f = fixture(t);
  const first = setRunContext(f.db, context());
  const second = setRunContext(f.db, context());
  assert.equal(first.result, "RUN_CONTEXT_SET");
  assert.equal(second.result, "RUN_CONTEXT_ALREADY_SET");
});
test("rejects conflicting RUN_CONTEXT for same attempt", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const result = setRunContext(f.db, context({ heartbeat_interval_seconds: 60 }));
  assert.equal(result.error, "RUN_CONTEXT_CONFLICT");
});
test("rejects invalid context identity and heartbeat interval", t => {
  const f = fixture(t);
  assert.throws(() => setRunContext(f.db, context({ attempt: 0 })), /attempt/);
  assert.throws(() => setRunContext(f.db, context({ heartbeat_interval_seconds: 0 })), /heartbeat/);
});
test("event requires matching RUN_CONTEXT", t => {
  const f = fixture(t);
  const result = emitEvent(f.db, eventInput());
  assert.equal(result.error, "RUN_CONTEXT_NOT_FOUND");
});
test("creates contract-compliant event and durable outbox row", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const result = emitEvent(f.db, eventInput());
  assert.equal(result.result, "EVENT_DURABLY_QUEUED");
  assert.match(result.event.event_id, /^evt_[0-9a-f]{32}$/);
  assert.equal(result.event.schema_version, "1.0");
  assert.equal(result.event.producer, "AgChatSupAss");
  assert.deepEqual(result.event.identity, {
    ecosystem_id: "dzuAgC", technique_id: "AgChatSupAss",
    flow_id: "AgFlow-SupAss", run_id: "run_test_001",
    gate_id: "gate_test_001", attempt: 1, sequence: 1
  });
  assert.equal(listOutbox(f.db).length, 1);
});
test("sequences are monotonic per Run across Gate attempts", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  setRunContext(f.db, context({ gate_id: "gate_test_002", attempt: 2 }));
  const one = emitEvent(f.db, eventInput());
  const two = emitEvent(f.db, eventInput({
    gate_id: "gate_test_002", attempt: 2,
    event_type: "GATE_STARTED", payload: { gate_title: "Second attempt" }
  }));
  assert.equal(one.event.identity.sequence, 1);
  assert.equal(two.event.identity.sequence, 2);
});
test("validates required payload by event type", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  assert.throws(() => emitEvent(f.db, eventInput({
    event_type: "HEARTBEAT", payload: { health: "unknown" }
  })), /health/);
  assert.throws(() => emitEvent(f.db, eventInput({
    event_type: "GATE_COMPLETION_PROPOSED", payload: { acceptance_results: [] }
  })), /evidence/);
});
test("reuses exact event payload and ID across restart and RETRY", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const queued = emitEvent(f.db, eventInput());
  f.reopen();
  const pending = listOutbox(f.db)[0];
  assert.equal(pending.event_id, queued.event.event_id);
  assert.deepEqual(pending.event, queued.event);
  const ack = acknowledgeEvent(f.db, {
    event_id: pending.event_id, ack_status: "RETRY"
  });
  assert.equal(ack.result, "OUTBOX_EVENT_RETAINED");
  const retry = listOutbox(f.db)[0];
  assert.equal(retry.event_id, queued.event.event_id);
  assert.deepEqual(retry.event, queued.event);
});
test("ACCEPTED ACK moves event out of outbox to delivery archive", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const queued = emitEvent(f.db, eventInput());
  const ack = acknowledgeEvent(f.db, {
    event_id: queued.event.event_id, ack_status: "ACCEPTED",
    persisted_at: "2026-12-02T10:00:00.000Z", ledger_sequence: 42
  });
  assert.equal(ack.result, "OUTBOX_EVENT_ACKNOWLEDGED");
  assert.equal(listOutbox(f.db).length, 0);
  assert.equal(getAdapterStatus(f.db).delivered_events, 1);
  const duplicateAck = acknowledgeEvent(f.db, {
    event_id: queued.event.event_id, ack_status: "ACCEPTED",
    persisted_at: "2026-12-02T10:00:00.000Z", ledger_sequence: 42
  });
  assert.equal(duplicateAck.result, "ACK_ALREADY_RECORDED");
});
test("REJECTED ACK is retained for inspection but excluded from retry queue", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const queued = emitEvent(f.db, eventInput());
  const ack = acknowledgeEvent(f.db, {
    event_id: queued.event.event_id, ack_status: "REJECTED_INVALID"
  });
  assert.equal(ack.result, "OUTBOX_EVENT_RETAINED");
  assert.equal(listOutbox(f.db).length, 0);
  assert.equal(listOutbox(f.db, { include_rejected: true }).length, 1);
  assert.equal(getAdapterStatus(f.db).rejected_events, 1);
});
test("unsupported event type is rejected without outbox mutation", t => {
  const f = fixture(t);
  setRunContext(f.db, context());
  const result = emitEvent(f.db, eventInput({ event_type: "GATE_ACCEPTED" }));
  assert.equal(result.error, "UNSUPPORTED_EVENT_TYPE");
  assert.equal(listOutbox(f.db).length, 0);
});

test("dry-run Gate start requires matching AgFlow context and never starts an executor", async t => {
  const f = fixture(t);
  const { startGateDryRun, getGateExecutionStatus } = await import("../src/agchat-flow-adapter-core.mjs");
  const missing = startGateDryRun(f.db, {
    run_id: "run_test_001", gate_id: "gate_test_001", attempt: 1, mode: "DRY_RUN"
  });
  assert.equal(missing.error, "RUN_CONTEXT_NOT_FOUND");
  setRunContext(f.db, context());
  const started = startGateDryRun(f.db, {
    run_id: "run_test_001", gate_id: "gate_test_001", attempt: 1, mode: "DRY_RUN"
  });
  assert.equal(started.result, "DRY_RUN_STARTED");
  assert.equal(started.execution.status, "DRY_RUN_STARTED");
  assert.equal(started.execution.executor_started, false);
  const repeated = startGateDryRun(f.db, {
    run_id: "run_test_001", gate_id: "gate_test_001", attempt: 1, mode: "DRY_RUN"
  });
  assert.equal(repeated.result, "DRY_RUN_ALREADY_STARTED");
  assert.equal(getGateExecutionStatus(f.db, {
    run_id: "run_test_001", gate_id: "gate_test_001", attempt: 1
  }).execution.status, "DRY_RUN_STARTED");
});

test("dry-run adapter rejects every execution mode except DRY_RUN", async t => {
  const f = fixture(t);
  const { startGateDryRun } = await import("../src/agchat-flow-adapter-core.mjs");
  setRunContext(f.db, context());
  const result = startGateDryRun(f.db, {
    run_id: "run_test_001", gate_id: "gate_test_001", attempt: 1, mode: "EXECUTE"
  });
  assert.equal(result.error, "EXECUTION_MODE_NOT_SUPPORTED");
  assert.equal(getAdapterStatus(f.db).execution_enabled, false);
});
