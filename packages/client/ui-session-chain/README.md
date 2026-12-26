---
description: "Read-only Session Chain conversation view showing the newest chain and its task progress."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-session-chain

## Summary

The browser half of Session Chains. It registers one `conversation.view` tab, **Chain**, that reads the active Session's `sessionChain` projection and renders the newest chain: its title, status, notice, and each task's status, attempt count, dependencies, child Session, result, and failure. The tab is read-only.

Mount it beside `@deepseek-ai/dsh-client-ui-conversation`; the Host side lives in [`@deepseek-ai/dsh-session-chain`](../../subagent/session-chain/README.md).

## Table of Contents

- [Use this package](#use-this-package)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The plugin injects `slots` and `locale`. It registers the `session-chain` locale namespace and one keyed `conversation.view` entry with order 30, after the Chat and Trajectory views and beside the Agent Team history view.

The view shows the newest chain only; earlier chains remain in the projection and are reachable through the Session log.

## Model Experience

### Chain view

#### What the model sees

Nothing. The browser reads the `sessionChain` projection; the package adds no session event, no tool schema, and no prompt section.

#### Token effect

None. The view renders committed chain state and sends no model input.

#### KV Cache effect

None. The package registers no model-visible text or schema.

## Known Limitations and Deferred Work

- **Newest chain only** — the tab renders `chains.at(-1)`, not the full chain history.
- **Read-only** — decisions stay on the model's `chain_next` tool; the view has no retry, skip, or abort controls.
- **No live action feed** — the view follows the projection, so it updates when a chain event is committed, not while a child is streaming.
