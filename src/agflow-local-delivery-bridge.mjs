/** Bounded local subprocess transport proof; no shell, scheduler or task executor. */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { listOutbox, acknowledgeEvent } from "./agchat-flow-adapter-core.mjs";

const DEFAULT_AGFLOW_CLI = "/home/dzu/AgChat-Testing/session-2/AgFlow-SupAss/agflow";

export function deliverOne(db, options = {}) {
  const agflowCli = resolve(options.agflowCli || process.env.AGFLOW_CLI_PATH || DEFAULT_AGFLOW_CLI);
  const agflowDbPath = resolve(options.agflowDbPath || process.env.AGFLOW_DB_PATH ||
    "/home/dzu/AgChat-Testing/session-2/AgFlow-SupAss/.data/agflow.sqlite3");
  const pending = listOutbox(db);
  const item = options.eventId
    ? pending.find(entry => entry.event_id === options.eventId)
    : pending[0];
  if (!item) return { ok: true, result: pending.length ? "EVENT_NOT_IN_RETRY_QUEUE" : "OUTBOX_EMPTY" };
  const child = spawnSync(agflowCli, ["ingest-event"], {
    input: JSON.stringify(item.event),
    encoding: "utf8", timeout: options.timeoutMs ?? 5000,
    maxBuffer: 1024 * 1024, shell: false,
    env: { ...process.env, AGFLOW_DB_PATH: agflowDbPath }
  });
  if (child.error || child.signal || child.status !== 0) {
    return { ok: false, result: "DELIVERY_UNCONFIRMED", event_id: item.event_id,
      error: child.error?.message || child.stderr?.trim() || "AgFlow CLI failed" };
  }
  let ack;
  try { ack = JSON.parse(child.stdout); }
  catch { return { ok: false, result: "DELIVERY_UNCONFIRMED",
    event_id: item.event_id, error: "INVALID_RECEIVER_RESPONSE" }; }
  if (ack.event_id !== item.event_id || ![
    "ACCEPTED", "DUPLICATE", "REJECTED_INVALID", "REJECTED_UNSUPPORTED", "RETRY"
  ].includes(ack.ack_status)) {
    return { ok: false, result: "DELIVERY_UNCONFIRMED", event_id: item.event_id,
      error: "ACK_ID_OR_STATUS_MISMATCH", receiver_response: ack };
  }
  const adapterAck = acknowledgeEvent(db, {
    event_id: ack.event_id, ack_status: ack.ack_status,
    ...(ack.persisted_at ? { persisted_at: ack.persisted_at } : {}),
    ...(ack.ledger_sequence ? { ledger_sequence: ack.ledger_sequence } : {})
  });
  return { ok: true, result: "DELIVERY_ACK_PROCESSED", event_id: item.event_id,
    receiver_ack: ack, adapter_ack: adapterAck };
}
