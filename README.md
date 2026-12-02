# AgChatSupAss

**AgChatSupAss** is the SuperAssistant-specific implementation of the AgChat technique within the **dzuAgC** ecosystem. It provides the ChatGPT Chat Mode ↔ local MCP tooling workflow and acts as the technique-side integration/execution component.

The project records its implementation, validated workflows, research, architecture decisions, test evidence and operational constraints. It is not the ecosystem-wide architecture authority; that role belongs to [dzuAgC](https://github.com/dzuddiyn/dzuAgC).

## Position in dzuAgC

    dzuAgC                         Architecture governance / standards
      |
      +-- AgChatSupAss             SuperAssistant-specific technique implementation
      |      |
      |      +-- reports run and Gate events
      |
      +-- AgFlow-SupAss            Dedicated execution lifecycle manager
             |
             +-- Run / Gate state, durable event ledger, ACK, watchdog, recovery

**Architecture principle:** Independent technique. Dedicated flow. Optional global orchestration.

- AgChatSupAss owns the SuperAssistant integration and technique-side execution interaction.
- [AgFlow-SupAss](https://github.com/dzuddiyn/AgFlow-SupAss) owns the lifecycle and authoritative state for runs and Gates managed by this flow.
- The two repositories remain separate implementations and communicate through an explicit, versioned interface contract.
- [AgOrch](https://github.com/dzuddiyn/AgOrch) is a reserved future global coordination layer. It is not part of the current implementation scope.

## Current validated direction

The validated V1 baseline is **ChatGPT Chat Mode + MCP SuperAssistant + Desktop Commander**:

ChatGPT Go (same conversation) → MCP SuperAssistant browser extension → local MCP proxy → Desktop Commander → disposable local workspace

The objective is to prove that the original ChatGPT conversation can repeatedly discover and invoke local tools, read and modify files, run a controlled test, and receive verifiable results (stdout, stderr, exit code, Git status/diff) without duplicate execution or loss of conversation continuity.

**Do not install or integrate ChatCMD or CoS now.** TEST A has passed for the agreed V1 PoC scope; evaluate another runtime only if a concrete implementation task exposes a gap.

## Start here

- [Agent instructions (AGENTS.md)](AGENTS.md)
- [Detailed research, architecture decisions and roadmap](docs/AGCHAT-RESEARCH-AND-PLAN.md)
- [SuperAssistant development method on Xubuntu: RDC, CDP, GUI and MCP setup](docs/AGCHAT-WORKING-METHOD.md)
- [TEST A execution and acceptance plan](docs/TEST-A-PLAN.md)
- [TEST 43 — SuperAssistant proxy + Orchestrator E2E result](docs/TEST-43-PROXY-ORCHESTRATOR-RESULTS.md)
- [TEST 44 — controlled command, failure and duplicate guard](docs/TEST-44-COMMAND-FAILURE-DUPLICATE-RESULTS.md)
- [TEST 45 — workspace filesystem boundary](docs/TEST-45-WORKSPACE-BOUNDARY-RESULTS.md)
- [TEST 46 — practical coding loop](docs/TEST-46-PRACTICAL-CODING-LOOP-RESULTS.md)
- [TEST 47 — ChatGPT long-paste threshold](docs/TEST-47-LONG-PASTE-THRESHOLD.md)
- [AgFlow-SupAss interface contract](https://github.com/dzuddiyn/AgFlow-SupAss/blob/main/docs/INTERFACE-CONTRACT-v0.1.md)
- [AgFlow-SupAss integration boundary](docs/AGFLOW-SUPASS-INTEGRATION.md)
- [AgFlow event adapter PoC v0.1](docs/AGFLOW-EVENT-ADAPTER-POC-v0.1.md)

## AgChatSupAss ↔ AgFlow-SupAss boundary

AgChatSupAss is the technique-side event producer/integration endpoint. It reports observable execution facts and evidence; it does not independently declare the authoritative Gate state.

The interface contract defines:
- Event envelope and schema version.
- Ecosystem, technique, flow, run, Gate and attempt identity.
- Event IDs and per-run sequence numbers for idempotency and ordering.
- Durable-receipt ACK semantics.
- Heartbeat and execution lifecycle events.
- Gate completion proposals and evidence references.
- AgFlow-owned validation and authoritative Gate outcomes.

An ACK confirms durable event receipt only. AgFlow-SupAss decides whether a Gate is accepted, blocked, rejected or still awaiting evidence. The canonical contract is maintained in the AgFlow-SupAss repository; implementation details must not silently diverge between repositories.

## Project boundaries

- ChatGPT Chat Mode is the AI reasoning/control surface; local tools provide the hands and feet.
- The initial target is one task in one full ChatGPT conversation/session.
- Open Browser Agent (OBA) is outside AgChatSupAss scope.
- Do not build a new reviewer, moderator, coordinator, worker pool, task manager, trace system, approval ledger, or orchestration framework when an existing product already provides the required capability.
- Multi-agent, independent reviewer, personal AI workforce, and automatic resume are not MVP requirements.
- Do not use multiple chats, agents, or tools to evade provider usage limits, entitlements, or safety policies.
- The Xubuntu PC is dedicated to development and experimentation. Host-level command execution is acceptable for the PoC when actions are understood and non-destructive; do not require a container/VM solely as a formality.
- Keep sensible safeguards: avoid destructive system/disk commands, protect credentials and important data, and inspect Git changes. Add stronger isolation only when a concrete risk or use case justifies it.
- AgFlow-SupAss is a separate repository and lifecycle manager; do not embed its internal implementation here.

## Status

- Research and architecture direction: documented from the available project discussions and prior decisions.
- TEST A: **PASS for the agreed V1 PoC scope, with documented limitations.** Session 0/1/2 PASS; Test 43 proxy E2E PASS; Test 44 controlled execution PASS (duplicate exit-status telemetry incomplete); Test 45 filesystem allow-list boundary PASS; Test 46 practical coding loop PASS (four unit tests, exit 0, read-back verified). Generic transport exactly-once, proxy reconnect recovery and OS-level shell isolation are not claimed. Test 47 also identified a ChatGPT composer clipboard-paste threshold: 9,999 characters remains inline, while 10,000 becomes a text attachment; use an 8,000-character conservative paste ceiling.
- ChatCMD / CoS: **deferred unless the current validated workflow exposes a concrete gap**.
- Permanent Xubuntu installation or SSD formatting: **not authorised by this documentation**; wait for an explicit user decision.
- AgFlow-SupAss interface: **contract v0.1 proposed; AgChat-side event adapter PoC v0.1 implemented and tested locally over MCP stdio; AgFlow receiver, Worker bridge and end-to-end validation pending**.

## Source of Truth policy

This repository records accepted decisions, constraints, research findings, test evidence, and changes in status. Distinguish clearly between:
- **Confirmed** — directly verified by a test or authoritative source.
- **Accepted decision** — chosen direction, not necessarily proven in operation.
- **Hypothesis / pending validation** — plausible but not yet demonstrated.
- **Deferred / out of scope** — deliberately not part of the current phase.

Do not convert a planned test into a claimed success. Update the detailed documents when evidence changes the decision.
