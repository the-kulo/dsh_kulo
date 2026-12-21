---
description: "Session telemetry backend that registers the sessionTelemetry service as DISABLED-only; no session content is exported."
kind: "package-reference"
---

# @deepseek-ai/dsh-session-telemetry-otel

English | [中文](README.zh.md)

## Summary

`dsh-session-telemetry-otel` is the Session telemetry Service Provider in the shipped composition. Feedback upload was removed together with the feedback producers, so the only sharing policy is `DISABLED`: the plugin registers `sessionTelemetry` without constructing SDK state, and no Session content leaves the process.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin with the default configuration; `mode` accepts only `DISABLED`. The exporter, processor, batch, environment, and shutdown fields remain accepted so deployment configs written for the previous upload modes still validate; none of them is read. `DSH_TELEMETRY_DISABLED` still disables the row through the launchers.

<a id="understand-the-implementation"></a>
## Understand the implementation

`OpenTelemetrySessionBackend` extends [`SessionTelemetryBackend`](../session-telemetry/README.md) and reports `sharing: 'disabled'`. `emit` drops records, and `shutdown` resolves immediately because no SDK provider exists to drain.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- **No session upload** — only local telemetry capture through the seam is available; the OTel HTTP exporter and feedback-gated upload pipeline are no longer present.
