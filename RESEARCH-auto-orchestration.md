# 多模式整合与自动编排调研

> 范围：deepseek-harness（kulo fork）现状盘点 + 多 agent 论文调研 + 统一自动编排设计提案。
> 结论分两步：先统一预设（去掉模式选择），再引入可选的自动编排规划器。

## 摘要

1. **四个"模式"不是同一层级的四个选项。** 标准/分发/团队的差别主要是 persona 文案 + 工具可见性 + 是否强制委派；讨论室根本不是一个 preset，而是一套独立的多模型辩论服务（experimental profile）。
2. **文献一致结论：代码任务上多 agent 不是默认更优。** 单 agent + 好工具/接口，或确定性流水线，在定位明确的 bug 修复上更好更便宜；多 agent 的收益集中在"可分解为独立、可验证子任务"和"需要上下文隔离/并行"的场景。
3. **你的直觉基本正确**：纯写代码通常不需要多 agent。但有两个例外值得保留：模块级并行（写范围不重叠）与超出单 API 并发的吞吐（这本质是模型网关/多 provider 路由问题，不一定需要完整 agent）。
4. **建议**：先做**方案 A**（一个统一预设，模型自主决定是否拆分，去掉用户选择），再按需要加**方案 B**（系统侧规划器，保守地自动决定是否拆分、拆几个）。默认规则必须是"默认不拆，满足明确条件才拆，数量 2–4，且有机械验证"。

---

## 1. 现状盘点（代码证据）

### 1.1 预设机制

- 注册中心：`packages/preset/agent-preset-registry/src/index.ts`（`AgentPresetRegistry`），配置 `default` + `selectedDefault`（`src/preset.ts:13-18`），web-app 默认 `standard`（`packages/bundle/web-app/cordis.patch.yml:612-615`）。
- 声明方式：`packages/bundle/web-app/presets/*.patch.yml`，每个文件一个 `@deepseek-ai/dsh-agent-preset` 行。
- 会话绑定：创建头记录 `agentPreset`；空白会话可改，首轮后锁定（`index.ts:366-384`，`turnBoundaryOf` + `openTurnStartSeq/lastTurn`）。
- 事件/投影：`agent-preset/selected`（`src/session.ts:31-32`）与 `agentPreset` 投影（`38-47`）。

### 1.2 八个预设与四个"模式"的真实差异

| 预设 | order | hidden | 本质 |
|---|---|---|---|
| `standard` | 1 | 否 | 全工具 + 委派 + 工作流 + plan/goal/skills |
| `dispatch` | 2 | 否 | **只有委派工具**（无 fs/bash/web），persona 强制"分解并委派" |
| `team` | 3 | 否 | 全工具 + 委派 + 工作流，persona 鼓励并行协作；**不含** `tool-agent-team` |
| `cordis` | 4 | 是 | standard + `tool-cordis`（写插件/预设） |
| `ptc` | 2 | 是 | standard + PTC，禁用 workflow |
| `minimal` | 3 | 是 | 只有持久 shell + read_image |
| `quick-qa` | 4 | 是 | 无工具、无项目上下文 |
| `secure` | 5 | 是 | 无外部工具，本地模型（安全区） |

关键观察：

- **dispatch ≈ standard 减去工具，再加"必须委派"的 persona**；`tool-subagent` 配置 `agentPreset: standard` + `allowedAgentPresets: [standard, team, dispatch]`（`presets/dispatch.patch.yml:35-41`）。
- **team ≈ standard + 协作 persona**；共享任务看板工具（`tool-agent-team`）不在预设里，而是由 experimental 的 `agent-team-profile` 挂载（`packages/experimental/agent-team-profile/cordis.patch.yml:13-29`）。
- **standard 已经包含 `subagent` / `subagent_fork` / `workflow`**（`presets/standard.patch.yml:83-108`），所以"标准模式"本来就具备拆分能力，只是 persona 不强制。
- **讨论室不是预设**：`display.ts:49` 里有 `discussion-room` 的展示占位，但没有任何 `presets/discussion-room.patch.yml`；真正的实现是 experimental profile（`packages/experimental/discussion-room-profile/cordis.patch.yml`），挂 `agent-team` + `discussion-room` 服务 + UI。

### 1.3 选择与锁定流程

- 三个 UI 表面（`packages/client/ui-agent-preset/src/client/index.ts`）：hero chip（`227-230`）、会话头标签（`231-238`）、设置区（`283-290`）；外加 plugins 页的创建入口（`246-255`）。
- 选择是"暂存 → 应用"：`seat-store.ts:140-262`；只有空白会话能被应用，首轮后宿主拒绝（`agent-preset/locked`）。
- 默认值解析：`selectedDefault`（设置）→ `default`（部署）→ 创建头。

### 1.4 多 agent 基础设施

| 能力 | 位置 | 说明 |
|---|---|---|
| 子代理服务 | `packages/subagent/subagent` | provider：spawn / fork / acp / claude-code / codex / dsh-sdk；默认 `maxDepth=1`、`maxActiveSubagents=8` |
| 委派工具 | `packages/subagent/tool-subagent` | `subagent` / `subagent_fork`，支持 `agentPreset`/`allowedAgentPresets`、模型选择 |
| 控制工具 | `packages/subagent/tool-subagent-control` | `list_agents` / `interrupt_agent` |
| 工作流引擎 | `packages/workflow/workflow` + `workflow-ptc` + `tool-workflow` | 模型写 JS：`agent()` / `pipeline()` / `parallel()` / `phase()`；DAG 并行 |
| 团队 | `packages/experimental/agent-team` + `tool-agent-team` | 持久命名成员、消息、共享任务看板、write scopes |
| 讨论室 | `packages/experimental/discussion-room` | 多模型轮次辩论 + 主持人总结 |
| 固定循环 | `packages/experimental/tool-ralph` | 部署固定的"每轮一个干净子代理"循环（模型只给数据） |

### 1.5 已有的"自动"雏形

- **子代理模型自动选择**：`tool-subagent/src/model-selection.ts` 用关键词分类任务（`sensitive/code/reasoning/simple`，`343-349`），按能力标签/成本/速度选模型（`367-393`），并把决策记入会话（`subagent/model-auto-selection`，`index.ts:309`）。这就是"规则优先的自动决策"先例。
- **模型网关**（kulo）：`packages/subagent/model-gateway`，zone（workspace/quick-qa/secure）× 任务类别 × 升级链 × 专家配额/预算。多 provider 路由与配额已经存在——"超出单 API 并发"主要由这里解决。
- **工具指引**：`tool-workflow` 明确写着"仅在用户明确要求或大规模编排时使用；一两次委派优先用 subagent"（`index.ts:329`）。当前是**模型自主 + 提示词约束**。

### 1.6 并发与上限现状

| 上限 | 默认 | 位置 |
|---|---|---|
| 每会话活跃子代理 | 8 | `subagent/src/index.ts:197`（per-root pool，`manager.ts:744`） |
| 委派深度 | 1 | `subagent/src/index.ts:196` |
| 工作流并发 agent | `min(16, max(1, cores-2))` | `workflow-ptc/src/index.ts:36-37` |
| 工作流单 run 总 agent | 1000 | `workflow-ptc/src/index.ts:39` |
| 工作流单次 items | 4096 | `workflow-ptc/src/index.ts:41` |
| 团队最大成员 | 16（profile 设 8） | `agent-team/src/index.ts:42` |
| 讨论室参与/轮数 | 6 / 5 | `discussion-room/src/index.ts:52-55` |

### 1.7 统一要动的 touchpoints（简表）

- 预设声明：`packages/bundle/web-app/presets/*.patch.yml`（8 → 1+少数保留）、`package.json` 的 `dsh.bundle.patch` 列表。
- 注册中心：`agent-preset-registry` 的 `default`/`selectedDefault`、`select`/`recompose`/`list` 远程面。
- 会话：创建请求的 `agentPreset`（`api/session-controller`）、`agent-preset/selected` 事件与投影（保留，兼容旧会话）。
- UI：hero chip、会话头标签、设置区、创建入口、`seat-store`/`section-store`/`settings-store`、`locales.ts`/`guide-locales.ts`、`display.ts`、`analytics.ts`。
- 子代理：`tool-subagent` 的 `agentPreset`/`allowedAgentPresets`（若不再需要按模式限定子代理）。
- 服务层不动：`agent-team` / `discussion-room` / `workflow` / `model-gateway` 作为能力保留。

---

## 2. 论文调研

> 引用均给出 arXiv 链接；带 ✅ 的已核验标题/编号，带 ⚠️ 的为二次来源或编号待复核，建议引用前再核。

### 2.1 多 agent 失败与规模规律

- **MAST：Why Do Multi-Agent LLM Systems Fail?** ✅ [2503.13657](https://arxiv.org/abs/2503.13657)
  1600+ 标注轨迹、7 个框架、14 种失败模式、3 类（系统设计 /  agent 间失配 / 任务验证），κ=0.88。核心：**MAS 在流行基准上的收益常常很小**；失败多源于组织设计而非单个模型能力。
- **Towards a Science of Scaling Agent Systems** ✅ [2512.08296](https://arxiv.org/abs/2512.08296)
  260 个配置、5 种架构、3 个模型家族；相对单 agent 从 **+80.8%（可分解任务）到 −70.0%（顺序规划）**；**能力饱和**（单 agent 已足够好时加 agent 负收益）；**工具密集任务有多 agent 开销**；**无集中验证的架构更容易放大错误**；架构预测准确率 87%。
- **MacNet（Scaling LLM-based Multi-Agent Collaboration）** ✅ [2406.07155](https://arxiv.org/abs/2406.07155)
  DAG + critic/actor；不规则拓扑意外地优于规则拓扑；只传播最终产物可把 token 从 O(n²) 降到 O(n)。
- **From Spark to Fire: Error Cascades** ✅ [2603.04474](https://arxiv.org/abs/2603.04474)
  错误沿依赖图级联；hub 节点是脆弱点；独立架构错误放大 17.2×，集中式约 4.4×。
- **AgentPrune（Cut the Crap）** ✅ [2410.02506](https://arxiv.org/abs/2410.02506)
  定义"通信冗余"；剪枝后 $5.6 vs $43.7（约 87% 成本下降），token 减少 28%–73%，甚至小幅提升性能。
- **Multi-Agent Collaboration Mechanisms: A Survey** ⚠️ [2501.06322](https://arxiv.org/abs/2501.06322)
  协作结构（集中/分布/层级）与策略（规则/角色/模型）分类。
- **Large Language Model based Multi-Agents: A Survey** ⚠️ [2402.01680](https://arxiv.org/abs/2402.01680)
  分层/去中心/集中/共享消息池四类通信结构。

**提炼**：是否拆分不是"越多越好"，而是**架与任务结构的对齐**问题；验证（集中、多级）是收益的前提；通信要剪枝；错误会沿拓扑放大。

### 2.2 代码任务上的实证对比

- **Agentless** ✅ [2407.01489](https://arxiv.org/abs/2407.01489)：固定三阶段流水线（定位→修复采样→验证），SWE-bench Lite 32%，约 **$0.70/例**（后续版本更低），击败同期开源 agent。
- **SWE-agent** ✅ [2405.15793](https://arxiv.org/abs/2405.15793)：单 agent + 精心设计的 agent-computer 接口，12.5%，约 **$4.2/例**（发布时）。
- **OpenHands** ✅ [2407.16741](https://arxiv.org/abs/2407.16741)：单 agent 平台，SWE-bench Verified 约 53%（2025 初领先开源）。
- **MetaGPT** ✅ [2308.00352](https://arxiv.org/abs/2308.00352)：SOP 角色流水线，HumanEval 85.97%；结构化中间产物是关键。
- **ChatDev** ✅ [2307.07924](https://arxiv.org/abs/2307.07924)：阶段化"软件公司"；MAST 显示其 ProgramDev 正确率仅 33.3%，但改进验证后 +15.6%。
- **More Agents Is All You Need** ✅ [2402.05120](https://arxiv.org/abs/2402.05120)：采样-投票随 agent 数近似对数线性增长并饱和。
- **FrugalGPT** ✅ [2305.05176](https://arxiv.org/abs/2305.05176)：级联（便宜→贵）最高 98% 成本下降。
- **RouteLLM** ✅ [2406.18665](https://arxiv.org/abs/2406.18665)：学习路由，约 95% 质量、约 15% 成本。
- **Multi-SWE-bench** ⚠️ [2504.02605](https://arxiv.org/abs/2504.02605)：多语言；流水线仍最强，非 Python 上所有方法都低。

**提炼**：定位明确的单仓 bug 修复，**流水线/单 agent 明显更优**；多 agent 的收益来自（a）可并行且可验证的独立子任务，（b）需要多个上下文窗口的探索，（c）长程可分解流水线（固定 3–4 个角色）。成本随 agent 数近似线性放大，而质量最好是对数增长。

### 2.3 自动编排与任务分解

- **AFlow** ✅ [2410.10762](https://arxiv.org/abs/2410.10762)（ICML 2025）：把工作流表示为代码 DAG，用 MCTS 搜索；超过人工设计基线 5.7%，超过已有自动方法 19.5%；小模型 + 自动工作流以 4.55% 成本超过 GPT-4o。
- **ADAS（Meta Agent Search）** ✅ [2408.08435](https://arxiv.org/abs/2408.08435)：元 agent 迭代编程新 agent 并归档；DROP +13.6 F1、MGSM +14.4%；发现的 agent 可跨领域/跨模型迁移。
- **AgentSquare** ✅ [2410.06153](https://arxiv.org/abs/2410.06153)：把 agent 拆成 Planning/Reasoning/Tool Use/Memory 四模块做搜索；平均 +17.2%。
- **HuggingGPT/JARVIS** ✅ [2303.17580](https://arxiv.org/abs/2303.17580)：Plan → Select → Execute → Summarize；任务分解 + 专家选择。
- **Plan-and-Solve** ✅ [2305.04091](https://arxiv.org/abs/2305.04091)、**Plan-and-Act** ✅ [2503.09572](https://arxiv.org/abs/2503.09572)：先规划后执行；Planner/Executor 分离。
- **LLMCompiler** ✅ [2312.04511](https://arxiv.org/abs/2312.04511)：函数调用 DAG + 并行调度 + 动态依赖 reconcil；最高 3.7× 延迟、6.7× 成本优化。
- **DyLAN** ⚠️ [2310.02170](https://arxiv.org/abs/2310.02170)：推理时动态选/剪 agent，早停。
- **MetaGen** ✅ [2601.19290](https://arxiv.org/abs/2601.19290)：查询条件化角色 + 最小骨干 + 受约束扩展。
- **EvoAgent** ✅ [2502.05907](https://arxiv.org/abs/2502.05907)：关键词→嵌入→LLM 的三段式技能匹配级联（注意：子代理调研给出的 2604.20133 编号不准，正文以 2502.05907 为准）。

**提炼**：自动分解是可行的，且常常优于人工固定分解；决策信号包括任务复杂度、依赖 DAG、上下文隔离需求、成本预算、历史成功率；数量上界来自计划步数、成本预算、最小骨干 + 按需扩展、剪枝。**没有任何系统把"是否拆 + 拆几个 + 什么拓扑 + 验证"合成一个原则性决策**——这正是可以差异化的地方。

### 2.4 多模型辩论与多样性

- **Du et al., Multiagent Debate** ✅ [2305.14325](https://arxiv.org/abs/2305.14325)：算术 67.0%→81.8%，GSM8K 77.0%→85.0%，MMLU 63.9%→71.1%；2–4 轮单调提升；即使初始全错也能收敛到对。
- **Mixture-of-Agents** ✅ [2406.04692](https://arxiv.org/abs/2406.04692)：分层 proposer→aggregator；仅用开源模型在 AlpacaEval 2.0 上 65.1% vs GPT-4o 57.5%；**聚合优于挑选**，模型多样性是关键。
- **Peacemaker or Troublemaker（sycophancy）** ✅ [2509.23055](https://arxiv.org/abs/2509.23055)：去中心辩论会" disagreement collapse"；**有主持人的集中式显著更好**；主持人自身谄媚不敏感。
- **The Cost of Consensus** ✅ [2605.00914](https://arxiv.org/abs/2605.00914)（ACM AIAS 2025，DOI 10.1145/3786335.3813137）：**同构模型的无引导辩论未必胜过单 agent 自纠错**——增益主要来自"修订提示"本身。
- **Multi-Agent Debate Strategies: Survey** ✅ [2607.26212](https://arxiv.org/abs/2607.26212)：141 篇系统综述；领域收敛到"静态全连接 + 逐字交换 + 投票"的默认设计，缺乏系统比较。
- **LLM-as-a-Judge** ✅ [2306.05685](https://arxiv.org/abs/2306.05685)：位置/长度/自我偏好偏差；评审应用不同模型。

**提炼**：讨论室要有效，必须（a）**异构模型**，（b）**必须有主持人**（集中式），（c）**2–4 轮**，（d）主持人要独立评估、保留分歧而不是一味求共识。同构 + 无主持人 = 浪费 token。

### 2.5 决策规则提炼（给设计用）

**该拆的信号**：子任务独立且可机械验证；写范围不重叠；需要并行吞吐（多 provider 配额）；单上下文装不下；长程可分解流水线（固定 3–4 角色）。

**不该拆的信号**：定位明确的局部修复；单文件/强顺序耦合/易合并冲突；工具密集；缺验证信号；单 agent 已能做好（能力饱和）；简单任务（用级联/路由更省）。

**任务类型策略（用户方针，优先于通用规则）**：

| 任务类型 | 典型信号 | 默认编排 |
|---|---|---|
| 单个代码模块（实现/修改） | 单文件/单模块、写范围集中、强顺序耦合 | **单 agent，不拆** |
| 代码测试（写测试、跑测试、回归、覆盖率） | 测试用例、多个模块的验证、CI | **可拆**（并行，2–4） |
| 方法讨论 / 方案评审 / 设计 | 多方案对比、架构讨论、评审 | **可拆**（多角色/多模型 + 主持人） |
| 技术调研 / 资料检索 | 多来源、跨仓库、检索汇总 | **可拆**（并行调研 + 汇总） |

一句话：**"写代码"默认收敛到单 agent；"验证 / 讨论 / 调研"才并行。** 这与文献一致——代码实现的收益主要来自接口、上下文工程与验证，而测试、讨论、调研天然是可并行、可验证或需要多视角的任务。

---

## 3. 设计提案

### 3.1 目标与非目标

目标：

- 用户不再选择"模式"；只有一个默认能力集，系统按需自动编排。
- 拆分决策保守、可解释、可复现（决策 ⟺ 日志）。
- 保留讨论室作为**功能**（用户主动发起的多模型讨论），不是模式。
- 保留 quick-qa / secure 这类**放置/权限约束**（它们不是"工作方式"，而是数据边界）。

非目标：

- 不做"永远多 agent"的默认。
- 不追求 AFlow 式在线 MCTS 搜索（先离线/规则化，别在推理热路径上做重型搜索）。
- 不改动 session 格式世代（`agentPreset` 字段保留，兼容旧会话）。

### 3.2 方案 A：单预设 + 模型自主（最小闭环）

做法：

1. 把 `standard` 作为唯一主预设（可改名 `auto`），挂载：全工具 + `subagent`/`subagent_fork` + `workflow` + `tool-agent-team`（若部署挂了 agent-team）+ 讨论室服务（若部署挂了）。
2. 删除 `dispatch` / `team` 两个预设及其 patch 文件；`ptc` / `minimal` 作为开发者可选（保留 hidden）。
3. UI：hero chip 从"下拉选择"改为**只读标签**（"自动编排"）；设置区从"模式选择"改为"编排偏好"（自动 / 手动 / 调试），默认自动。
4. 子代理不再按模式限制：去掉 `allowedAgentPresets` 的模式白名单（保留 `agentPreset` 作为"子代理用什么能力集"的可选覆盖）。
5. 模型自主：沿用现有 `tool-workflow` 指引，但改成"**默认单 agent；当满足条件时主动拆分**"，并把任务类型策略写进指引：**单个代码模块不拆；代码测试 / 方法讨论 / 技术调研可拆**（见 3.3）。

效果：用户零选择；拆分能力仍在，决策由模型按提示词执行。改动小、风险低，且立刻消除"模式"概念。

### 3.3 方案 B：规划器驱动自动编排（目标态）

在方案 A 之上，把"是否拆 + 拆几个"从提示词提升为**系统能力**：

**触发点**：会话首轮的规划阶段（plan mode）或用户显式 `/orchestrate`。不在推理热路径上额外塞一次模型调用——优先用规则/轻量分类，只有不确定时才调 LLM 规划器。

**输入信号**：

- 任务文本与用户约束；
- 工作区结构：文件树、模块边界、依赖、测试是否存在；
- git 状态（是否有未提交改动、是否多模块）；
- 历史：同类任务过去的拆分方案与成功率（ADAS archive 思路）；
- 模型网关：可用 provider/model、配额、并发余量。

**第一步：按任务类型定策略（用户方针）**：

| 任务类型 | 默认决策 | 数量 | 执行载体 |
|---|---|---|---|
| 单个代码模块（实现/修改） | **不拆** | 1 | 主 agent 直接做 |
| 代码测试 | 拆 | 2–4 | `workflow` / `subagent` 并行跑用例与模块 |
| 方法讨论 / 方案评审 | 拆 | 2–3 | 讨论室式：多角色/异构模型 + 主持人 |
| 技术调研 | 拆 | 2–4 | `workflow` 并行检索 + 汇总 |
| 跨模块实现（写范围不重叠 + 有测试） | 拆 | 2–4 | `workflow` / `subagent` |
| 局部 bug 修复 / 单文件重构 | 不拆 | 1 | 主 agent（流水线更优） |

**第二步：通用闸门（任一不满足则降级为不拆）**：

| 条件 | 决策 |
|---|---|
| 子任务独立、写范围不重叠、且有机械验证（测试/build/lint） | 允许拆分，N = min(独立分支数, 4) |
| 需要并行吞吐且多 provider 有配额 | 允许拆分，N ≤ 并发上限 |
| 单上下文装不下（大量文件/长程探索） | 允许拆分（上下文隔离） |
| 局部修复、单文件、强顺序耦合、工具密集、无验证 | 不拆 |
| 单 agent 基线已能做好（能力饱和） | 不拆 |
| 需要多模型多样性/对抗性检验 | 走讨论室（2–3 个异构模型 + 主持人，2–3 轮） |

**策略是可配置 Config，不硬编码**：任务类型识别沿用 `classifyTask` 的关键词/级联思路（`tool-subagent/src/model-selection.ts:343-349`），每类默认策略与数量上限作为 planner 的 `Config` 字段，可从 `cordis.yml` 覆盖（符合仓库"部署相关选择必须是 Config"的约定）。识别不确定时才升级为 LLM 规划器。

**多模块分发的模型池约束（关键）**：

- 分发打破的是**串行、上下文与吞吐**；要打破**单供应商的 API 限流**，必须让子 agent 选择**不同池的模型**——**单个供应商无法承载全部并发**。
- 选模顺序：先按任务类别匹配能力标签（`code` / `reasoning` / `flash` / `sensitive`），再在候选中按"**池分散**"排序，优先选与已选子 agent **不同 provider/池**的模型，并读取 model-gateway 的池并发余量与配额。
- 数量公式：`N = min(独立模块簇数, Σ 各池可用并发余量, 硬上限 8)`；并发/总 agent 上限随池余量动态，而不是固定 4。
- 池边界要可配置（provider 还是 key）；当前 `ModelCapabilityTag` 只有 tags/cost/speed/priority（`tool-subagent/src/model-selection.ts:31-48`），需要增加"限流池"维度，或直接用 provider 作为池键。
- 敏感/合规任务仍走指定池（如 `LKL-GLM-5.2-FP8`），不参与分散。
- 每个子 agent 的 provider/model 选择记入会话（已有 `subagent/model-auto-selection`，`tool-subagent/src/index.ts:309`），保证"决策 ⟺ 日志"。
- 代价：不同模型的能力/风格差异会影响多模块产出的一致性，因此分发后必须有集成/验证收口（见下）。

**计划结构（durable）**：新增 `orchestration/plan` 会话事件 + 投影，记录：模式（single/pipeline/fan-out）、N、每个子任务的 prompt/write scope/验证方式、依赖 DAG、预算上限、决策依据。UI 展示计划，用户可改（计划是"可审批的"，符合现有 plan mode 的交互）。

**执行载体**：

- 少量委派（1–3 个）→ `subagent` 工具（并行发起）。
- 大规模/结构化 → `workflow` 引擎（`agent()`/`pipeline()`/`parallel()`，DAG 并行）。
- 持久协作（跨轮次、需要看板）→ `agent-team`。
- 多模型辩论 → `discussion-room`。

**兜底**：验证失败 → 回退单 agent 重做；触达预算/并发上限 → 停止并报告；写冲突 → write scope + 单写者 + `FS_STALE_VERSION` 重试（team 工具已有）。

**成本**：规划器本身一次调用；用"关键词→嵌入→LLM"级联（EvoAgent 模式）控制；所有决策记入会话（延续 `subagent/model-auto-selection` 的先例）。

### 3.4 讨论室的重新定位

- 不是模式，是**功能/动作**：用户显式发起"多模型讨论"，或规划器在"需要多样性/对抗性验证"时建议。
- 默认异构模型 + 主持人 + 2–3 轮（文献支持）；同构无主持人直接拒绝或降级为单 agent 自纠错。
- 与 `secure`/`quick-qa` 一样，属于"数据边界/交互形态"，不属于"编排方式"。

### 3.5 数量 / 并发 / 预算默认值建议

结合现有配置与文献（2–5 个并行、总数十余、并发受 cores 限制）：

| 参数 | 现状 | 建议（自动模式） | 理由 |
|---|---|---|---|
| `maxActiveSubagents` | 8 | 4 | 文献收益在 2–5，超出收益递减 |
| `maxDepth` | 1 | 1 | 递归放大错误，保持浅 |
| workflow `maxConcurrentAgents` | min(16, cores-2) | 4 | 与 agent 数对齐 |
| workflow `maxTotalAgents` | 1000 | 16 | 自动模式兜底 |
| team `maxMembers` | 8/16 | 8 | 保持 |
| discussion `maxParticipants` | 6 | 3–4 | 2–3 个异构模型 + 主持人足够 |

上表是**硬上限而非固定目标**：实际 N 按 §3.3 的公式随各池并发余量动态取值（单模块实现固定 1，多模块/测试/调研才按池分散）。
| discussion `maxRoundLimit` | 5 | 2–3 | 2–4 轮后边际收益低 |

### 3.6 迁移路径

1. **阶段 1（方案 A）**：合并预设、去掉选择 UI、保留会话字段与投影。影响面：presets、`ui-agent-preset`、`agent-preset-registry` 的远程面与设置命名空间、locale。需按仓库规则写 upgrade guide（`dsh-create-upgrade-guide`）。
2. **阶段 2（决策显式化）**：把 `tool-workflow`/persona 的"是否拆分"指引改成明确准则；把现有 `subagent/model-auto-selection` 扩展为"编排决策"日志。
3. **阶段 3（方案 B）**：新增 `orchestration/plan` 事件/投影 + 规划器服务 + UI 计划卡；接入 workflow/team/discussion。
4. **阶段 4（学习闭环）**：记录计划与结果，形成归档；离线校准阈值（如"能力饱和"判据），不要在线 MCTS。

### 3.7 风险与开放问题

- 规划器自身增加延迟/成本 → 规则优先、级联、可关闭。
- 错误拆分比不拆更糟（MAST）→ 保守规则 + 计划需用户确认。
- 验证是成败关键 → 没有机械验证就不拆。
- 写冲突 → write scope + 单写者 + 版本守卫。
- 成本随 N 线性 → 预算上限与可见提示。
- 文献多为 2025 年前后，模型能力变化快；Kim et al. 的"能力饱和"阈值等需在自家任务上校准。
- 旧会话兼容：`agentPreset` 字段与 `agent-preset/selected` 事件保留，老会话仍按原组合回放。

---

## 4. 参考文献

**失败与规模**

- Cemri et al., *Why Do Multi-Agent LLM Systems Fail?* https://arxiv.org/abs/2503.13657
- Kim et al., *Towards a Science of Scaling Agent Systems* https://arxiv.org/abs/2512.08296
- Qian et al., *Scaling Large Language Model-based Multi-Agent Collaboration* https://arxiv.org/abs/2406.07155
- Xie et al., *From Spark to Fire: Error Cascades in Multi-Agent Collaboration* https://arxiv.org/abs/2603.04474
- Zhang et al., *Cut the Crap (AgentPrune)* https://arxiv.org/abs/2410.02506
- Tran et al., *Multi-Agent Collaboration Mechanisms: A Survey* https://arxiv.org/abs/2501.06322
- Guo et al., *Large Language Model based Multi-Agents: A Survey* https://arxiv.org/abs/2402.01680

**代码任务实证**

- Xia et al., *Agentless* https://arxiv.org/abs/2407.01489
- Yang et al., *SWE-agent* https://arxiv.org/abs/2405.15793
- Wang et al., *OpenHands* https://arxiv.org/abs/2407.16741
- Hong et al., *MetaGPT* https://arxiv.org/abs/2308.00352
- Qian et al., *ChatDev* https://arxiv.org/abs/2307.07924
- Li et al., *More Agents Is All You Need* https://arxiv.org/abs/2402.05120
- Chen et al., *FrugalGPT* https://arxiv.org/abs/2305.05176
- Ong et al., *RouteLLM* https://arxiv.org/abs/2406.18665
- Zan et al., *Multi-SWE-bench* https://arxiv.org/abs/2504.02605

**自动编排与分解**

- Zhang et al., *AFlow* https://arxiv.org/abs/2410.10762
- Hu et al., *ADAS (Meta Agent Search)* https://arxiv.org/abs/2408.08435
- Shang et al., *AgentSquare* https://arxiv.org/abs/2410.06153
- Shen et al., *HuggingGPT* https://arxiv.org/abs/2303.17580
- Wang et al., *Plan-and-Solve* https://arxiv.org/abs/2305.04091
- Erdogan et al., *Plan-and-Act* https://arxiv.org/abs/2503.09572
- Kim et al., *LLMCompiler* https://arxiv.org/abs/2312.04511
- Liu et al., *DyLAN* https://arxiv.org/abs/2310.02170
- Wang et al., *MetaGen* https://arxiv.org/abs/2601.19290
- *EvoAgent* https://arxiv.org/abs/2502.05907

**多模型辩论与多样性**

- Du et al., *Improving Factuality and Reasoning through Multiagent Debate* https://arxiv.org/abs/2305.14325
- Wang et al., *Mixture-of-Agents* https://arxiv.org/abs/2406.04692
- Yao et al., *Peacemaker or Troublemaker (Sycophancy)* https://arxiv.org/abs/2509.23055
- *The Cost of Consensus* https://arxiv.org/abs/2605.00914
- Motger et al., *Multi-Agent Debate Strategies: Survey* https://arxiv.org/abs/2607.26212
- Zheng et al., *Judging LLM-as-a-Judge* https://arxiv.org/abs/2306.05685

---

## 5. 实施状态（2026-11-15）

按"池的数据模型 → 余量所有者 → 配置面 → planner 接入"落地了四步，全部通过类型检查与单元测试。

### 5.1 池的数据模型与分散选模

- `packages/subagent/tool-subagent/src/model-selection.ts`
  - `ModelCapabilityTag.pool`（并发池键，缺省=provider）+ schema/校验。
  - `modelPoolOf`、`candidatesForCategory`（重构）、`selectModelsForFanout`：按类别选候选，优先挑有余量的池；池满回退最优候选并标 `oversubscribed`。
- `src/model-selection-state.ts`：会话策略 schema 携带 `pool`。
- 验证：`tsc -b` 通过；`tests/model-selection.spec.ts` +7 例。

### 5.2 余量所有者

- `src/model-pool.ts`：`ModelPoolLimit` / `ModelPoolStatus`、`assertModelPoolLimits`、`ModelPoolTracker`（`headroomOf` / `acquire` / `release` / `snapshot`）、`modelPoolHeadroom`。实例持有，无全局状态。
- `src/model-pool-service.ts`：`SubagentModelPoolService`（`subagentModelPools`），Config `limits`（部署相关，可 cordis.yml 覆盖），默认空=不限制。
- 验证：`tests/model-pool.spec.ts` +6 例。

### 5.3 池配置面（client）

- `packages/client/ui-settings-subagent/`：`ModelCapabilityTag.pool`、`setCapabilityPool` 透传（controller / card / section / fields）、en/zh locale。
- 验证：`tsc -b` 通过；客户端测试在本 fork 缺 `@testing-library/react`，无法执行（已确认）。

### 5.4 planner 接入

- `src/orchestration.ts`：
  - `planFanout(tasks, routes, capabilities, headroom, maxAgents)` → `{ kind: single|fan-out, assignments, oversubscribed }`；单任务保持单 agent，多任务按 `maxAgents` 截断。
  - `decideOrchestration(signals)`：把用户方针编码成纯策略——**单个代码模块不拆；耦合或无机械验证的代码不拆；测试/调研可拆；方法讨论走讨论室**；数量受 `units`、`maxAgents`、池容量三重约束。空 headroom 表=未配置池（不强制），声明了池但全满则降级为 single。
- `src/orchestration-service.ts`：`SubagentOrchestrationService`（`subagentOrchestration`），读会话策略 + 池余量，写 `orchestration/plan` 日志事件；在 `subagent/start` 边按子会话请求头路由推导池并占槽，`subagent/end` 边释放（`modelPoolForRoute` 纯函数）；re-export `decideOrchestration` 等策略 API。
- `src/index.ts`：`subagent` 工具在自动选模时优先走 planner（无服务时回退原 `selectModelForTask`）；预约由服务在 start 边自行记账，工具不再介入。
- `packages/core/session/src/known-event-types.ts`：登记 `orchestration/plan`（该文件由生成器产出，本 fork 无生成器，手动按字母序加入）。
- `packages/bundle/web-app/presets/standard.patch.yml`：挂载 `subagent-model-pools` 与 `subagent-orchestration`（默认 `limits: []`，未配置时行为与原来一致）。
- 打包：`package.json` 增加两个子路径导出，`tsdown.config.ts` 增加两个入口。
- 验证：`tsc -b` 通过；`vitest` 41/41；tsdown 构建出 `lib/model-pool-service.js`、`lib/orchestration-service.js`；从 web-app 解析 `decideOrchestration`/`planFanout`/`SubagentOrchestrationService` 成功；预设 YAML 结构校验无重复 id。

### 5.5 已知限制与下一步

- **预约改为 start 边记账**：`subagent/start` 先于 `subagent/end`，配对完整，无竞态；若子会话在 start 边不可被 `ctx.sessions.get` 解析，则该子不记账（软限制，不阻断）。
- **池上限默认空**：未配置 `limits` 时 planner 只做分散建议、不做强制；部署需在 cordis.yml 声明各池并发上限才会真正限流。
- **决策层已有策略，缺信号来源**：`decideOrchestration` 已编码用户方针，但 `units`/`coupled`/`verifiable`/`kind` 这些信号尚未从仓库结构（文件树、依赖、git 改动范围）与任务文本提取；自动触发器（任务开始时调用决策）是下一步。
- **讨论室/测试/调研的自动编排**尚未接入 planner；讨论室仍是独立功能。

### 5.6 模型池按工作性质划分（11-16）

把自由文本"擅长方向 tags"换成**结构化的工作性质**，模型池按性质组织、按性质接入：

- 性质枚举（封闭集合）：`code` 代码 / `test` 测试 / `research` 调研 / `discussion` 讨论 / `sensitive` 敏感 / `simple` 简单。
- `ModelCapabilityTag.natures: ModelWorkNature[]`（替代 `tags`）；`taskCategoryToNature` 把 `classifyTask` 的 `code/reasoning/simple/sensitive` 映射到 `code/research/simple/sensitive`。
- 选择：`selectModelsForNature(nature, count, routes, capabilities, headroom)` 先按性质过滤，再跨并发池分散；`selectModelsForFanout` 的产出改记 `nature`。
- UI：模型池设置里每个模型勾选"工作性质"（多选），en/zh 文案同步；`list_subagent_models` 展示 `natures:` 而非 `tags:`。
- 验证：`tsc -b`（host + client）通过；`vitest` 45/45；tsdown 构建通过；客户端测试仍受缺 `@testing-library/react` 限制。
- 兼容性：会话策略 zod 对旧事件缺少 `natures` 时默认 `[]`（旧记录可读，但需重新配置性质才会参与自动路由）。
- 下一步：`planFanout` 目前按任务文本分类选择；多模块触发器应改用 `selectModelsForNature(nature, …)`，让"按工作性质接入的模型"真正被分发使用。

### 5.7 网关瘦身 + 统一分类器（11-16，方案 B）

原网关与模型池重复：两套关键词分类器、两套"类别→路由"配置，且网关的大半策略没有运行时消费者。按方案 B 处理：

- **删除空转模块**：`model-gateway/src/` 下的 `routing.ts`、`escalation.ts`、`budget.ts`、`release.ts`、`classify.ts`、`assert-never.ts`。这些只被 `index.ts` 导出，`resolveRoute` / `nextEscalation` / `allocatePoolBudget` / `validateReleaseTaskSpec` / `classifyGatewayTask` 在全仓没有消费者；运行时 `model-gateway-failover` 只读 `settings.routing` 的扁平链。
- **网关只保留"故障切换 + zone + tier"**：`ModelGatewayRouteEntry = { zone, provider, model, tier }`（去掉未消费的 `category`）；`ModelGatewaySettings = { enabled, routing }`（去掉 `expertQuota` / `tokenBudget`）。运行时行为不变：请求出错后按 tier（expert→pool→local）切换；`secure-zone` 仍读 `zone==='secure' && tier==='local'`。
- **设置页去重**：`ui-settings-model-gateway` 删除类别列、专家限额、Token 预算（控制器 / 区块 / 文案），路由板变成 zone × provider/model/tier。
- **统一分类器**：网关不再有分类器，全仓只剩模型池的 `classifyTask` + `taskCategoryToNature`。
- 验证：`tsc -b`（model-gateway、model-gateway-runtime、session-controller、ui-settings-model-gateway）全部通过；`vitest` 45/45；网关 tsdown 构建通过；全仓无 `model-gateway/src/{routing,escalation,budget,release,classify,assert-never}` 残留引用。
- 兼容：旧设置文档用 zod 非严格对象，未消费的 `category` 会被剥离；旧路由表仍是有效的 zone+tier 链。

### 5.8 模式合并 + 自动编排落地（11-16）

- **预设合并**：删除 `presets/dispatch.patch.yml`、`presets/team.patch.yml`；`package.json` 的 `files` 与 `dsh.bundle.patch` 同步。可见预设只剩 `standard`（其余为 hidden 的开发者/放置类）。
- **移除模式选择**：hero chip 在可见预设 ≤1 时渲染静态标签（不再有菜单）；设置区 intro 与预设名改为"自动编排"；旧会话仍可读（`display.ts` 保留 legacy 名称）。
- **信号提取**：`orchestration-signals.ts` 的 `classifyWorkKind`（code/test/research/discussion）与 `deriveOrchestrationSignals`（按顶层目录数模块、根清单/根文件判耦合、验证信号透传）。
- **决策执行**：`SubagentOrchestrationService.planTask(session, task, input)` = 派生信号 → `decideOrchestration` → `selectModelsForNature` 跨池分配 → 写 `orchestration/plan`（含 `decision`）。
- **执行工具**：`orchestrate` 工具（`orchestrate-tool.ts`）在挂载 planner 的作用域注册，按计划在指定路由上并行启动子代理；未挂载时工具不出现。
- 验证：`tsc -b`（tool-subagent、ui-agent-preset）通过；`vitest` 50/50；tsdown 构建通过。
- 剩余：**任务开始时的全自动触发**（无需模型调用 `orchestrate`）需要在 agent 循环/首轮 hook 上接入，属于架构决策；当前由模型按工具描述调用，系统负责拆分与选模。

### 5.9 迁移与兼容（无 docs/，记录于此）

本 fork 移除了 `docs/`，升级说明按仓库约定记在包 README/报告，不建 `docs/upgrade-guide`。

**预设**
- `dispatch`、`team` 预设与其 patch 文件已删除；可见预设只剩 `standard`。
- 旧会话：`agentPreset` 投影从创建头读取，仍按原组合回放（`display.ts` 保留 legacy 名称显示）；新会话一律 `standard`。
- 通过 SDK/JSON-RPC 指定 `agentPreset: dispatch|team` 的调用会返回 `agent-preset/not-found`，改用 `standard`。

**模型网关设置（`model-gateway-settings`）**
- 路由项不再有 `category`；`expertQuota`、`tokenBudget` 字段删除（zod 非严格对象会剥离旧值）。
- 迁移：把原先"按类别选路"的意图改为模型池的"工作性质"（`modelCapabilities.natures`）；故障切换链保留 `zone + tier`。

**模型池设置（`subagent-model-selection-settings`）**
- `modelCapabilities[].tags` → `natures`（封闭枚举 code/test/research/discussion/sensitive/simple）；旧事件缺 `natures` 时默认 `[]`，需重新配置才会参与自动路由。
- 会话事件 `subagent/model-selection-policy` 的 payload 形状变化，旧会话可读但自动选模需重配。

**验证**：`tsc -b`（tool-subagent、ui-agent-preset、model-gateway、model-gateway-runtime、session-controller、ui-settings-model-gateway）通过；`vitest` 50/50；tsdown 构建通过。

### 5.10 首轮自动触发（11-16）

- `mentionedFiles(text)` / `isTestPath(file)`：从任务文本提取路径信号、识别测试文件。
- `SubagentOrchestrationService` 监听 `agent/pre-step`：仅在**首轮第一步**（`step===1 && lastTurn===0`）且该会话未触发过时，用任务文本 + 提到的文件派生信号 → `planTask` → 写 `orchestration/plan`；若决策为 fan-out，注册 `orchestration:plan` 系统提示上下文（`ORCHESTRATION_PLAN` 顺序位，置于非缓存区）。
- 顺序保证：`preStep` 先 dispatch `agent/pre-step` 再组装系统提示（`agent-loop/agent.ts`），因此本轮即可见。
- 上下文是已记录 `orchestration/plan` 的纯函数，满足"模型可见 ⟺ 已记录"。
- 保守性：任务文本未提及文件时 `units=1` → 决策 single，不注入；有明确多模块证据才拆分。
- 验证：`tsc -b` 全部通过；`vitest` **53/53**；tsdown 构建通过。

### 5.11 `/discussion` 命令与三处设置分工（11-16）

- **`/discussion <topic>`**：由 `discussion-room` 服务注册（`src/command.ts`）。从模型目录挑前 3 个不同 provider 作参与者、最后一个作主持人，创建有界房间；客户端 `/` 菜单本地化为"讨论"（`ui-commands` builtin face）。
- **三处设置分工**（同步文案后）：
  - **内置插件**：容器页，承载"子智能体"等插件设置；`maxDepth` / `maxActiveSubagents` 限定 agent 的**规模**，不选模型。
  - **模型网关**：zone × tier 的**故障切换链**，只在请求失败时按 expert→pool→local 切换；不选模型、不拆 agent。
  - **模型池**：工作性质 → 模型 + 并发池；`orchestrate` 与子代理按它选模型并跨池分发。
  - 拆分决策本身在编排层（`decideOrchestration`），由首轮 hook / `orchestrate` 触发，不由这三个设置决定。

### 5.12 三处设置结构同步（11-16）

按 `ui-settings-plugins` 的设计（宿主插件的配置页注册为它的 tab），把模型池与模型网关从顶层 `settings.section` 迁为**内置插件页的 `settings.plugins.tab`**：

- 设置导航不再有独立的"模型池 / 模型网关"行；**内置插件**页现有三个 tab：插件清单（order 10）、模型池（order 40）、模型网关（order 45）。
- `ModelPoolSection` / `ModelGatewaySection` 的 props 从 `settings.section` 改为 `settings.plugins.tab`（两者都不用 section 的 `close`）。
- 文案：内置插件 intro 说明它承载插件清单/模型池/模型网关；模型池 nav/title 中文改为"模型池"。
- 验证：`tsc -b`（ui-settings-subagent、ui-settings-model-gateway、ui-settings-plugins）通过。

### 5.13 三处设置前端按现状对齐（11-16）

- **模型网关**：package.json 与 `locale/en|zh.json` 元数据仍写"expert quota / token budget"，改为"分级故障切换路由表"；页面本身已在 §5.7 瘦身。
- **模型池**：前端已是 `natures` + `pool`（§5.6），本次把 nav/title 中文从"Model Pool"改为"模型池"，package.json/locale 描述改为"插件页 + 内置插件页模型池 tab"。
- **内置插件**：intro 说明它承载插件清单/模型池/模型网关；作为这两页的容器。
- **预设展示**：`display.ts` 的 `BUILT_IN_PRESET_KEYS` 与 `ui-agent-preset` locale 删除已不存在的 `dispatch` / `team` / `discussion-room` 展示键（前端不再出现任何旧模式名）；旧会话这些 id 直接显示原始 id。
- 验证：`tsc -b`（agent-preset-registry、ui-agent-preset、ui-settings-subagent、ui-settings-model-gateway、ui-settings-plugins）通过；全仓 client/preset 已无"标准/分发/团队/讨论室"模式名残留。

### 5.14 模式选择界面全量清除（11-16）

- **`ui-agent-preset`**：删除 hero chip、会话头标签、设置区、创建插件入口、指南弹窗与相关 store/控制器/analytics（12 个文件 + 2 个 CSS）；包只保留 `settings.agentPreset` 词典与 display 再导出（供插件列表命名）。
- **`ui-conversation`**：删除 `conversation.hero.agentPreset` slot 声明/渲染/`HeroAgentPresetOwnerProps`，及提交分析里的 `agent_preset` 字段。
- **`product-analytics`**：删除 `agent_preset_switch` 事件与 `AnalyticsPreset` 类型。
- **`ui-settings-plugin-inventory`**：删除"选择要查看的 Agent 预设"切换器（含 `switcherLabel`/`presetOptionDefault`/`presetOptionBroken`/`matchesInOtherPresets` 文案与 `Menu`），固定显示默认预设。
- **`cordis-client-runner`**：slot-catalog 移除该 slot 条目与三个旧 occupant（生成器不在本 fork，手动清理）。
- 验证：`tsc -b`（全部相关包）通过；重建 8 个客户端 bundle，产物中已无 `conversation.hero.agentPreset` / `AgentPresetLabel` / `选择要查看的 Agent 预设` / `标准模式`。

### 5.15 设置归属回退 + 模型池改成"池选模型"（11-16）

- **归属回退**：模型池、模型网关从 `settings.plugins.tab` 改回独立 `settings.section`（设置导航里各自一行），不再放进"内置插件"页；相关 props/注册/元数据同步回退。
- **模型池改为池优先**：UI 不再让每个模型勾"工作性质"，而是按**工作性质（池）分区**，每个池里勾选参与的模型（`池 → 模型`）。底层仍存 `modelCapabilities[].natures`（与"池包含模型"等价），选择逻辑按性质过滤。
- 验证：`tsc -b`（ui-settings-subagent、ui-settings-model-gateway、ui-settings-plugins）通过；三个 bundle 重建完成。

### 5.16 模型网关故障切换改为拓扑图（11-16）

- `ModelGatewaySection` 的"三列卡片板"改为 **failover 拓扑**：`请求 → 路由节点 → 路由节点 → …`，节点按运行时实际的 tier 顺序（expert → pool → local）排列，节点显示 provider/model + tier 徽标，点击节点打开编辑弹窗；下方按 zone 提供"添加路由"。
- 文案：`routingTitle` = "故障切换拓扑"，新增 `topologySource`（请求）。
- 验证：`tsc -b`（ui-settings-model-gateway）通过；bundle 重建完成。
- 前端由 `lakala/TC-kimi-k3.1-pro` 收尾：补齐与运行时一致的 `provider\0model` 去重（首条出现决定 tier），修掉未定义的空态 `css.hint`，删除旧三列看板遗留的死 CSS 与未引用的 `routingRemove` 文案；`tsc -b` 与 bundle 均通过，CSS 使用/定义 33/33 对齐。
