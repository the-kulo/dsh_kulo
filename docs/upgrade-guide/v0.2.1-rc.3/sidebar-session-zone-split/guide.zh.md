---
kind: upgrade-guide
description: "侧栏 session 区域从 @deepseek-ai/dsh-client-ui-workspace 拆分为 ui-zone-shell 与三个 zone 插件。"
---

# 侧栏 session 区域拆分为 zone 插件

[English](guide.md) | 中文

## 变更

在 v0.2.1-rc.3 及之前，侧栏 session 区域（工作区、轻问答、安全区）由一个插件 `@deepseek-ai/dsh-client-ui-workspace` 提供，并由它声明会话行槽（`sidebar.workspaces.session.menu.item`、`sidebar.workspaces.session.row.action`、`sidebar.session.row.leading|trailing|hover`）。现在拆分为：

- `@deepseek-ai/dsh-client-ui-zone-shell`：区域外壳，即 `sidebar.workspaces`、zone 列表、共享行槽、行操作/对话框与会话导航；
- `@deepseek-ai/dsh-client-ui-zone-workspace`、`@deepseek-ai/dsh-client-ui-zone-quick-qa`、`@deepseek-ai/dsh-client-ui-zone-secure`：每个 zone 一个插件；
- `@deepseek-ai/dsh-client-ui-session-list`：静态链接库，现在声明会话行槽并拥有共享的列表/行组件。

持久化的工作区视图状态从 `dsh.workspace.view.v5` 迁移到 `dsh.zone.workspace.view.v1`；轻问答、安全区与活跃 zone 分别使用新键 `dsh.zone.quickQa.view.v1`、`dsh.zone.secure.view.v1`、`dsh.zone.active.v1`。zone 成员判定不再回退到 `quick-qa`/`secure` agent preset：zone 由 Session 的 `zone` 投影标识，安全区额外使用 cwd 包含规则。

## 迁移

1. 在 `cordis.yml` / `cordis.patch.yml` 中，把 `ui-workspace` 条目替换为 `ui-zone-shell`、`ui-zone-workspace`、`ui-zone-quick-qa`、`ui-zone-secure`。`ui-session-list` 是静态库，不需要条目。
2. 更新任何 import `@deepseek-ai/dsh-client-ui-workspace/client` 的插件：zone 槽归属类型（`ZoneOwnerProps`、`ZoneParentInject`、`DirectoryFlowOwnerProps`）改从 `@deepseek-ai/dsh-client-ui-zone-shell/client` 引入；会话行槽类型与共享列表组件改从 `@deepseek-ai/dsh-client-ui-session-list` 引入。
3. 把 `tsconfig.json` 的 references 从 `../ui-workspace` 改为 `../ui-zone-shell`，zone 插件再各自添加 `../ui-zone-workspace` / `../ui-zone-quick-qa` / `../ui-zone-secure`。
4. 已保存的侧栏视图状态不会自动迁移。如需保留，把 `dsh.workspace.view.v5` 的字段（`groupBy`、`orderBy`、`groupExpansion`、`sessionOrderByAccount`、`archivedFilter`）拷贝到 `dsh.zone.workspace.view.v1`，把 `zoneListView['quick-qa'|'secure']` 拷贝到两个新的 zone 键，然后删除旧键。
5. 验证：运行 `pnpm run build`；打开 Web 端，确认三个 zone 标题渲染、展开一个会折叠另外两个，且工作区会话出现在其默认工作区下。
