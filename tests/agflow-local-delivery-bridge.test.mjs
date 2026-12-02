import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  openStore, closeStore, setRunContext, emitEvent, listOutbox,
  getAdapterStatus, acknowledgeEvent
} from "../src/agchat-flow-adapter-core.mjs";
import { deliverOne } from "../src/agflow-local-delivery-bridge.mjs";

const AGFLOW = resolve("../AgFlow-SupAss/agflow");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "agflow-delivery-"));
  const adapterDb = join(dir, "adapter.sqlite");
  const receiverDb = join(dir, "receiver.sqlite");
  const db = openStore(adapterDb);
  t.after(() => {
    try { closeStore(db); } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  const submitted = spawnSync(AGFLOW, ["submit-test", "--request-key", "bridge-fixture-" + Date.now() + "-" + Math.random()], {
    encoding: "utf8", env: { ...process.env, AGFLOW_DB_PATH: receiverDb }
  });
  assert.equal(submitted.status, 0, submitted.stderr);
  const created = JSON.parse(submitted.stdout);
  setRunContext(db, {
    run_id: created.run.run_id, gate_id: created.gate.gate_id,
    attempt: 1, acceptance_criteria: [], heartbeat_interval_seconds: 30
  });
  return { db, receiverDb, runId: created.run.run_id, gateId: created.gate.gate_id };
}

function queueProgress(db, runId, gateId, summary = "local bridge proof") {
  return emitEvent(db, {
    run_id: runId, gate_id: gateId, attempt: 1,
    event_type: "GATE_PROGRESS", payload: { summary }
  });
}

test("local subprocess bridge delivers event and processes post-commit ACCEPTED ACK", t => {
  const f = fixture(t);
  const queued = queueProgress(f.db, f.runId, f.gateId);
  const result = deliverOne(f.db, { agflowCli: AGFLOW, agflowDbPath: f.receiverDb });
  assert.equal(result.result, "DELIVERY_ACK_PROCESSED");
  assert.equal(result.receiver_ack.ack_status, "ACCEPTED");
  assert.equal(result.adapter_ack.result, "OUTBOX_EVENT_ACKNOWLEDGED");
  assert.equal(listOutbox(f.db).length, 0);
  assert.equal(getAdapterStatus(f.db).delivered_events, 1);
  assert.equal(result.event_id, queued.event.event_id);
});

test("lost first ACK followed by retry receives DUPLICATE without duplicate ledger receipt", t => {
  const f = fixture(t);
  const queued = queueProgress(f.db, f.runId, f.gateId);
  const first = spawnSync(AGFLOW, ["ingest-event"], {
    input: JSON.stringify(queued.event), encoding: "utf8",
    env: { ...process.env, AGFLOW_DB_PATH: f.receiverDb }
  });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).ack_status, "ACCEPTED");
  const retry = deliverOne(f.db, { agflowCli: AGFLOW, agflowDbPath: f.receiverDb });
  assert.equal(retry.receiver_ack.ack_status, "DUPLICATE");
  assert.equal(retry.adapter_ack.result, "OUTBOX_EVENT_ACKNOWLEDGED");
  assert.equal(listOutbox(f.db).length, 0);
  const ledger = spawnSync(AGFLOW, ["ledger", f.runId], {
    encoding: "utf8", env: { ...process.env, AGFLOW_DB_PATH: f.receiverDb }
  });
  assert.equal(JSON.parse(ledger.stdout).events.filter(x => x.action === "AGCHAT_EVENT_RECEIVED").length, 1);
});

test("transport failure leaves event in durable outbox", t => {
  const f = fixture(t);
  queueProgress(f.db, f.runId, f.gateId);
  const result = deliverOne(f.db, {
    agflowCli: join(tmpdir(), "missing-agflow-cli"),
    agflowDbPath: f.receiverDb, timeoutMs: 1000
  });
  assert.equal(result.result, "DELIVERY_UNCONFIRMED");
  assert.equal(listOutbox(f.db).length, 1);
  assert.equal(getAdapterStatus(f.db).delivered_events, 0);
});

test("sequence-gap RETRY retains event; delivery succeeds after missing sequence arrives", t => {
  const f = fixture(t);
  const one = queueProgress(f.db, f.runId, f.gateId, "sequence one");
  const two = queueProgress(f.db, f.runId, f.gateId, "sequence two");

  const gap = deliverOne(f.db, {
    agflowCli: AGFLOW, agflowDbPath: f.receiverDb, eventId: two.event.event_id
  });
  assert.equal(gap.receiver_ack.ack_status, "RETRY");
  assert.equal(gap.adapter_ack.result, "OUTBOX_EVENT_RETAINED");
  assert.equal(listOutbox(f.db).length, 2);

  const first = deliverOne(f.db, { agflowCli: AGFLOW, agflowDbPath: f.receiverDb });
  assert.equal(first.receiver_ack.ack_status, "ACCEPTED");
  const second = deliverOne(f.db, { agflowCli: AGFLOW, agflowDbPath: f.receiverDb });
  assert.equal(second.receiver_ack.ack_status, "ACCEPTED");
  assert.equal(second.event_id, two.event.event_id);
  assert.equal(listOutbox(f.db).length, 0);
  assert.equal(listOutbox(f.db, { include_rejected: true }).length, 0);
  assert.ok(one.event.identity.sequence < two.event.identity.sequence);
});
