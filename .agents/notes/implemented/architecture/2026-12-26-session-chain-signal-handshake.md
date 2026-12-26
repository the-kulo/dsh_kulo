# Agent Note: Session Chain signal handshake

Status: implemented

English | [中文](2026-12-26-session-chain-signal-handshake.zh.md)

## Problem

A manager Session that drives a sequence of similar tasks wants one task session per task: a fresh child keeps the context bounded and lets a failed task be retried without polluting the manager. The manager iterates levels 8, 9, and 10 of one objective, and a child can take minutes. The manager therefore has to learn when each child finished.

Polling is the obvious implementation and the obvious cost. `wait_agent` with a short timeout, repeated `list_agents`, or a scheduled reminder each produce a full model request over the manager's whole history, and every "still running" tool result stays in that history. A long chain spends most of its tokens checking.

A push signal removes the polling, but it has to be durable, idempotent, ordered, and recoverable. It also must not turn into a protocol the model has to speak: a SYN/ACK exchange that occupies model steps would cost more than the polling it replaces.

## Decision

A chain is one manager Session's durable task graph. `packages/subagent/session-chain` appends `chain/*` events to the manager log and folds them into the `sessionChain` projection. The manager Session is the only writer of the chain state; each child writes only its own Session log.

The handshake is transport, not conversation:

1. **SIG** — the runtime starts a child with `delivery: 'caller'`, awaits `SubagentActivation.result`, and appends `chain/task/settled`. No child model step is spent announcing completion.
2. **ACK** — the manager runtime records the accepted settlement before acting on it. The projection deduplicates by `(taskId, attempt)`, so a replayed settlement is a no-op.
3. **DONE** — `subagent/end` and the child's terminal `turn/end` establish quiescence. A dependent task starts only after the previous task's settlement is durable.

A successful task with `advance: 'auto'` starts its dependents immediately and wakes nobody. A task that exhausts its retries appends `chain/blocked` and delivers one bounded `chain-signal` notice to the manager's inbox; that notice is the only wake in the chain besides completion. `chain_next` applies the manager's `advance`, `retry`, `skip`, or `stop` decision.

`packages/subagent/tool-session-chain` exposes the model surface: `chain_create`, `chain_next`, `chain_status`, and `chain_abort`. The model sees a chain view, never a packet.

Recovery reads the projection on `agent/created`. A running task is settled from its child's terminal `turn/end` when the child Session is readable; an unavailable child is treated as interrupted and follows the same retry-or-block policy. A task between `retrying` and its next start is restarted.

## Alternatives considered

**Poll with `wait_agent` or `list_agents`.** Each check is a full model request over the manager history, and the history grows with every check. The chain already knows when a child settles, so a poll adds cost without information.

**Make the handshake model-visible.** A SYN/ACK exchange in the conversation costs model steps on both sides and invites the model to restate or duplicate state. The transport fact is durable and does not need the model.

**Await every child in one manager turn, as `ralph` does.** This is the cheapest form and remains valid for a single short run. It keeps the manager turn open for the whole chain, so the user cannot steer between tasks and a restart loses the wait. The chain keeps the same cheap transport but lets the manager turn end between tasks.

**Reuse the Team task board and add a completion wake.** The board already has a durable journal, revisions, and `blocked_by`. Its completion does not wake the owner, so a bridge is still needed, and the board's semantics are multi-owner rather than one manager's ordered chain. The chain keeps its own ledger and reuses the same revision/CAS shape.

**Run the whole chain as a `workflow` script.** A script fans out within one turn and returns one result. It does not give each task a durable, separately resumable Session, and it cannot survive a Host restart between tasks.

## Consequences

The manager pays one model request per blocked or completed chain, not per poll. Every settlement is durable and idempotent, so a restart does not lose or double-advance a task. A failed child is retried up to the configured count and then blocks the chain, which keeps a linear chain from silently skipping work.

The chain owns a new projection key, a new Session event family, and a runtime that must be disposed with its manager. Recovery is best-effort: a child Session that cannot be read is retried even if it completed in the crash window. One manager Session holds one active chain, and a task cannot be appended to a live chain; both are deliberate bounds for the first implementation.

## Testing

`packages/subagent/session-chain/tests/state.spec.ts` covers the pure fold: generated ids, graph validation, readiness, retry, block, and resume. `tests/chain.spec.ts` drives the real Agent loop, subagent runtime, JSONL persistence, and a scripted provider through automatic advancement, retry exhaustion, manager retry, parallel join, and `ask` advancement.
