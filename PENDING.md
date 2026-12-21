# 跟进记录（PENDING）

本文件是**专门的跟进清单**，记录测试/排查中发现、但本轮**尚未修改**的项，按项目结构分区。
每条含：位置、问题、证据。CSS Modules 的哈希类名只能定位到包，标 `推断` 的需按语义类名再确认。

- 最后更新：2026-12-21（0.3.0-rc.3 升级 + UI 回归；Git 绑定管理补齐）
- 关联：`tmp/test-reports/SUMMARY.md`（测试总结）、`tmp/test-reports/<domain>/`（各域证据）

## 0.3.0-rc.3 升级待跟进

| 位置 | 问题 | 证据 |
|---|---|---|
| `packages/client/ui-settings-models` | 已解决（2026-12-21）：刷新模型按钮、runtime-only 提示/加入列表、同步写入已声明列表已接回 | `provider-form.client.spec.tsx` 的 `models refresh` 三例 |
| `packages/client/ui-model-selection` | 已解决（2026-12-21）：`EffortSlider` 旋钮已接回 rc3 `ModelSelect`（单等级行、未选等级时停靠起点） | `model-select.client.spec.tsx` effort 用例 + `EffortSlider.spec.tsx` |
| 反馈与遥测 | 已解决（2026-12-21）：删除 `ui-message-feedback`、`feedback/*` 包；`session-telemetry-otel` 改为 DISABLED-only；账号菜单/Header/指令/remotes/bundle/目录与文档引用同步清理 | `ui-commands`、`session-log-export`、`session-telemetry-otel` 测试通过；隔离冒烟 `/` 菜单含「讨论」无「反馈」 |
| `packages/client/ui-settings-general` | 已解决（2026-12-21）：面板 1200×880 + 内容缩放（`ContentScaler`，800px 设计宽度）+ 个人分区导航图标 + inset 变量 | 隔离冒烟：面板 1200×880、zoom=1.175、9 个分区图标均命中 |
| `packages/client/ui-sidebar` | 已解决（2026-12-21）：移除品牌行/本地构建号、新建会话行、「更多」/取消固定/行尾内容；顶部行账号席位 + 折叠开关；`sidebar.account` 新增声明 | `ui-sidebar` 107/107；隔离冒烟侧栏快照 `tmp/smoke-ui-sidebar.png` |
| `+` 菜单与小组件 | 已解决（2026-12-21）：「添加」= file/goal/plan，「指令」= compact/permission/model/export/discussion；插件管理页标题 h3→h2；输入栏 min-height 沿用 rc3 预留行 | `interaction/commands`、`ui-commands`、`ui-plugin-manager`（383/383）通过；`tmp/smoke-ui-slash-menu.png` |
| 空态 hero 与鲸鱼动画 | 已解决（2026-12-21）：移除 hero 标题/预览徽标/鱼形标记与 hover 动画、`headline` 与 `conversation.hero.frame`/`conversation.hero.agentPreset` 席位；`ui-brand-official` 删除 home-whale/PixelWhale 与资源，只保留官方侧栏品牌；forge ReviewChat 不再传 headline | `ui-conversation/tests/skeleton.client.spec.tsx` 43/43、`ui-brand-official` 5/5、`review-chat` 26/26；`tmp/smoke-ui4.mjs`：hero 无标题/预览/鱼/hero.frame |
| 侧栏顶部账号入口/通知栈/设置外壳 | 已解决（2026-12-21）：`AccountMenu` 占用 `sidebar.account`，个人头像 + `the_kulo` 提示，菜单仅登录/退出登录；通知槽改由 `AccountMenu` 声明并锚定 fixed portal 栈；`settings.launcher`/`settings.notice` 移除，`settingsShell` 服务提供 `openOnboarding`/`openSettings`；SettingsRoot 改用共享 store；中文文案「账号」/余额提示对齐 | `account.client.spec` 55/55、`access-revocation` 4/4、`account-menu-styles` 2/2、`notice` 17/17、`view` 1/1、`settings-root` 34/34；`tmp/smoke-ui4-*.png` |
| 文档/归档中的反馈与 OTel 残留 | 已解决（2026-12-21）：删除 feedback 子系统页；重生成 config/persistence/experimental-persistence catalogs、`known-event-types.ts`、capability-seams 英文图；同步中文 capability 图/表与 slots/README/active notes；清理 feedback 测试夹具/快照/type-equiv 例外等；归档 notes 按冻结政策保留 | `gen-doc-graphs --check`、`gen-config-catalog --check`、`gen-persistence-catalog --check` 通过；`verify-translation-pairing` 对本次改动文档通过（其余为个人包缺中文 README 的既有项） |
| `packages/session/session-persistence*` | 会话删除只做 UI + Host 删除接口（停 Agent、移出 workspace、发 removed、客户端删行），磁盘日志/投影缓存不删，重启后回来 | 见 `api/session-controller` README Known Limitations |
| `packages/client/ui-settings-subagent/tests` | 旧测试（来自上游 rc3）按「默认模型」语义编写，与个人模型池 UI（无 defaultModel/selectDefault）不匹配，未重写 | vitest：controllers/card/apply 多个失败 |
| `snapshots/sdk/text-turn` 与 `scripts/smoke-python-runtime.py` | 仍引用已删除的 `@deepseek-ai/dsh-message-feedback` 与 `feedback-producer.mjs`，且期望日志含 feedback 事件；需重录 SDK snapshot 或删除该场景 | `snapshots/sdk/text-turn/cordis.yml`、`feedback-producer.mjs`、`session.v3.jsonl`（7 处 feedback） |
| `scripts/no-unknown-casts.baseline.json` / `typed-errors.baseline.json` | 仍含已删除 feedback 包的 stale 条目；基线策略容忍 stale，未运行 `--prune` | 文件内 `packages/feedback/*`、`ui-message-feedback` keys |
| rc3 e2e 与快照漂移 | `apps/web/tests/agent-preset-selection.e2e.ts`、部分 `snapshots/web` 期望仍按 rc3 hero 预设（Standard mode）与旧侧栏编写；个人 UI 已移除这些控件 | 未在本轮运行 e2e；`snapshots/web/lifecycle-chrome/hero.expected.md` 等仍含 Standard mode |
| 归档 notes | `.agents/notes/archived/**` 仍保留反馈/遥测历史记录 | 仓库政策：归档三元组冻结不可改；文档门禁跳过 archived（`.agents/notes/README.md#archiving-and-deletion`） |
| `packages/subagent/tool-subagent/tests` | 部分上游测试仍按 rc3 工具注册表旧用法（`tools.restrict()` 需 scoped ctx、重复注册等）编写，未迁移到个人 model-pool/router/orchestration 组合 | vitest：depth-context、list-models、model-selection-settings 等失败 |
| `packages/client/ui-git/tests/GitSection.spec.tsx` | workspace 选择器宽度断言在 jsdom 下得到空字符串（预期 178px），环境/样式相关 | vitest:99-100 |
| `apps/cli/tests/profiles/acp/cordis.yml` | `scripts/verify-cordis-config.ts` 对该测试 fixture 报 `root must be a Loader entry array`（升级前上游分支即存在） | 该文件未改动 |
| `tsconfig.host.json` / `tsconfig.client.json` | 个人分支策略：类型检查聚合排除 tests/benchmarks/snapshots；测试文件保留供 vitest。与上游全量 typecheck 行为不同 | `**/tests/**`、`**/*.spec.ts` 等 exclude 项 |
| `scripts/gen-tool-catalog.ts` / `scripts/render-benchmark-report.ts` | 因引用测试/benchmark fixture 被排除出 host 类型检查聚合 | 同上 |

## packages/client（产品 UI，全部未改）

| 位置 | 问题 | 证据 |
|---|---|---|
| `ui-settings-skills/src/client/SkillsSection.tsx:264-269`（搜索）、`:236-241`（添加仓库） | `forms.placeholderOnlyLabel` major：只有 placeholder，无 `aria-label`/`<label>` | settings step-13 |
| `ui-settings-models`（`ProviderEditor.tsx` / `ModelsSection.module.css`） | `contrast.insufficient`（`credentialHint`「Env var not detected…」）；`typography.tinyText` 11px（`helpButton`）；`smallTarget` 19×19 | settings step-12 |
| `ui-settings-general`（`SettingsRoot.tsx` / `.module.css`） | mobile `responsive.offscreenContent`：5 个 `navCell` 在 390px 右缘被裁；`smallTarget` | mobile step-23/24 |
| `ui-settings-usage`（推断，CSS `WoGYjW`） | `visual-hierarchy.multiplePrimaries`：3 个主按钮 | settings step-14 |
| `ui-session-list`（`ZoneFrame.tsx` / `zone.module.css`） | mobile `smallTarget`：`railButton` 36×36 等 | mobile 各步 |
| `ui-sidebar`（`SidebarRoot.tsx` / `.module.css`） | mobile `smallTarget`：`panelRow` 36×36、`iconButton` 36×36 等 | mobile 各步 |
| `ui-plugin-manager`（`PluginManagerPage.tsx` / `versions.tsx`） | mobile `smallTarget`：`cardTitle` 60×20、`statusTag` 10px 小文本 | mobile step-24 |
| `ui-primitives`（Button / Switch / Input） | 按钮 28–32px、开关等触达偏小（`_button_1ulci_2`、`_switch_1ik0f`） | mobile/settings 各步 |
| `ui-git/src/client/settings/GitSection.tsx`（推断，CSS `DfGOCG`） | `typography.tinyText` 11px（`hint`） | settings step-15 |
| 设置页通用（`AVW0hW_arrow`、`rhDPYa_selector`、`expk-q_close`、`YGMhXa/oF-Gaa/TjItTa_trigger`） | `smallTarget` 20×14 / 71×16 等 | settings step-11、mobile |

> mobile `smallTarget` 共约 70 条，分布在侧栏 / 会话列表 / 设置 / 插件页 / 通用按钮；是否属真缺陷需按 `dsh-responsive-ui` 复核。

## packages/experimental/ui-qa（测试工具，未改）

| 位置 | 问题 |
|---|---|
| `src/collector.ts:244-252` + `src/analyzers.ts:558-572` | `interaction.focusSuppressed` 18 条 major 疑似误报：只查 `outline:none/0`，不查 `box-shadow` 替代焦点环（例：`packages/client/ui-deliverables/src/client/Deliverables.module.css:15`） |
| `src/collector.ts:260` | `snapshot.viewport` 用 `window.innerWidth`，记布局视口（1560×3376）而非请求视口（390×844）；影响 `analyzers.ts:244` 的触达阈值与 `:518` 的离屏判定 |
| `container/scenarios/desktop.json` | 未关「Get started」弹窗 → `03-plugins` 快照带遮挡 |
| `container/scenarios/settings.json` | `Account` 导航不存在 → `clickText` 落空，`17-settings-account` 实为 Model gateway 页 |
| `container/scenarios/mobile.json` | `clickText "Plugins"` 未真正导航（抽屉，命中隐藏元素）→ `24` 与 `23` 截图字节相同 |
| 场景语言 | 英文 `clickText` 在 zh-CN locale 全落空（留证 `tmp/test-reports/client-ui/desktop-as-is-zh/`） |

## packages/api/git-controller + packages/git/git

- 已解决（2026-12-21）：隔离实例启动告警 `git-controller: pending (waiting for service: git)` 未再复现（`--port 0` 隔离冒烟，61038，仅 cua-windows 因本机无 .NET SDK 未激活）；Git 设置页管理能力已补齐（见下）。UI 实测仍待用户在 3080 重启 dsh web 后确认。
- 本轮改动（Git 绑定管理补齐）：
  - 新增非破坏性编辑链路：`GitService.setRemote`（git/git）→ `git.setRemote` Remote 动词（api/git-controller）→ `Workspace.setGitRemote`（workspace）；设置页「编辑」改为按字段保存（改 remote 走 setRemote、改分支链走 setBranches），不再走会 `checkout -B` 强制切分支的重新绑定。
  - `WorkspaceView` 携带 `git` 绑定（workspace-controller feed 两个投影），设置页工作区下拉显示「已绑定」徽标与绑定计数。
  - 设置页绑定卡片新增自动提交开关（原先只有自动推送）；右侧 Git 面板新增手动提交输入框（commit 全链路早已存在，仅缺 UI）。
  - 修复两个面板健康问题：`GitSection` 的 follow effect 依赖每次渲染都变的注入回调，导致 watch 流被反复重开；`GitPanel.follow` 现在幂等（同 workspace 不重开流），且设置页每条命令先显式 follow 目标工作区，避免侧栏页签切走 follow 后命令打错目标。绑定类变更（unbind/setAutoCommit/setAutoPush/setBranches/setRemote）现在会通知 feed，其他 watch 订阅者能立刻收到新视图。
- 遗留：3080 进程仍跑旧 Host 代码，`git.setRemote` 要重启 dsh web 才可用；其余新 UI（提交框、自动提交开关、绑定徽标）依赖的动词已在旧 Host 中，但本轮未在 3080 实测。

## python（未改）

| 位置 | 问题 |
|---|---|
| `python/sdk/src/deepseek_harness/client.py:584` | `_default_launch_args` 直接 exec `dsh_bin`（`.js`），无 node 包装 / Windows 分支 → `test_account_provider_signout_snapshot` `WinError 193` |
| `python/sdk-runtime/src/deepseek_harness_runtime/_resources.py:47` | 对非 win32 目标校验 `S_IXUSR`，Windows 构造不出 → `test_runtime_resolution` 5 个失败 |
| `python/sdk/tests/test_macos_deployment_target.py`、`test_office_render.py` | 依赖已回取（见下），现可收集/通过 |

## 环境 / 机器（非仓库，未改）

- 工作区 **Low integrity 标签**（DSH 沙箱 `workspace-write` 常驻残留）→ `build:web` 的 esbuild `Access is denied`。详见 `tmp/test-reports/SUMMARY.md` 第 6 节。

## 本轮已处理（对比）

- 删除 3 个 `pytest-of-gly` 噪声提交（备份 `backup/pytest-noise-cleanup-20261202`）。
- 从 `a30467e608` 回取 4 个缺失文件 + 依赖（`scripts/build-python-release.py`、`scripts/fixtures/` 23 文件），已提交为 `2803d6c549` / `35d61ee7be` / `cc899d270f`。
- Python SDK：8 失败 + 2 收集错误 → 6 失败 + 0 错误 / 10 跳过。
- `ui-settings-usage` 红门禁：目标会话已修（非本轮）。

## 已修复（2026-12-02，Token 用量页）

- **柱状图与横坐标不对齐**：`UsageConsumptionChart.tsx` / `UsageTrendChart.tsx` 的首尾 x 轴标签用 `textAnchor=start/end` 锚在条形中心，导致视觉上偏移半个字宽。改为一律 `middle`（对齐条形/数据点中心）。已用隔离实例（复制 `DSH_HOME` + 强制 en）截图核对：W45–W49 与条形逐一对齐。
- **统计很慢**：`packages/client/ui-settings-usage/src/index.ts`。实测全量重读 396 个会话日志（91MB / 107k 事件）≈ **6.9s**；一次含 60 个陈旧会话的刷新 ≈ **2.9s**（并发 8 仅 1.4×，瓶颈是逐文件解压+JSON 解析）。改动：
  - `summary()` 缓存非空时**立即返回缓存**，刷新放后台（cold cache 仍等待首扫）；
  - `refresh()` 改为**有界并发（8）** + **逐会话失败隔离**（一个坏会话不拖垮整轮）；
  - `refreshIfNeeded()` 失败也**消耗刷新窗口**，避免每个 summary 都重扫。
  - 验证：`tsc -b` exit 0；`packages/client` 13 文件 / 69 用例全过；`build:web` exit 0；`ui-settings-usage` bundle 已重建。
  - ⚠️ Host 侧改动需**重启 dsh web** 才生效（3080 正在运行，未重启）。

## 已修复（2026-12-02，设置左侧导航）

- **排序**：按主题分组，调整各 `settings.section` 注册项的 `order`：
  账号(-10) → 通用(0) → 模型(10) → 模型池(15) → 模型网关(20) → 内置插件(30) → 技能(35) → Token 用量(40) → Git(50)。
  涉及 `ui-settings-subagent` / `ui-settings-model-gateway` / `ui-settings-plugins` / `ui-settings-skills` / `ui-settings-usage` / `ui-git`。
  随后按用户要求改为**按导航标签的渲染宽度升序**（canvas `measureText`）；用户反馈“从小到大不好看”，
  已**改回按 `order` 的 curated 顺序**（`账号` 置顶）：
  账号 → 通用设置 → 模型 → 模型池 → 模型网关 → 内置插件 → 技能 → Token 用量 → Git。
- **改名**：`ui-settings-account` 的导航标签 `账号与余额` → **`账号`**（`src/client/locales.ts` 的 `nav`，
  以及 `quotaDescription`、`locales/onboarding.ts` 两处 “设置 → 账号与余额” 文案同步改为 “设置 → 账号”）。
- **图标**：`ui-settings-general/src/client/SettingsRoot.tsx` 的 `navIcon` 之前只认 5 个 id，其余全部落到设置齿轮（截图里 Skills/Token usage/Git/Model Pool/Model gateway 全是齿轮）。现每个 id 一个语义图标：
  账号 User、通用 Settings、模型 Data、模型池 Users、模型网关 Globe、内置插件 CordisPlugin、技能 Skill、Token 用量 Gauge、Git Branch。
- 验证：`build.ts --scope check` 2 passed；`packages/client` 69 用例全过；7 个包 bundle 已重建；隔离实例截图核对（端口 61689，复制 DSH_HOME + 强制 en）——9 行顺序与图标逐一对上。
- 说明：客户端改动经 `client-hmr`（500ms 轮询 `lib/client.js`）推送，**不用重启 dsh web**。

## 已修复（2026-12-02，侧栏三个 zone 工具行与 header 的「+」错位）

- 现象（用户截图）：zone header 行的「+」与下方工具行（搜索/视图选项/添加…）右缘不齐，工具行整体偏右 4–8px。轻问答 / 工作区 / 安全区三个 zone 都犯。
- 根因：三个 zone 的 `.sectionHeader` 都用 `margin-right: -4px` 让工具行 bleed 到 zone 边缘，而 accordion header 有 `padding: 0 4px`，其「+」按钮右缘在内容盒右缘，两者差 8px。
- 改动：
  - `ui-zone-secure` / `ui-zone-quick-qa`：`.sectionHeader` `margin-right: -4px → 4px`。
  - `ui-zone-workspace`：`.root:not(.rail) .sectionHeader` 是**死规则**（workspace zone 不渲染自己的 `.root`，祖先是 AccordionSection 的 root），其 `margin-right/margin-top` 从未生效；已把这两个值并入基础 `.sectionHeader`。
- 验证：`build.ts --scope check` 2 passed；`packages/client` 69 用例全过；三个包 bundle 重建；隔离实例截图逐像素测量——
  安全区工具行末位图标 249–258 对齐「+」247–260；工作区 247–260 与「+」完全重合；轻问答 248–259 对齐「+」247–260。

## 已修复（2026-12-03，非对话 View 仍显示输入框）

- 现象（用户截图）：切到「轨迹」View 时，底部对话输入框仍然显示。用户要求：只有对话（Chat View）才有输入框。
- 改动（`ui-conversation`）：
  - `apply.ts`：每个 Session 一个 active-View 源（`activeViewFor`），在 `activateView`（所有切 View 的唯一入口）里更新；binding 释放时删除；
    工厂 inject 新增 `hooks.activeView`（无 Session 时用稳定默认源 = `DEFAULT_VIEW_ID`）。
  - `contract/slots.ts`：`ConversationInjected.hooks` 增加 `activeView: ObservableSnapshot<string>`。
  - `ConversationContent.tsx`：`useActiveView` 读当前 View，写 `data-conversation-view` 到 composer seat。
  - `ConversationRoot.module.css`：`.composerSeat[data-conversation-view]:not([data-conversation-view='chat']) { display: none }`
    （seat 保持挂载，草稿 textarea DOM 不丢；`display:none` 让 `--dsh-composer-height` 归零）。
- 验证：`tsc -b packages/client/ui-conversation` exit 0；`build.ts --scope check` 2 passed；`packages/client` 69 用例全过；bundle 已重建；
  隔离实例（复制 `DSH_HOME` + zh + 独立端口）截图：对话 tab 有输入框 → 点「轨迹」后消失 → 点回「对话」又出现（三张截图哈希互不相同，逐张目视确认）。

## 构建顺序坑：client bundle 吃 `lib/types`

- `packages/client/*/tsdown.config.ts` 的入口是 **`lib/types/index.js`**（Host 编译产物），不是 `src`。
- 所以**只跑 `tsdown --env.DSH_BUILD_FACE client`（或 `pnpm --filter <pkg> run bundle`）而不先刷新 `lib/types`，会把旧产物重新打包**——2026-12-02 18:08 就是这样让设置导航图标退回齿轮的。
- 正确做法：改完 client 源码先跑 Host 编译（`tsc -b tsconfig.host.json`，或 `pnpm exec tsx scripts/build.ts --scope artifacts` 走完整顺序），再跑 client bundle。
- 另：`build.ts --scope artifacts` 最后一步 `pnpm run build:web` 在本机会因 esbuild `%TEMP%` ACL 失败并**清空 `apps/web/dist`**；需按 `SUMMARY.md` 第 6 节用工作区本地 `TEMP/TMP` 单独重建 `build:web`。

## 已处理（2026-12-17，安全区整体移除）

- 用户决定：安全区（secure zone）整特性删除，不留兼容开关、不做迁移 UI。
- 删除的包：`packages/client/ui-zone-secure`、`packages/fs/fs-zones`，以及 `packages/bundle/web-app/presets/secure.patch.yml`。
- Host：`SessionZone = 'quick-qa'`；`PersistedSessionZone = SessionZone | 'secure'` 只用于读取已提交日志与 `zone` 投影（`liveZone()` 把 legacy `secure` 当普通会话，不授予任何能力）。删除 `secure-zone.ts`、`zones.secureDir` / `ZoneDirectories.secureDir`、`ModelCatalog.secureLocalModels`、`applyZoneBoundary`；fs 的 `FS_ZONE_DENIED`、tool-fs / tool-fs-search / tool-str-replace-editor 的 zone 断言；sandbox / sandbox-policy 的 `excludedRoots`（`danger-full-access` 重新完全无围栏）；ptc-runtime-node 的 excludedRoots 比较。
- Client：`ZoneId = 'quick-qa' | 'workspace'`；`secureDirs` 契约、4 个 `secureDir*` toast、会话列表 secure folder 的包含判定/分组/行/文案、`ui-zone-workspace` 的隔离提示、`ui-settings-model-gateway` 第 3 个 zone、`ui-agent-preset` secure 预设文案、`ui-model-selection` 的 zone 收窄、`ui-conversation` 的只读 folder chip 全部移除；`slot-catalog.ts` 底部 slot 只剩 `QuickQaPanel`。
- 配置/网关：base / headless / sdk-minimal / web-app 的 bundle yml 删除 fs-zones 挂载、`excludedRoots`、`zones.secureDir`、`secure:` 配置块；model-gateway `Zone = 'workspace' | 'quick-qa'` 且删除 `localModels`，`gatewayZoneOf` 只认 `quick-qa`（含 legacy `secure` 的其余值落 `workspace`）；`agent-preset-registry` 删除 secure 内置预设；三个 tsconfig 聚合、`PROJECT_STRUCTURE.md`、`pnpm-lock.yaml` 同步。
- 3080 用的 profile（`~/.dsh/profiles/web/cordis.patch.yml`）已删 8 条 `zone: secure` 路由，其余内容未动；否则重启后 model-gateway 校验失败。
- 验证：`tsc -b tsconfig.host.json` / `tsc -b tsconfig.client.json` exit 0；session-controller 1/1、model-routing 10/10、`packages/client` 79/79（12 files）；`build:lib:client` 254 个 bundle exit 0（先刷新 host `lib/types`）；`build:web`（工作区本地 `TEMP/TMP`）exit 0，dist 中 `安全区|Secure zone|ui-zone-secure` 0 命中。隔离实例两次（`--port 0`、`--no-open`、独立 `DSH_HOME`+`HOME`+`USERPROFILE`）：空 home（49744）确认侧栏/设置/模型网关只有轻问答与工作区；再用 **3080 profile 的干净拷贝**（50409）确认清理后的 profile 能正常启动、模型网关拓扑只有轻问答/工作区两条链（各 3 个去重模型）、控制台 0 错误，数据只落在临时 home。截图 `tmp/smoke-sidebar-clean.png`、`tmp/smoke-settings.png`、`tmp/smoke-model-gateway.png`；实例、端口、临时 home 均已回收。
- 遗留：6 个 `node_modules/@deepseek-ai/dsh-fs-zones` 悬空链接要等下次完整 `pnpm install` 清理；`~/.dsh/storages/fs_zones.json` 与 `~/.dsh/sessions/--*zones-secure--` 是孤儿数据，未删；3080 进程仍跑旧 Host 代码（影子效应：前端已重建，刷新页面即可看到两个 zone，Host 侧改动需重启 `dsh web` 生效）。
- 坑：`vitest` 的路径过滤会同时匹配 `tmp/fork-base/**` 的旧快照（572 个假失败），用 `--dir packages/<group>` 限定；`pnpm install --lockfile-only` 可只清 `pnpm-lock.yaml` 里的已删 importer，不动 `node_modules`；PowerShell 里别用 `$home` 存路径（只读自动变量，赋值静默失败会让 `DSH_HOME`/拷贝目标落到 `C:\Users\gly`，本轮已出现过一次并已清理）。

## 插件化与升级问题审计（2026-12-21）

用户反馈“即梦同步失败”后顺查插件加载与升级问题，结论：Cordis 插件加载、槽位与 Host Remote 机制本身正常（`verify-client-packages` 91 个客户端包通过；`build:artifacts` 8/8、`build:check` 2/2；静态扫描 130 个客户端插件的 `remote.<ns>` 访问后只有即梦一处漏声明 inject），问题集中在个人模块移植到 rc3 时的**契约/元数据漂移**：

| 位置 | 问题与证据 | 状态 |
|---|---|---|
| 即梦同步（`ui-settings-account`） | rc3 把即梦读取从 `account/getDreaminaAccount` 拆成独立 `dreaminaAccount/getAccount` Remote；客户端插件 `inject` 仍只有 `remote.account`，Cordis 抛 `cannot get property "remote.dreaminaAccount" without inject`，`syncDreamina` 全部落入“同步失败，请重试”。隔离复现确认 Host RPC 直调正常（返回 675 积分）。 | 已修复（`8407a8e782`）：`inject` 补 `remote.dreaminaAccount`；新增 remote-mock 默认响应（`dreaminaAccount/getAccount`、`usageDashboard/summary`）与 `apply.client.spec.ts` 回归用例；`apply.client.spec` 25/25 通过；隔离浏览器验证卡片加载 675 积分、Sync 进入“同步中…”并恢复，0 错误 |
| 槽位契约（`gen-client-catalog --check`，18 项） | 重复声明 SlotMap：`sidebar.session.row.*`、`sidebar.workspaces.session.menu.item`/`row.action` 同时由 `ui-session-list` 与 `ui-workspace` 声明；`conversation.hero.workspace.directoryFlow`/`sidebar.workspaces.directoryFlow`/`workspace.toast` 同时由 `ui-zone-shell` 与 `ui-workspace` 声明；同名 owner props 接口重复导致 `indexExportedTypes` 作为 ambiguous 丢弃（`SessionRow*OwnerProps`、`DirectoryFlowOwnerProps`、`WorkspaceToastOwnerProps`）；`ui-git` 的 `sidebar.right.tab.git.actions` 用 `owner: object` 且无渲染/占用方。另注意 `workspace.toast` 的 `RowToast` union 在 `ui-workspace` 与 `ui-zone-shell` 中并不相同（个人侧多 `sessionDeleted`/`forkRequiresOpen`/`shortcutForkFailed` 等，上游侧多 `workspaceSessions*` 等），属于语义冲突而非纯重复。 | 未修复（需决定槽位单一所有者并合并/拆分 toast 契约；会阻塞 `gen-client-catalog` 与客户端目录再生成） |
| Host 依赖分类（`verify-package-dependencies`，6 项） | `api/git-controller` 从个人 `dsh-git` 导入 5 个错误类（`GitArgumentError`/`GitCommandError`/`GitNotRepositoryError`/`GitPromotionConflictError`/`GitUnavailableError`），未在 `scripts/package-dependency-policy.ts` 分类；按策略“错误类共享 instanceof 身份”应走 `peerRequiredHostExports`，且该文件禁止自动追加例外，需人工评审。第 6 项是并行改动中的 `ui-settings-usage/src/ledger.ts` 导入 `domainTable`。 | 未修复（git 错误类需人工分类；`ledger.ts` 属其他并行改动） |
| 目录/注册表约定 | `discussion-room` 在 `SessionEventMap` 声明了 `plugin:` 事件，导致 `gen-persistence-catalog` 直接失败；个人 42 个数据类型与 10 个服务未在 `gen-cordis-catalog`/`gen-doc-graphs` 分类（67 条 type-link、10 条 service-role 违规）。 | 已修复：catalog 记录改用 `pluginRecordOf` + 字段校验；补齐类型/服务分类；`gen-doc-graphs --check`、`gen-config-catalog --check`、`gen-persistence-catalog --check` 均通过 |
| 生成产物与启动方式 | 旧启动日志（12:02）出现多个 `typert-loader: ... exports "./typert" but importing .../lib/typert.host.js failed: ERR_MODULE_NOT_FOUND`（dreamina-account、message-feedback、client-hmr、office-kit 等）：插件加载依赖构建生成的 `lib/typert.host.js`/`typert.remote-client.js`，源码启动前未构建或切换 checkout 后 lib 陈旧会让 Remote 注册失败。 | 已通过 `build:artifacts` 重建（Host Typert gate）；升级/切分支后须先构建再启动 |
| Profile 模块链接 | `~/.dsh/profiles/node_modules/@deepseek-ai/*` 的 junction 仍指向已不存在的 `C:\Users\gly\Desktop\dsh\deepseek-harness\apps\cli\node_modules\...`（旧 checkout 路径），profile 级/延迟解析的 bundle 可能失败；当前 Web 内建 bundle 从活动 checkout 解析所以主体可用。 | 未触碰 live profile；建议重装/重链 profile bundles 或把旧路径恢复 |
| 测试/快照漂移 | rc3 的 e2e/快照仍按上游插件组合（feedback 插件、hero 预设、旧侧栏）编写；`ui-settings-subagent` 仍按默认模型 UI；SDK `text-turn` 仍带 feedback producer；baseline 留有已删包 stale 条目。 | 部分清理（见上）；其余列在本文件对应行，属夹具维护而非插件加载故障 |

另：`verify-client-domain-graph` 142 项中大量是 `./assets/*` 被当作 sibling domain 的误报（`ui-settings-account` 16 项全是资源 import）及上游既有分层债，优先级低。归档 notes 按仓库政策冻结，未改动。

