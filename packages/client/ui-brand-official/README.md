---
description: "Official DeepSeek Harness sidebar brand artwork for official client builds."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-official

English | [中文](README.zh.md)

## Summary

This package gives an `official` client build the DeepSeek Harness sidebar artwork. The shipped Web and Desktop compositions load it by default; other build profiles keep their existing branding. The empty hero carries no headline or whale animation in this fork.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The shipped Web and Desktop compositions already mount this plugin. `DSH_CLIENT_BUILD_PROFILE` selects which brand renders: an `official` build shows the official sidebar mark and name; any other value leaves the shell fallbacks in place. The plugin loads and validates in both cases; only the sidebar artwork registration is profile-gated.

### Replacing the brand

A deployment with its own identity leaves this package out and composes another package that occupies `sidebar.brand.mark` and `sidebar.brand.name`. Occupying a slot is the only composition route; the artwork identity is not configurable.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The two occupants install as one declaration-aware registration set: nested `ctx.slots.inject()` calls wait on the sidebar declaration, so the set works whether this row activates before or after the declarer, withdraws both occupants when the declaration collapses, and leaves no partial brand mix during HMR. The browser half is [`src/client/index.ts`](src/client/index.ts); the node half is an empty Loader seat. This fork renders no home-page whale frame and declares no `conversation.hero.frame` occupant.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-sidebar](../ui-sidebar/README.md) — declares `sidebar.brand.mark` and `sidebar.brand.name` and renders their fallbacks.
- [ui-conversation](../ui-conversation/README.md) — declares the hero seats.
- [Web client architecture](../../../docs/subsystems/web-client.md) — how browser plugin rows load and register slots.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation only; nothing here reaches a model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Sidebar branding only** — the fork keeps the official mark and wordmark; the home whale decoration and click animation were removed with the rest of the personal chrome.
