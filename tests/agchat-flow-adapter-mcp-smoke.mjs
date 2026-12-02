import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const dir = mkdtempSync(join(tmpdir(), "agchat-flow-mcp-smoke-"));
const dbPath = join(dir, "mcp.sqlite");
const adapterPath = new URL("../src/agchat-flow-adapter-mcp.mjs", import.meta.url).pathname;
const transport = new StdioClientTransport({
  command: "/usr/local/bin/node",
  args: [adapterPath],
  cwd: dir,
  env: {
    HOME: "/home/dzu",
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    AGCHAT_FLOW_DB_PATH: dbPath
  },
  stderr: "inherit"
});
const client = new Client({ name: "agchat-flow-adapter-smoke", version: "1.0.0" });
function parse(result) {
  const text = (result.content || []).filter(x => x.type === "text").map(x => x.text).join("\n");
  return JSON.parse(text);
}
try {
  await client.connect(transport);
  const listed = await client.listTools();
  const names = listed.tools.map(t => t.name);
  for (const name of [
    "agchat_flow_set_context", "agchat_flow_emit_event",
    "agchat_flow_outbox", "agchat_flow_ack", "agchat_flow_status",
    "agchat_start_gate", "agchat_get_execution_status"
  ]) assert.ok(names.includes(name), "missing tool " + name);

  const context = parse(await client.callTool({
    name: "agchat_flow_set_context",
    arguments: {
      run_id: "run_mcp_smoke", gate_id: "gate_mcp_smoke", attempt: 1,
      acceptance_criteria: [{ id: "AC-1", description: "MCP adapter smoke test" }],
      heartbeat_interval_seconds: 30
    }
  }));
  assert.equal(context.result, "RUN_CONTEXT_SET");

  const queued = parse(await client.callTool({
    name: "agchat_flow_emit_event",
    arguments: {
      run_id: "run_mcp_smoke", gate_id: "gate_mcp_smoke", attempt: 1,
      event_type: "GATE_STARTED", payload: { gate_title: "MCP adapter smoke test" }
    }
  }));
  assert.equal(queued.result, "EVENT_DURABLY_QUEUED");

  const outbox = parse(await client.callTool({
    name: "agchat_flow_outbox", arguments: {}
  }));
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].event.event_id, queued.event.event_id);

  const ack = parse(await client.callTool({
    name: "agchat_flow_ack",
    arguments: {
      event_id: queued.event.event_id, ack_status: "ACCEPTED",
      persisted_at: new Date().toISOString(), ledger_sequence: 1
    }
  }));
  assert.equal(ack.result, "OUTBOX_EVENT_ACKNOWLEDGED");

  const status = parse(await client.callTool({
    name: "agchat_flow_status", arguments: {}
  }));
  assert.equal(status.pending_events, 0);
  assert.equal(status.delivered_events, 1);
  assert.equal(status.execution_enabled, false);

  const dryRun = parse(await client.callTool({
    name: "agchat_start_gate",
    arguments: {
      run_id: "run_mcp_smoke", gate_id: "gate_mcp_smoke", attempt: 1, mode: "DRY_RUN"
    }
  }));
  assert.equal(dryRun.result, "DRY_RUN_STARTED");
  assert.equal(dryRun.execution.executor_started, false);
  const executionStatus = parse(await client.callTool({
    name: "agchat_get_execution_status",
    arguments: { run_id: "run_mcp_smoke", gate_id: "gate_mcp_smoke", attempt: 1 }
  }));
  assert.equal(executionStatus.execution.status, "DRY_RUN_STARTED");
  console.log(JSON.stringify({ result: "PASS", tools: names, context: context.result,
    event: queued.result, ack: ack.result, status, dryRun: dryRun.result,
    executionStatus: executionStatus.execution.status }, null, 2));
} finally {
  try { await client.close(); } catch {}
  try { await transport.close(); } catch {}
  rmSync(dir, { recursive: true, force: true });
}
