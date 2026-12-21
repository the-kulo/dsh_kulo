---
description: "会话遥测后端：以 DISABLED 唯一策略注册 sessionTelemetry 服务，不导出任何会话内容。"
kind: "package-reference"
---

# @deepseek-ai/dsh-session-telemetry-otel

[English](README.md) | 中文

## 摘要

`dsh-session-telemetry-otel` 是发布组合中的会话遥测服务提供方。反馈上传已随反馈生产者一并移除，因此唯一保留的共享策略是 `DISABLED`：插件只注册 `sessionTelemetry`，不构造 SDK 状态，也不会有会话内容离开进程。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

按默认配置挂载即可；`mode` 仅接受 `DISABLED`。exporter、processor、批处理、环境采集与关机时限等字段仍被接受，以便为此前上传模式编写的部署配置继续通过校验；这些字段都不会被读取。`DSH_TELEMETRY_DISABLED` 仍会通过启动器禁用该行。

<a id="understand-the-implementation"></a>
## 理解实现

`OpenTelemetrySessionBackend` 继承 [`SessionTelemetryBackend`](../session-telemetry/README.zh.md)，并报告 `sharing: 'disabled'`。`emit` 丢弃记录，`shutdown` 立即完成，因为不存在需要排空的 SDK provider。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **不再上传会话**——只保留经能力接缝的本地遥测采集；OTel HTTP 导出器与反馈触发的上传管线已不存在。
