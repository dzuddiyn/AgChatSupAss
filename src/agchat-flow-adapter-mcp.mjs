#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  openStore, closeStore, setRunContext, emitEvent,
  listOutbox, acknowledgeEvent, getAdapterStatus, startGateDryRun, getGateExecutionStatus
} from "./agchat-flow-adapter-core.mjs";

const db = openStore();
const server = new McpServer({
  name: "agchat-flow-adapter",
  version: "0.1.0"
});

function reply(value, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], isError };
}
function safe(fn) {
  return async args => {
    try { return reply(fn(args)); }
    catch (error) { return reply({ ok: false, error: "ADAPTER_ERROR", message: String(error) }, true); }
  };
}

server.registerTool("agchat_flow_set_context", {
  description: "Persist an AgFlow-issued RUN_CONTEXT for one Run/Gate/attempt. Idempotent; conflicts are rejected.",
  inputSchema: {
    run_id: z.string().min(1),
    gate_id: z.string().min(1),
    attempt: z.number().int().positive(),
    acceptance_criteria: z.array(z.unknown()),
    heartbeat_interval_seconds: z.number().int().min(1).max(3600)
  }
}, safe(args => setRunContext(db, args)));

server.registerTool("agchat_flow_emit_event", {
  description: "Validate and durably queue one AgChatSupAss lifecycle event. This does not transmit or execute work.",
  inputSchema: {
    run_id: z.string().min(1),
    gate_id: z.string().min(1),
    attempt: z.number().int().positive(),
    event_type: z.enum([
      "RUN_STARTED", "GATE_STARTED", "GATE_PROGRESS", "HEARTBEAT",
      "GATE_BLOCKED_REPORTED", "GATE_COMPLETION_PROPOSED",
      "RUN_FAILED", "RUN_INTERRUPTED"
    ]),
    payload: z.record(z.string(), z.unknown())
  }
}, safe(args => emitEvent(db, args)));

server.registerTool("agchat_flow_outbox", {
  description: "List durable unsent events. Rejected events are hidden unless include_rejected is true.",
  inputSchema: { include_rejected: z.boolean().optional() }
}, safe(args => listOutbox(db, args)));

server.registerTool("agchat_flow_ack", {
  description: "Record an AgFlow ACK. Only ACCEPTED or DUPLICATE moves an event from outbox to delivered archive; RETRY retains it.",
  inputSchema: {
    event_id: z.string().min(1),
    ack_status: z.enum(["ACCEPTED", "DUPLICATE", "REJECTED_INVALID", "REJECTED_UNSUPPORTED", "RETRY"]),
    persisted_at: z.string().optional(),
    ledger_sequence: z.number().int().positive().optional()
  }
}, safe(args => acknowledgeEvent(db, args)));

server.registerTool("agchat_start_gate", {
  description: "Accept an AgFlow-authorized Gate start request in DRY_RUN mode only. Records a local dry-run handshake; it never launches an executor or browser action.",
  inputSchema: {
    run_id: z.string().min(1),
    gate_id: z.string().min(1),
    attempt: z.number().int().positive(),
    mode: z.literal("DRY_RUN")
  }
}, safe(args => startGateDryRun(db, args)));

server.registerTool("agchat_get_execution_status", {
  description: "Read the dry-run execution adapter state for one Run/Gate/attempt. No executor is launched.",
  inputSchema: {
    run_id: z.string().min(1),
    gate_id: z.string().min(1),
    attempt: z.number().int().positive()
  }
}, safe(args => getGateExecutionStatus(db, args)));

server.registerTool("agchat_flow_status", {
  description: "Show adapter contract version and outbox/delivery counts. Execution and transport are disabled in this PoC.",
  inputSchema: {}
}, safe(() => getAdapterStatus(db)));

const transport = new StdioServerTransport();
await server.connect(transport);
process.on("SIGINT", () => { closeStore(db); process.exit(0); });
process.on("SIGTERM", () => { closeStore(db); process.exit(0); });
