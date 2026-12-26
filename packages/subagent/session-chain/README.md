---
description: "The Session Chain service: one manager Session drives a sequence or DAG of child tasks with signal-driven advancement."
kind: "package-reference"
---

# @deepseek-ai/dsh-session-chain

## Summary

`dsh-session-chain` adds `ctx.sessionChains`: one manager Session owns a chain of tasks, and each task runs in its own child Session through `ctx.subagents`. A chain may be linear (`a` then `b`) or a DAG (parallel branches joined by a dependent task). Successful tasks advance their dependents automatically; a task that fails after its retries blocks the chain and wakes the manager once. The manager is never polled.

Mount this package in any composition that mounts `dsh-subagent`, `dsh-session-projection`, and an Agent factory. The model-facing tools live in [`@deepseek-ai/dsh-tool-session-chain`](../tool-session-chain/README.md).

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

A chain is created from the manager Session's root Agent. `create()` appends `chain/created`, starts every ready task, and returns the chain view. A task prompt may contain `{{handoff}}`, which is replaced with the bounded summaries of the task's dependencies.

| Method | Purpose |
|---|---|
| `create(agent, request, signal?)` | Create one chain and start its ready tasks. |
| `status(agent, request?)` | Read one chain view. |
| `decide(agent, request, signal?)` | Apply `advance`, `retry`, `skip`, or `stop`. |
| `abort(agent, request?)` | Abort the chain and stop its live children. |

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `provider` | `spawn` | Registered `ctx.subagents` provider used for every child. |
| `maxRetries` | `3` | Retries after the first attempt for tasks without their own limit. |
| `maxTasks` | `32` | Maximum tasks one chain may hold. |
| `maxChains` | `16` | Maximum chains retained in one manager Session's projection. |
| `handoffChars` | `4000` | Maximum characters substituted into `{{handoff}}`. |
| `summaryChars` | `2000` | Maximum characters of one child summary retained in the projection. |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-session-chain) lists every accepted field.

### Signal, acknowledgement, and closure

The three handshake steps are runtime facts, not model messages:

1. **SIG** — the runtime records `chain/task/settled` when a child settles and advances or blocks from that fact.
2. **ACK** — the runtime records the accepted settlement in the manager log before it acts; a duplicate settlement is ignored by `(taskId, attempt)`.
3. **DONE** — `subagent/end` and the child's terminal `turn/end` establish quiescence; the next task starts only after the previous one is closed.

Only a blocked or completed chain wakes the manager, and it does so with one bounded `chain-signal` notice. A successful `auto` task wakes nobody.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Durable events and projection

Every chain fact is a `chain/*` Session event in the manager log. The `sessionChain` projection folds those events into the current chain states and exposes a bounded client view through `sessionChain`. The service reads the projection back after each append, so the runtime and the UI share one source of truth.

### Runtime ownership

`ChainRuntime` owns one chain's live children. It starts each ready task through `ctx.subagents.startActivation` with `delivery: 'caller'`, awaits the activation's result promise, and settles from that promise. A retry restarts the task with an incremented attempt; a terminal failure appends `chain/blocked`. The runtime serializes its transitions through `ChainJournal`, which appends and flushes the manager log.

### Recovery

On `agent/created` for a resumed manager, the service rebuilds runtimes for active chains. A task that was running is settled from its child's terminal `turn/end` when the child Session is readable; an unavailable child is treated as interrupted and follows the normal retry-or-block policy. A task that was between `retrying` and its next start is restarted.

### Cancellation

Disposing the manager Agent aborts every runtime for that Session. Aborting a chain aborts the runtime's signal, which stops every live child through the subagent seam.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [`@deepseek-ai/dsh-tool-session-chain`](../tool-session-chain/README.md) — the model-facing `chain_*` tools.
- [Subagent subsystem](../../../docs/subsystems/subagent.md) — the activation seam the chain composes.
- [Session projection subsystem](../../../docs/subsystems/session-projection.md) — the fold and client view contract.
- [Session Chain signal handshake note](../../../.agents/notes/implemented/architecture/2026-12-26-session-chain-signal-handshake.md) — why the chain advances from events rather than polling.

-----

<a id="model-experience"></a>
## Model Experience

### Chain tools

#### What the model sees

The sibling [`@deepseek-ai/dsh-tool-session-chain`](../tool-session-chain/README.md) registers `chain_create`, `chain_next`, `chain_status`, and `chain_abort`. Each result is the bounded chain view: identity, title, status, task list, and notice.

#### Token effect

One tool call per manager decision and one bounded result; successful `auto` tasks deliver no notice. Each task still costs its own child context, and a dependency's bounded summary rides the next task's prompt.

#### KV Cache effect

Child Sessions are independent, so a fixed task template keeps a reusable prefix across tasks. The manager's context grows only by the bounded notices it receives.

## Known Limitations and Deferred Work

- **No dynamic task tool** — `chain/task/added` is folded, but no service method or model tool appends a task to a live chain; create a new chain instead.
- **One active chain per manager** — `create()` rejects while another chain is active or blocked.
- **Recovery is best-effort** — a child Session that cannot be read is treated as interrupted, so a task that actually completed in the crash window may be retried.
- **Local only** — the runtime and its children live in the Host process; a chain does not continue on another machine.
- **`ask` advancement needs the manager** — an `ask` task's dependents start only after `chain_next({ decision: 'advance' })`.
- **Chain history is trimmed** — the projection keeps the newest `maxChains` chains, dropping the oldest settled ones.
