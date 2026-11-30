---
kind: upgrade-guide
description: "技能市场 Remote 端点 skillMarket/install 重命名为 skillMarket/installSkill。"
---

# 技能市场 install 端点重命名

[English](guide.md) | 中文

## 变更

在 v0.2.1-rc.3 及之前，技能市场 Remote 命名空间导出 `skillMarket/install`（HTTP `POST /api/skillMarket/install`，参数 `{ url, name }`）。该方法名与客户端 Remote 命名空间服务的内部成员冲突，挂载 `skillMarket` 贡献会抛错，导致 `@deepseek-ai/dsh-api-remotes` 无法激活：Web 端报告缺少 `remote.skillMarket`，设置 → 技能页始终无法加载。该端点重命名为 `skillMarket/installSkill`。直接调用旧端点的 HTTP/RPC 调用方受影响；随 Web 客户端在同一改动中更新。

## 迁移

1. 调用 `POST /api/skillMarket/install` 的地方改为调用 `POST /api/skillMarket/installSkill`，载荷仍为 `{ args: { url, name } }`。
2. 调用 `ctx.remote.skillMarket.install(url, name)` 的客户端代码改为调用 `ctx.remote.skillMarket.installSkill(url, name)`。
3. 验证：运行 `pnpm dsh web --port 0 --no-open`，打开打印出的 URL，确认设置 → 技能渲染出仓库列表，而不是插件加载失败报告。
