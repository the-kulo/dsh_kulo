# 个人定制 DSH（kulo）

这是基于 **DeepSeek Harness** 的个人定制版，在原项目之上做了一组面向个人工作流的功能改造，并裁剪为「代码 + 配置 + agent 约束」的精简仓库。

## Fork 基线

- 上游项目：[`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness)
- 当前上游版本：**v0.3.0-rc.3**
- 当前基线提交：`181d6850ad`（2026-12-16，`dsh-v0.3.0-rc.3` 合并 PR #10635）
- 上一基线上游版本：**v0.2.1-rc.3**，基线提交 `22ddee3792`（2026-10-23，merge PR #7075）
- 本仓库：[`the-kulo/dsh_kulo`](https://github.com/the-kulo/dsh_kulo)

## 分支

| 分支 | 内容 |
|---|---|
| `kulo-slim` | 精简版：源码 + 配置 + agent 约束（当前主用，约 7100 文件） |
| `feat/personal-cordis-workspace` | 完整版：含测试、文档、快照（约 19000 文件，用于回取测试） |
| `upgrade/0.3.0-rc.3` | 0.3.0-rc.3 升级分支：以上游 v0.3.0-rc.3 为基线重新移植全部个人模块（见下方「0.3.0 升级适配」） |

## 0.3.0 升级适配（2026-12）

升级策略：**rebase 到上游 v0.3.0-rc.3**。上游代码为目标基线，再逐个移植个人模块。升级分支保留了上游的测试、文档与构建脚本（未做精简裁剪），个人模块的源码目录与包名不变，因此 `~/.dsh/profiles/web/cordis.patch.yml` 里已有的个人行可以继续按 id / 包名挂载。

### 底座适配

- **Session 拆分**：`ctx.sessions`（`core/session-store`）与 `ctx.sessionData`（`core/session-data`）分离；projection 注册改为 await 句柄。个人 projection（discussion-room、token usage）按新接口改写。
- **工具执行器 → 工具注册表**：`tool-subagent` 委派工具、`ui-qa`、`webhook-wecom` 等按 `setRoot` / `register` 契约适配。
- **Agent 创建注册表**：`ctx.agents` 取代私有 `createAgent`；讨论室 / 团队相关代码改走 `ctx.agents` 与 `ctx.subagents`。
- **客户端包动态插件化**：客户端代码改为 `.../client` 子路径导入；`ui-session-list` 作为共享库内联进 zone 插件（`INLINE_SAFE`），不再作为 module-table 入口。
- **React 19**、Cordis 4.2（`ctx.emit` 聚合抛错）。
- 组合行（`packages/bundle/base|cordis.patch.yml`、`packages/bundle/web-app/cordis.patch.yml`、presets）已补个人行；`ui-zone-*` 三行替换上游 `ui-workspace` 行。

### 模块级取舍

- **智能体团队**：上游已把 `experimental/agent-team` 转正为 `packages/team/agent-team` + `packages/client/ui-agent-team`。个人历史页签（`TeamHistoryView`）作为小补丁移植到上游 `client/ui-agent-team`，个人整包 `experimental/client-ui-agent-team` 已删除，不再维护双实现。上游 `agentTeam` 投影不再带 members 字段，历史页签成员列表改读 `subagentCatalog` + 运行态 Session（成员 phase/error 无数据来源，属降级）。
- **MCP 设置页**：改为消费上游 `mcp/mcp-manager`（`ctx.mcpManager.register()`）的薄适配层，只保留「设置 servers 列表 → canonical diff reconcile → Remote servers()/setServers() → `mcp/changed`」；组合里 `mcp-settings` 行与 `mcp-manager` 同层（web-app）。
- **技能市场**：改用 rc3 `skills` 注册表（移除 `skills.refresh()`，由 fs provider watcher 负责失效；`SkillLayout` 删除后按 `basename(path) === 'SKILL.md'` 判定目录/单文件）。
- **Token 用量统计**：沿用 rc3 `session-query` 的新查询接口 + `tokenUsage` 投影，不再全量重扫；`usageDashboard` Remote 命名空间与设置页保留。
- **多模型讨论室**：Host 侧改用 `@deepseek-ai/dsh-session-store` 的 `appendPluginRecord` / `pluginRecordOf`（rc3 已从 `dsh-session` 迁出）；团队根判定改用 `ctx.subagents.rootOf(agent) === agent`；`startActivation` 的 `request` 字段按 rc3 扁平化。
- **自动关机**：Host 实验性包仍按原设计由 profile 显式挂载（id `auto-shutdown`），未挂载时设置卡片隐藏。
- **Locale 政策**：`scripts/shipped-locales.ts` 的 `SHIPPED_LOCALE_IDS` 为 `['en', 'zh']`；内置字典保留 8 语言数据（可被 language-pack 使用），选择器只提供 zh/en；个人新增的 UI 文案已补齐到 8 个字典以通过类型约束。

### 个人 UI 回归（2026-12-21）

升级时暂时回落为上游 UI 的个人交互已重新接回，并保持在 rc3 新的组件结构上：

- `ui-model-selection`：`ModelSelect` 的推理强度面板改为个人版 `EffortSlider` 旋钮（Codex 风格：填充止于旋钮圆心、普通档位纯色填充、最高档转为蓝→紫罗兰渐变并隐去刻度点，标题显示当前档位、下方标注模型名；停靠点来自模型声明的等级；单等级模型保留可勾选行；未选择等级时停在起点并显示默认文案）。rc3 的根菜单/模型面板结构、`off` 隐藏规则、详情面板槽位等能力保持不变；`model-select.client.spec.tsx` 的 effort 用例改为旋钮语义，`EffortSlider.spec.tsx` 保留。
- `ui-settings-models`：Models 页重新提供「刷新模型」按钮（调用 `llm.refreshModels`，汇总新增数量与失败路由），并把刷新发现的模型写回已声明列表的 pi-ai 路由（`syncDiscoveredModels`，容量取端点公布值或路由默认值）；Provider 卡片对运行目录中多出、但存储列表未列的模型显示提示和「加入列表」按钮。`store.ts` 的 `runtimeModels`、`operations.ts` 的 `refreshModels` 沿用升级时已移植的版本。
- 对应测试已补齐：`provider-form.client.spec.tsx` 增加「models refresh」三例；`model-select.client.spec.tsx` 的 effort 用例改为旋钮语义；`ui-settings-models` 的测试 mock 补上 `remote.models.catalog`。

### 个人 UI 同步第二批（2026-12-21）

按用户确认，把第一批清单外的个人 UI 调整继续接回新版：

- **反馈与遥测移除**：删除 `packages/client/ui-message-feedback`、`packages/feedback/`（`command-feedback`、`message-feedback`）三个包；`packages/session/session-telemetry-otel` 重写为 DISABLED-only 后端（保留旧配置字段以便校验，不再构造 SDK、不再上传）；`ui-settings-account` 移除意见反馈入口、`contact-url`/`contact-config` 与 `contactFormUrl`/`contactSource` 配置；`ui-commands`/`interaction/commands` 移除 `feedback` 内置指令；`session-log-export` 移除 Header 反馈菜单；remotes、bundle 行、tsconfig、`pnpm-lock.yaml`、liveshare 端点分类/可分享目录、`cordis-host-runner`/`cordis-client-runner` 目录与 `dsh-doc` 包清单同步更新；反馈相关测试与 e2e 文件删除或改写。`hero` 标题、账号头像/通知栈等 `ui-settings-account` 个人改造不在本批。
- **设置面板放大与内容缩放**：`ui-settings-general/SettingsRoot` 的 `ContentScaler` 把内容栏里的页面从 800px 设计宽度按可用宽度等比缩放；面板从 824×800 放大到 1200×880；`--dsh-settings-content-inset` / `--dsh-settings-action-inset` 变量与移动端覆盖接回；`navIcon` 为账号、通用、模型、模型网关、模型池、插件、技能、MCP、Token 用量、Git 等个人分区提供语义图标。
- **侧栏 chrome 精简**：`ui-sidebar` 移除品牌行（本地构建号徽标、品牌名与品牌新建会话快捷方式）、新建会话行、面板「更多」菜单、取消固定/行尾内容渲染；顶部行改为账号席位 + 折叠开关（`sidebar.account` 席位新增并声明，收起轨道保留鲸鱼标记与角标）；`sidebar.brand.name`、`sidebar.panellist.actions`、`sidebar.panellist.trailing`、`sidebar.session.action` 声明暂留以兼容占用方。对应 `sidebar-root`、`panel-list`、`sidebar-styles`、`sidebar-snapshot` 测试与快照已更新。
- **指令菜单与小组件样式**：`+` 菜单的「指令」段按 `compact/permission/model/export/discussion` 排列，「添加」段只保留 `file/goal/plan`；`interaction/commands` 内置指令表加入 `discussion` 并移除 `feedback`；`ui-plugin-manager` 分组标题 `h3` → `h2`。输入栏 min-height 个人改动已被 rc3 的 `.root:not(.hero) > .dock` 预留行规则覆盖，保留 rc3 实现。
- 验证：`build:artifacts` 8/8 gate；`ui-sidebar` 107/107、`ui-plugin-manager` 383/383、`ui-brand-official` 28/28、`session-log-deepseek` 87/87、`interaction/commands` + `ui-commands` + `session-log-export` + `session-telemetry-otel` 全部通过；隔离浏览器冒烟（`tmp/smoke-ui3.mjs`、`tmp/debug-plus.mjs`）确认侧栏无品牌/新会话行、设置面板 1200×880 且缩放 1.175、分区图标齐全、账号菜单无反馈项、Models 页有「刷新模型」、`/` 菜单含「讨论」且无「反馈」、0 页面/控制台错误。

### 个人 UI 同步第三批（2026-12-21）

按用户要求继续把旧 RC 的个人前端与新版同步（保留 rc3 新功能）：

- **空态 hero 与鲸鱼动画**：`EmptyHero` 移除标题、预览徽标、鱼形品牌标记与 hover swim 动画；`ConversationContentInputProps` 的 `headline` 字段、`conversation.hero.frame` 与 `conversation.hero.agentPreset` 席位一并移除；`ui-brand-official` 删除 `home-whale/`（`PixelWhale`、`artwork`、`code-fill`、`renderer`）与 `assets/breach-atlas.webp`，恢复为只注册官方侧栏品牌；`ui-forge` ReviewChat 不再向会话传入 headline。`apps/web/tests/home-whale.e2e.ts` 删除；hero 相关 e2e、快照与 README 更新。
- **账号入口移到侧栏顶部**：`AccountMenu` 改为占用 `sidebar.account`，使用打包的个人头像 `assets/the_kulo_avatar.jpg`（24px）与 `username: 'the_kulo'` 提示；菜单只保留登录/退出登录（设置回到侧栏底部触发按钮）；`AccountNotices` 删除，`settings.launcher.notifications` 由 `AccountMenu` 声明并传入 `anchor`；`ui-account-notifications` 用 fixed portal 栈锚定在入口上方 4px（280px 宽，跟随展开/收起）。`ui-sidebar` 收起轨道的账号席位与折叠开关改为纵向排列。
- **设置外壳与文案**：`ui-settings` 移除 `settings.launcher`/`settings.notice` 及对应 owner props；`ui-settings-general` 在设置访问授权前创建共享 shell store 并提供 `settingsShell`（`openOnboarding`/`openSettings`），底部直接渲染设置触发按钮，`SettingsRoot` 的 onboarding 请求改由 store 管理。账号文案：`username: 'the_kulo'`（8 种语言）、中文 `nav` 回到「账号」、余额提示指向「设置 → 账号」。
- **文档与归档清理**：删除 `docs/subsystems/feedback*` 及索引行；重新生成 `docs/config-catalog*`、`docs/persistence-catalog*`、`docs/experimental-persistence-catalog*`、`docs/persistence-schema.json`、`packages/core/session/src/known-event-types.ts`（反馈事件移除、个人事件补齐）与 `docs/capability-seams.md`（个人服务节点与中文对侧同步）；`docs/subsystems/slots*`、`scripts/gen-cordis-catalog.ts`（个人类型分类）、`scripts/gen-doc-graphs.ts`（个人服务角色）同步；`discussion-room` 的 catalog 插件记录改用 `pluginRecordOf` + 字段校验，使 persistence catalog 可再生成。当前 README/active notes 中的反馈/OTel 残留清理；删除 `snapshots/web/{feedback-command,feedback-release,message-feedback-protocol}`、seeded-history 的反馈用例与快照、`type-equiv.manifest.json` 的反馈条目、`verify-package-readme-model-experience.ts` 的已删包例外等；`workspace-new-session-folding` 的种子改放 `apps/web/tests/fixtures/session-protocol.v3.jsonl`。归档 notes 按 `.agents/notes/README.md` 的冻结策略不修改。
- **验证**：`tsc -b tsconfig.host.json tsconfig.client.json` exit 0；`build:artifacts` 8/8 gate（497 client artifacts）；vitest 聚焦 10 个测试文件 285/285 通过（skeleton 43、review-chat 26、account 55、access-revocation 4、account-menu-styles 2、notices 17+1、brand 5、settings-root 34、session-controller manager、discussion-room）；隔离冒烟 `tmp/smoke-ui4.mjs`：hero 无标题/预览/鱼/hero.frame，侧栏顶部账号入口+折叠开关，未登录账号菜单仅「登录」且无通知栈，设置底部触发可打开 1200×880 / zoom 1.175 面板，收起轨道账号席位在折叠开关上方，0 页面/控制台错误；截图 `tmp/smoke-ui4-hero.png`、`smoke-ui4-account-menu.png`、`smoke-ui4-settings.png`、`smoke-ui4-rail.png`。
- **附带修复**：Host 会话实例被移除但 durable 行仍在时，客户端在移除帧后重新拉取列表，使仍在列表中的常驻会话恢复可用（`packages/api/session-controller`，新增 `manager.client.spec.ts` 用例）。

### 模型网关路由拓扑与模型池（2026-12-21）

「设置 → 模型网关」页在六维路由拓扑基础上加入模型池（pool）拓扑：池是带粘性绑定与每日 token 额度的模型分组，运行时据此约束会话路由。

- **Host 设置**（`packages/subagent/model-gateway/`）：新增 `ModelGatewayPool`（`id`/`name`/`models`/`prefixes`/`sticky`/`dailyQuota`）与 `pools`/`defaultPools` 配置字段；`pools.ts` 提供 `resolveModelPool`（精确成员优先于前缀，表序第一个认领者获胜）、`poolContains`、`poolById`。用户未存池表时回退到三池默认：LKL 内部（粘性，2 亿/天）、TC-Kimi（500 万/天）、其他 LKL（`LKL-` 前缀池，2 亿/天）。
- **网关运行时**（`packages/llm/model-gateway-runtime/`）：新增 `policy.ts`（`PoolQuotaLedger` 按本地日计数、`decideStickyStep`、`eligibleRoutes`）。`agent/pre-step` 监听器在会话绑定粘性池后把漂移出池的选择重定向回池内（绑定来自会话历史中首个粘性池 `request/header` 的扫描，或当前选择本身落在粘性池）；`agent/request-error` 失败转移按绑定/额度过滤候选链：绑定会话只留在本池（额度耗尽也不出去，粘性是会话的硬边界），未绑定会话跳过额度耗尽池。`session/event` 监听器按 `request/header` 记忆会话最近路由，并把 `assistant/message` 的 usage 记入对应池的当日额度；`session/disposed` 清理会话级状态。
- **客户端**（`packages/client/ui-settings-model-gateway/`）：控制器新增 `pools` 草稿与 `addPool`/`setPoolField`/`removePool` action（随整体保存一次性提交 `pools` 路径）；拓扑画布为命中池的路由节点渲染池徽章（粘性池加边框），画布上方渲染池图例（色块、名称、粘性标记、每日额度）；新增「模型池」管理卡与池编辑弹窗（名称、粘性开关、每日额度、模型/前缀成员列表，模型可从目录选择或手输）。未保存任何池时页面显示与运行时一致的三池回退默认。
- **验证**：`tsc -b tsconfig.host.json tsconfig.client.json` exit 0；新增 `pools.spec.ts`（7 例）、`policy.spec.ts`（16 例）、拓扑池徽章用例，30/30 通过；`verify-config-catalog` 重新生成（顺带带出无关的 `storageDomain` 陈旧行）；host 两包与客户端 bundle 重新构建，产物含池代码。粘性/额度行为需要真实会话流量验证，待用户在实际使用中确认。

### 即梦同步修复与插件化审计（2026-12-21）

- `ui-settings-account` 客户端 `inject` 补 `remote.dreaminaAccount`（rc3 将即梦读取从 `account/getDreaminaAccount` 拆为独立 `dreaminaAccount/getAccount` Remote；此前 Cordis 拒绝 `ctx.remote.dreaminaAccount` 访问，导致初始读取和 Sync 都显示同步失败）。新增 remote-mock 默认响应与 `apply.client.spec.ts` 回归用例；`apply.client.spec` 25/25 通过，隔离浏览器验证即梦卡片加载 675 积分且 Sync 正常。
- 插件化审计结论：Cordis 加载、槽位与 Host Remote 机制正常；升级问题主要来自个人模块移植时的契约/元数据漂移（重复槽位声明 18 项、Host 错误类未分类 6 项、catalog 元数据缺失、Typert 生成产物陈旧、profile 链接指向旧 checkout、rc3 测试/快照未迁移），详见 PENDING.md「插件化与升级问题审计」。

### 已知降级 / 待跟进（0.3.0）

- 会话删除的 durable 部分未实现：Host 删除接口会停止 Agent、移出 workspace、发 `removed`、客户端删行，但磁盘上的 Session 日志/投影缓存不删除，重启后该行会回来（完整删除需要 `session-persistence` 增加 delete 抽象）。
- 构建类型检查聚合已排除 tests（`tsconfig.host.json` / `tsconfig.client.json`），测试文件保留供 vitest 使用；部分上游测试与个人 API 改造不匹配，未逐一迁移（见 PENDING.md）。
- `ui-settings-subagent` 旧测试仍按上游「默认模型」语义编写，与个人模型池 UI 不匹配（待重写）。
- 仍存在的测试/快照漂移：SDK `snapshots/sdk/text-turn` 场景与 `scripts/smoke-python-runtime.py` 仍带 `message-feedback` 插件/producer 与期望日志（需重录或删除该场景）；`scripts/no-unknown-casts.baseline.json` / `typed-errors.baseline.json` 还留有已删包的 stale 条目（基线策略容忍）；`agent-preset-selection` 等 rc3 e2e 仍按新版 hero 预设/更多菜单编写。
- 归档 notes（`.agents/notes/archived/**`）仍保留反馈/遥测历史记录：仓库政策规定归档三元组一经封存不得编辑/移动/删除，文档门禁跳过 archived；当前文档与 active notes 已同步清理。
- 3080 上运行的 `dsh web` 进程仍是改前启动的 Host 组合：刷新页面能拿到新客户端 bundle，但反馈指令/遥测行/旧客户端缓存等 Host 侧改动需重启 `dsh web` 才完全一致（未重启）。

## 定制功能模块

以下是在上游之上新增/修改的功能，按模块拆分，便于每个模块交给独立 agent 维护。

### 共享底座（多模块依赖，归底座 agent 统一维护，其它模块只读）
- `packages/client/ui-conversation/` —「对话/轨迹」页签注册机制
- `packages/client/ui-zone-shell/` — 侧栏 session-zone 区域外壳（zone 列表、共享行槽/动作、导航服务）
- `packages/client/ui-session-list/` — 三个 zone 共享的推导、行组件与列表体（静态库）
- `packages/subagent/tool-subagent/` — 子智能体模型选择
- `packages/api/remotes/` — 模型网关路由（Lakala / Kimi 接入，默认 `k3.1-pro`）
- `packages/client/ui-commands/` — `+` 菜单 / 命令面板
- `packages/preset/` — Agent 预设注册与展示

### 1. 轻问答（Quick QA）
- 文件：`packages/client/ui-zone-quick-qa/`、`packages/bundle/web-app/presets/quick-qa.patch.yml`
- 说明：轻量工具组合（终端、文件、文件搜索、网页、提问、交付物与压缩）、不挂技能/规划/目标/计划任务/后台任务/委派/工作流/插件管理、仅关闭运行时上下文的快速问答预设；技能目录不再注入会话。左侧栏只读历史区；与工作区 50/50 分高、各自独立滚动。

### 2. 会话管理
- 文件：`packages/client/ui-zone-shell/`（含 `session-actions/`）、`packages/client/ui-zone-workspace/`、`packages/api/session-controller/`、`packages/workspace/workspace/`
- 说明：会话删除（UI + Host 删除接口）；侧栏工作区浏览区布局。

### 3. 工作方式页签
- 文件：`packages/client/ui-conversation/`、`packages/client/ui-subagent/`（`SubagentHistoryView`）、`packages/experimental/client-ui-agent-team/`（`TeamHistoryView`）、`packages/experimental/client-ui-discussion-room/`（历史页签）
- 说明：智能体团队 / 子智能体 / 多模型讨论室做成与「对话/轨迹」同级的历史页签；`+` 菜单与标题行的重复入口已移除。

### 4. 子智能体模型池（Model Pool）
- 文件：`packages/client/ui-settings-subagent/`（`ModelPoolSection.tsx` 等）、`packages/subagent/tool-subagent/`（model-selection 系列）
- 说明：按用途把模型分池；子智能体按各 LLM 特长自动选模型；Lakala 模型入池（省 Kimi 订阅额度）。

### 5. Token 用量统计
- 文件：`packages/client/ui-settings-usage/`、`packages/session-query/session-query/`
- 说明：设置里独立的 Token 用量仪表板；上海时区按日、按提供商/模型聚合；GitHub 提交式日历热力图。

### 6. 多模型讨论室
- 文件：`packages/experimental/discussion-room/`、`client-ui-discussion-room/`、`discussion-room-profile/`
- 说明：选多个模型就一个问题互相辩论，汇总结论与分论点。

### 7. 智能体团队
- 文件：`packages/experimental/client-ui-agent-team/`
- 说明：智能体团队面板、共享任务、历史页签。

### 8. 模型接入与命令系统
- 文件：`packages/client/ui-commands/`、`packages/api/remotes/`、`packages/preset/`、`packages/core/`
- 说明：Lakala / Kimi 模型网关接入；默认模型 `k3.1-pro`；`+` 菜单改造。

### 9. 自动关机（Auto Shutdown）
- 文件：`packages/experimental/auto-shutdown/`、`packages/client/ui-settings-auto-shutdown/`
- 说明：所有会话与后台任务全局静默满 `idleMs` 后自动关机。主入口是「设置 → 通用 → 自动关机」，全局持久化并即时生效；`/shutdown arm|disarm|status` 写同一份配置，仅作调试。`dryRun` 默认开。Host 仍是实验性包，需在 profile 的 `cordis.patch.yml` 里以 `auto-shutdown` 为 id 显式挂载；未挂载时设置卡片隐藏。

### 10. 技能仓库（Skill Market）
- 文件：`packages/util/skill-market-index/`、`packages/skill/skill-market/`、`packages/experimental/client-ui-connectors/`（连接器标签的技能区块）、`packages/api/remotes/`（Remote 组装与事件白名单）、`packages/bundle/base|web-app/`（组合行）
- 说明：技能管理是插件页的独立「技能」标签（2026-12-22 从设置页迁入并删除 `ui-settings-skills`，由 `client-ui-connectors` 在 skillMarket Remote 就绪时挂载；标签栏顺序：已安装 → 连接器(order 10) → 技能(order 20) → 发现/插件市场(order 30)）。标签内分「发现」（按仓库搜索并安装）、「已安装」（注册表可见技能：受管技能带调用开关与卸载，可写本地技能可编辑删除）、「技能仓库」（增删索引 URL）三段。索引格式 1（`format: 1` + `skills[]`，每个技能列 `files[].{path,url}`）由 `skill-market-index` 校验；Host 服务 `ctx.skillMarket` 读取设置的 volatile `indexes` 字段（可增删仓库 URL）、按索引搜索、把技能下载到用户级 `~/.dsh/skills/<name>/` 并维护 `~/.dsh/skill-market/installed.json` 清单；只有清单里的技能可被卸载或改调用开关（重写 SKILL.md frontmatter 的 `disable-model-invocation` / `user-invocable`）。已安装目录交给既有 `skill-filesystem` 发现，注册表去重与 watcher 失效不变。Remote 命名空间 `skillMarket`，事件 `skill-market/changed`。
- 作用域要点：「全部可见技能」必须经 `agentPresets.acquireScope(defaultId)` 读**默认预设**的作用域——web 组合把全局 `skill-filesystem` 行禁用，文件系统提供方只挂在预设层；用宿主全局层读会一个技能都看不到（`minimal` 预设本身不挂 `skill-filesystem`，那类会话没有任何技能）。页面标题下会显示实际使用的预设与目录。

### 11. MCP 服务器设置页（MCP Settings，UI 已移除）
- 文件：`packages/mcp/mcp-settings/`（Host 服务，保留）
- 说明：2026-12-22 移除了设置页 `ui-settings-mcp`（与上游实验性「连接器」标签的自定义 MCP 服务器区重复）：MCP 服务器管理改用插件页「连接器」标签（走 `mcp-manager` + 配置编辑器写 profile patch，支持导入 Codex / Claude Code 配置）。`mcp-settings` Host 服务仍挂载，之前在设置里配置过的 volatile 服务器继续生效（仅无管理界面）；确认没有遗留配置后，可连同 `packages/mcp/mcp-settings/`、api/remotes 的 `mcp` 命名空间一起删除。

## 已移除的功能
- **每日工作日报**：已删除全部代码与引用（`daily-report/` 等），build 通过。

## 精简说明（相对完整版）
删除了：全部测试与 `test-support`、docs、website、snapshots、benchmarks、CI（.github）、上游历史决策记录（.agents/notes）、README 文档、非 build 核心脚本。

保留了：全部包/应用源码、配置（package.json / tsconfig / pnpm / tsdown / vite）、运行必需的 locale 文案、agent 约束（AGENTS.md / CLAUDE.md / .agents/skills）、build 核心脚本、vendor / native / patches / python。

注意：测试已移除，`pnpm run test` 不可用；如需给某模块补测试，从 `feat/personal-cordis-workspace` 分支回取对应模块测试。

## 构建
```sh
pnpm install
pnpm run build        # artifacts-only，8 个 gate
```

## 维护方式
每个模块一个 agent 维护；共享底座归底座 agent，其它模块只读不改，避免冲突。

## 会话链（2026-12-26）

- **Host**：`packages/subagent/session-chain`（`ctx.sessionChains`、`sessionChain` 投影、`chain/*` 事件）与 `packages/subagent/tool-session-chain`（`chain_create` / `chain_next` / `chain_status` / `chain_abort`）。
- **组合**：`packages/bundle/base` 挂 `session-chain` + `tool-session-chain`；`packages/bundle/web-app` 挂 `packages/client/ui-session-chain`（会话内「任务链」只读视图页签）。
- **行为**：主线一个会话管理一条链；每个任务独立子会话；成功任务自动推进依赖；失败按 `maxRetries`（默认 3）重试，耗尽后阻塞链并唤醒主线一次；SIG/ACK/DONE 是运行时事实，不占模型步；重启后按投影与子会话日志恢复。
- **测试**：`packages/subagent/session-chain/tests/state.spec.ts`（纯折叠）与 `tests/chain.spec.ts`（真实 Agent loop + 脚本化 provider）。

## 安全约定
- `.npmrc` 与 API key 不入库。
- 模型 key 放在本机 `~/.dsh/profiles/web/cordis.patch.yml`（仓库外），不进 Git。
