---
description: "Model-facing chain_create, chain_next, chain_status, and chain_abort tools over ctx.sessionChains."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-session-chain

## Summary

This package registers the model-facing Session Chain tools. Use it beside [`@deepseek-ai/dsh-session-chain`](../session-chain/README.md) when the model should be able to turn one objective into a chain of child tasks, inspect the chain, and decide on a blocked chain. It registers no content of its own.

## Table of Contents

- [Use this package](#use-this-package)
- [Tools](#tools)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin in the same scope as the chain service. It injects `tools` and `sessionChains`; omitting the service fails the plugin load.

### Tools

| Tool | Purpose |
|---|---|
| `chain_create` | Create a chain from a title and a task list; ready tasks start immediately. |
| `chain_next` | Apply `advance`, `retry`, `skip`, or `stop` to a chain. |
| `chain_status` | Read the current chain and task statuses. |
| `chain_abort` | Abort the chain and stop its live children. |

`chain_create` accepts `title`, `tasks`, and an optional `maxRetries`. Each task has `id`, `prompt`, `dependsOn`, `advance` (`auto` or `ask`), and `maxRetries`. A prompt may contain `{{handoff}}`, which receives the bounded summaries of its dependencies. Tasks without dependencies start together.

`chain_next` takes `chainId`, `decision`, and optional `taskId` and `note`. `advance` starts ready dependents after an `ask` task; `retry` restarts a failed task; `skip` marks a task skipped so its dependents can run; `stop` aborts the chain.

## Model Experience

### Chain tool results

#### What the model sees

Each tool returns the chain view: identity, title, status, the bounded task list, and an optional notice. The `chain_create` result states the chain started; the `chain_next` result states the new status.

#### Token effect

One tool call per chain transition decision, plus the bounded chain view. The manager is not woken for successful `auto` tasks.

#### KV Cache effect

The tool schemas are stable while the plugin is mounted. Results append after the reusable request prefix.

## Known Limitations and Deferred Work

- **No task append** — a new task requires a new chain.
- **One chain per manager** — a second `chain_create` fails while a chain is active or blocked.
- **Decision scope** — `retry` and `skip` require a `taskId`; the tool cannot reorder dependencies.
