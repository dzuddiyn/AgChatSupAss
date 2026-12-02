#!/usr/bin/env node
/**
 * AgChatSupAss -> AgFlow-SupAss contract v1.0 event producer.
 * Durable local outbox only: no task execution and no authoritative Gate decisions.
 */
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const CONTRACT = Object.freeze({
  schema_version: "1.0",
  ecosystem_id: "dzuAgC",
  technique_id: "AgChatSupAss",
  flow_id: "AgFlow-SupAss",
  producer: "AgChatSupAss"
});

const EVENT_TYPES = new Set([
  "RUN_STARTED", "GATE_STARTED", "GATE_PROGRESS", "HEARTBEAT",
  "GATE_BLOCKED_REPORTED", "GATE_COMPLETION_PROPOSED", "RUN_FAILED",
  "RUN_INTERRUPTED"
]);
const ACK_STATUSES = new Set([
  "ACCEPTED", "DUPLICATE", "REJECTED_INVALID", "REJECTED_UNSUPPORTED", "RETRY"
]);

function nowUtc() { return new Date().toISOString(); }
function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(
      key => JSON.stringify(key) + ":" + stableStringify(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}
function requireString(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " must be a non-empty string");
}
function validateIdentity(input) {
  requireString(input.run_id, "run_id");
  requireString(input.gate_id, "gate_id");
  if (!Number.isInteger(input.attempt) || input.attempt < 1) throw new Error("attempt must be a positive integer");
}
function validateContext(input) {
  validateIdentity(input);
  if (!Array.isArray(input.acceptance_criteria)) throw new Error("acceptance_criteria must be an array");
  if (!Number.isInteger(input.heartbeat_interval_seconds) ||
      input.heartbeat_interval_seconds < 1 || input.heartbeat_interval_seconds > 3600) {
    throw new Error("heartbeat_interval_seconds must be an integer from 1 to 3600");
  }
}
function validatePayload(type, payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("payload must be a JSON object");
  const fields = {
    GATE_STARTED: ["gate_title"],
    GATE_PROGRESS: ["summary"],
    GATE_BLOCKED_REPORTED: ["reason"],
    RUN_FAILED: ["error_code", "summary"],
    RUN_INTERRUPTED: ["reason"]
  };
  for (const field of (fields[type] || [])) requireString(payload[field], field);
  if (type === "HEARTBEAT") {
    if (!["ok", "degraded"].includes(payload.health)) throw new Error("HEARTBEAT.health must be 'ok' or 'degraded'");
    if (payload.activity !== undefined && typeof payload.activity !== "string") throw new Error("HEARTBEAT.activity must be a string");
  }
  if (type === "RUN_FAILED" && typeof payload.retryable !== "boolean") throw new Error("RUN_FAILED.retryable must be boolean");
  if (type === "GATE_COMPLETION_PROPOSED") {
    for (const field of ["acceptance_results", "evidence", "unresolved_blockers"]) {
      if (!Array.isArray(payload[field])) throw new Error(field + " must be an array");
    }
  }
  if (type === "GATE_BLOCKED_REPORTED" && payload.blocker_ref !== undefined && typeof payload.blocker_ref !== "string") {
    throw new Error("blocker_ref must be a string");
  }
  if (type === "RUN_STARTED") {
    for (const field of ["executor_session_ref", "workspace_ref"]) {
      if (payload[field] !== undefined && typeof payload[field] !== "string") throw new Error(field + " must be a string");
    }
  }
}

export function openStore(dbPath = process.env.AGCHAT_FLOW_DB_PATH ||
  new URL("../.data/agchat-flow-adapter.sqlite", import.meta.url).pathname) {
  const absolute = resolve(dbPath);
  mkdirSync(dirname(absolute), { recursive: true });
  const db = new DatabaseSync(absolute);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS contexts (
      run_id TEXT NOT NULL, gate_id TEXT NOT NULL, attempt INTEGER NOT NULL,
      context_json TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(run_id, gate_id, attempt)
    );
    CREATE TABLE IF NOT EXISTS run_sequences (
      run_id TEXT PRIMARY KEY, next_sequence INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox (
      event_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, gate_id TEXT NOT NULL,
      attempt INTEGER NOT NULL, sequence INTEGER NOT NULL, event_type TEXT NOT NULL,
      event_json TEXT NOT NULL,
      delivery_state TEXT NOT NULL DEFAULT 'PENDING'
        CHECK(delivery_state IN ('PENDING','RETRY','REJECTED_INVALID','REJECTED_UNSUPPORTED')),
      created_at TEXT NOT NULL, last_ack_json TEXT,
      UNIQUE(run_id, sequence)
    );
    CREATE TABLE IF NOT EXISTS gate_executions (
      run_id TEXT NOT NULL, gate_id TEXT NOT NULL, attempt INTEGER NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('DRY_RUN')),
      status TEXT NOT NULL CHECK(status IN ('DRY_RUN_STARTED','STOPPED')),
      started_at TEXT NOT NULL, stopped_at TEXT,
      PRIMARY KEY(run_id, gate_id, attempt)
    );
    CREATE TABLE IF NOT EXISTS delivered_events (
      event_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, gate_id TEXT NOT NULL,
      attempt INTEGER NOT NULL, sequence INTEGER NOT NULL, event_type TEXT NOT NULL,
      event_json TEXT NOT NULL,
      ack_status TEXT NOT NULL CHECK(ack_status IN ('ACCEPTED','DUPLICATE')),
      persisted_at TEXT NOT NULL, ledger_sequence INTEGER, acknowledged_at TEXT NOT NULL
    );
  `);
  return db;
}

export function setRunContext(db, input) {
  validateContext(input);
  const context = {
    schema_version: CONTRACT.schema_version,
    identity: {
      ecosystem_id: CONTRACT.ecosystem_id, technique_id: CONTRACT.technique_id,
      flow_id: CONTRACT.flow_id, run_id: input.run_id,
      gate_id: input.gate_id, attempt: input.attempt
    },
    acceptance_criteria: input.acceptance_criteria,
    heartbeat_interval_seconds: input.heartbeat_interval_seconds
  };
  const json = stableStringify(context);
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db.prepare(
      "SELECT context_json FROM contexts WHERE run_id=? AND gate_id=? AND attempt=?"
    ).get(input.run_id, input.gate_id, input.attempt);
    if (existing) {
      if (existing.context_json !== json) {
        db.exec("ROLLBACK");
        return { ok: false, error: "RUN_CONTEXT_CONFLICT" };
      }
      db.exec("COMMIT");
      return { ok: true, result: "RUN_CONTEXT_ALREADY_SET", context };
    }
    db.prepare("INSERT INTO contexts(run_id,gate_id,attempt,context_json,created_at) VALUES(?,?,?,?,?)")
      .run(input.run_id, input.gate_id, input.attempt, json, nowUtc());
    db.prepare("INSERT OR IGNORE INTO run_sequences(run_id,next_sequence) VALUES(?,1)").run(input.run_id);
    db.exec("COMMIT");
    return { ok: true, result: "RUN_CONTEXT_SET", context };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function emitEvent(db, input) {
  validateIdentity(input);
  if (!EVENT_TYPES.has(input.event_type)) return { ok: false, error: "UNSUPPORTED_EVENT_TYPE", event_type: input.event_type };
  validatePayload(input.event_type, input.payload);
  db.exec("BEGIN IMMEDIATE");
  try {
    const context = db.prepare(
      "SELECT 1 FROM contexts WHERE run_id=? AND gate_id=? AND attempt=?"
    ).get(input.run_id, input.gate_id, input.attempt);
    if (!context) {
      db.exec("ROLLBACK");
      return { ok: false, error: "RUN_CONTEXT_NOT_FOUND" };
    }
    const sequence = db.prepare("SELECT next_sequence FROM run_sequences WHERE run_id=?").get(input.run_id).next_sequence;
    const event = {
      schema_version: CONTRACT.schema_version,
      event_id: "evt_" + randomUUID().replaceAll("-", ""),
      event_type: input.event_type,
      occurred_at: nowUtc(),
      producer: CONTRACT.producer,
      identity: {
        ecosystem_id: CONTRACT.ecosystem_id, technique_id: CONTRACT.technique_id,
        flow_id: CONTRACT.flow_id, run_id: input.run_id, gate_id: input.gate_id,
        attempt: input.attempt, sequence
      },
      payload: input.payload
    };
    const eventJson = stableStringify(event);
    db.prepare(
      "INSERT INTO outbox(event_id,run_id,gate_id,attempt,sequence,event_type,event_json,created_at) VALUES(?,?,?,?,?,?,?,?)"
    ).run(event.event_id, input.run_id, input.gate_id, input.attempt, sequence,
      input.event_type, eventJson, event.occurred_at);
    db.prepare("UPDATE run_sequences SET next_sequence=? WHERE run_id=?").run(sequence + 1, input.run_id);
    db.exec("COMMIT");
    return { ok: true, result: "EVENT_DURABLY_QUEUED", event };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function listOutbox(db, options = {}) {
  const states = options.include_rejected
    ? ["PENDING", "RETRY", "REJECTED_INVALID", "REJECTED_UNSUPPORTED"]
    : ["PENDING", "RETRY"];
  const placeholders = states.map(() => "?").join(",");
  return db.prepare(
    `SELECT event_id,run_id,gate_id,attempt,sequence,event_type,event_json,delivery_state,created_at
     FROM outbox WHERE delivery_state IN (${placeholders}) ORDER BY run_id,sequence`
  ).all(...states).map(row => ({ ...row, event: JSON.parse(row.event_json) }));
}

export function acknowledgeEvent(db, input) {
  requireString(input.event_id, "event_id");
  if (!ACK_STATUSES.has(input.ack_status)) throw new Error("Unsupported ack_status");
  if (["ACCEPTED", "DUPLICATE"].includes(input.ack_status)) {
    requireString(input.persisted_at, "persisted_at");
    if (input.ledger_sequence !== undefined &&
        (!Number.isInteger(input.ledger_sequence) || input.ledger_sequence < 1)) {
      throw new Error("ledger_sequence must be a positive integer");
    }
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT * FROM outbox WHERE event_id=?").get(input.event_id);
    if (!row) {
      const delivered = db.prepare("SELECT event_id FROM delivered_events WHERE event_id=?").get(input.event_id);
      db.exec("COMMIT");
      if (delivered) return { ok: true, result: "ACK_ALREADY_RECORDED", event_id: input.event_id };
      return { ok: false, error: "OUTBOX_EVENT_NOT_FOUND" };
    }
    if (input.ack_status === "ACCEPTED" || input.ack_status === "DUPLICATE") {
      db.prepare(
        "INSERT INTO delivered_events(event_id,run_id,gate_id,attempt,sequence,event_type,event_json,ack_status,persisted_at,ledger_sequence,acknowledged_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)"
      ).run(row.event_id, row.run_id, row.gate_id, row.attempt, row.sequence,
        row.event_type, row.event_json, input.ack_status, input.persisted_at,
        input.ledger_sequence ?? null, nowUtc());
      db.prepare("DELETE FROM outbox WHERE event_id=?").run(input.event_id);
    } else {
      const state = input.ack_status === "RETRY" ? "RETRY" : input.ack_status;
      db.prepare("UPDATE outbox SET delivery_state=?,last_ack_json=? WHERE event_id=?")
        .run(state, stableStringify(input), input.event_id);
    }
    db.exec("COMMIT");
    return {
      ok: true,
      result: ["ACCEPTED", "DUPLICATE"].includes(input.ack_status)
        ? "OUTBOX_EVENT_ACKNOWLEDGED" : "OUTBOX_EVENT_RETAINED",
      event_id: input.event_id, ack_status: input.ack_status
    };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
}


export function startGateDryRun(db, input) {
  validateIdentity(input);
  if (input.mode !== "DRY_RUN") return { ok: false, error: "EXECUTION_MODE_NOT_SUPPORTED" };
  db.exec("BEGIN IMMEDIATE");
  try {
    const context = db.prepare(
      "SELECT context_json FROM contexts WHERE run_id=? AND gate_id=? AND attempt=?"
    ).get(input.run_id, input.gate_id, input.attempt);
    if (!context) {
      db.exec("ROLLBACK");
      return { ok: false, error: "RUN_CONTEXT_NOT_FOUND" };
    }
    const existing = db.prepare(
      "SELECT * FROM gate_executions WHERE run_id=? AND gate_id=? AND attempt=?"
    ).get(input.run_id, input.gate_id, input.attempt);
    if (existing) {
      db.exec("COMMIT");
      return {
        ok: true, result: "DRY_RUN_ALREADY_STARTED",
        execution: { ...existing, executor_started: false }
      };
    }
    const startedAt = nowUtc();
    db.prepare(
      "INSERT INTO gate_executions(run_id,gate_id,attempt,mode,status,started_at) VALUES(?,?,?,'DRY_RUN','DRY_RUN_STARTED',?)"
    ).run(input.run_id, input.gate_id, input.attempt, startedAt);
    db.exec("COMMIT");
    return {
      ok: true, result: "DRY_RUN_STARTED",
      execution: {
        run_id: input.run_id, gate_id: input.gate_id, attempt: input.attempt,
        mode: "DRY_RUN", status: "DRY_RUN_STARTED", started_at: startedAt,
        executor_started: false
      },
      note: "Dry-run handshake only; no browser, terminal, Desktop Commander or task executor was invoked."
    };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function getGateExecutionStatus(db, input) {
  validateIdentity(input);
  const row = db.prepare(
    "SELECT * FROM gate_executions WHERE run_id=? AND gate_id=? AND attempt=?"
  ).get(input.run_id, input.gate_id, input.attempt);
  return row
    ? { ok: true, execution: { ...row, executor_started: false } }
    : { ok: true, result: "NOT_STARTED", execution: null };
}

export function getAdapterStatus(db) {
  return {
    ok: true, component: "AgChatSupAss-AgFlow-Adapter",
    contract_version: CONTRACT.schema_version,
    pending_events: db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE delivery_state IN ('PENDING','RETRY')").get().n,
    rejected_events: db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE delivery_state IN ('REJECTED_INVALID','REJECTED_UNSUPPORTED')").get().n,
    delivered_events: db.prepare("SELECT COUNT(*) AS n FROM delivered_events").get().n,
    execution_enabled: false, dry_run_adapter_enabled: true, transport_connected: false
  };
}
export function closeStore(db) { db.close(); }
