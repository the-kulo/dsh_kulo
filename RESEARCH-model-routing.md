# 模型路由核心设计提案

> 范围：deepseek-harness 现状盘点 + 共享模型路由核心的设计提案。
> 结论：把“模型路由”收敛成**一个纯函数**（资格过滤 + 排序），由网关故障切换与子智能体自动选择共同消费；六个变量中，多模态与上下文窗口做硬门槛，**智慧评分排序第一**，擅长方向只在同一智慧阶内参与排序（sensitive 仍为门槛），zone 作为 profile 的键。
> 状态：设计提案；「分类」一环已落地（见 §11），**路由核心纯包尚未落地**。

## 摘要

1. 现在没有“一个路由函数”，而是**两套互不相通的路由**：网关故障切换（zone × tier）与子智能体自动选模型（natures/cost/speed/priority）。它们各自重复定义了 `AllowedModelRoute`，且都不完整。
2. 你列的六个变量，现状覆盖 3 个（价格、速度、擅长），缺 3 个（上下文窗口、多模态、智慧程度），并且**没有任何一条路径把 zone 传进子智能体选择**。
3. 上下文窗口与多模态是**实时能力事实**（来自 `ctx.llm`），价格/速度/智慧/擅长是**部署声明事实**（来自配置）。两类必须分层取数，不能塞进同一张表。
4. 多模态与上下文是**能力门槛**：不满足的请求发出去必失败（`packages/llm/llm/src/index.ts:1156` 已因缺 image 拒请求），不应参与打分；其余四个是**偏好**，适合排序。
5. 偏好顺序按用户要求：**智慧评分第一**（高阶模型全方位优于低阶），**同一智慧阶内才看擅长方向**，再速度 → 价格 → priority → tier；`sensitive` 保留硬门槛。
6. 建议新增纯包 `@deepseek-ai/dsh-model-routing` 拥有路由规则与 zone 词汇，`model-gateway` 与 `tool-subagent` 作为消费方接入；默认行为与现状一致，新变量按配置逐步启用。

---

## 1. 现状盘点（代码证据）

### 1.1 两套路由

**A. 网关故障切换**

| 角色 | 位置 |
|---|---|
| zone / tier 词汇 | `packages/subagent/model-gateway/src/types.ts:6`（`Zone = 'workspace' \| 'quick-qa' \| 'secure'`）、`:9`（`ModelTier = 'expert' \| 'pool' \| 'local'`） |
| 路由表项 | `packages/subagent/model-gateway/src/settings.ts:9-18`（`{ zone, provider, model, tier }`） |
| 设置服务 | `packages/subagent/model-gateway/src/settings.ts:85-133`（`ModelGatewayConfig`，`current()` / `effectiveRouting()`） |
| 故障切换执行 | `packages/llm/model-gateway-runtime/src/index.ts:84-95`（`failoverChain`）、`:105-109`（`nextRoute`）、`:43`（`TIER_RANK`） |
| zone 归一 | `packages/llm/model-gateway-runtime/src/index.ts:74-76`（`gatewayZoneOf`：非 quick-qa/secure 一律 workspace） |

排序规则：`TIER_RANK` 升序（expert → pool → local），同 tier 按表内顺序；失败时前进一条，**不回头**（`nextRoute`，`index.ts:105-109`）。

**B. 子智能体自动选模型**

| 角色 | 位置 |
|---|---|
| 能力标签 | `packages/subagent/tool-subagent/src/model-selection.ts:47-66`（`natures, autoSelectable, priority?, cost?, speed?, pool?`） |
| 任务分类 | `.../model-selection.ts:371-377`（`classifyTask`：关键词正则 → sensitive/code/reasoning/simple） |
| 排序 | `.../model-selection.ts:341-353`（`compareModelCapabilities`：priority ↓ → cost 便宜 → speed 快 → id） |
| 资格过滤 | `.../model-selection.ts:441-451`（`eligibleCandidates`） |
| 分类候选 | `.../model-selection.ts:501-522`（`candidatesForCategory`，sensitive 只接受 `LKL-GLM-5.2-FP8`） |
| 单选 / 扇出 | `.../model-selection.ts:532-540`、`:555-567`、`:580-597` |
| 调用与记录 | `packages/subagent/tool-subagent/src/index.ts:299-323`（写 `subagent/model-auto-selection`） |
| 扇出规划 | `packages/subagent/tool-subagent/src/orchestration.ts:44-67`（`planFanout`） |
| 并发池 | `packages/subagent/tool-subagent/src/model-pool.ts:47`（`ModelPoolTracker`） |

### 1.2 六个变量的覆盖情况

| 变量 | 网关故障切换 | 子智能体选择 | 建议归属 |
|---|---|---|---|
| 价格 | ✗ | ✓ `cost`（free/low/standard/high） | 声明能力，排序 |
| 上下文窗口 | ✗ | ✗ | 实时能力，**硬门槛** |
| 多模态 | ✗ | ✗ | 实时能力，**硬门槛** |
| 速度 | ✗ | ✓ `speed`（fast/balanced/slow） | 声明能力，排序 |
| 智慧程度 | ✗（tier 是故障切换偏好，不是智慧） | ✗ | 声明能力，**数值评分**，排序第一键 |
| 擅长方向 | ✗ | ✓ `natures` | 声明能力，同智慧阶内的排序键（sensitive 仍为门槛） |
| zone | ✓ 键 | ✗（策略是 Session 级，未读 zone） | profile 的键 |

### 1.3 数据来源分层

- **实时能力**：`ctx.llm.listModels(provider)` 给 `inputModalities`（`packages/llm/llm/src/index.ts:773`、`types.ts:365-376`）；`resolveModelInfo` 给 `contextWindow`（`index.ts:811`、`types.ts:379-382`）；provider 在线性由 `listProviders()` 给出。
- **声明能力**：价格/速度/智慧/擅长/优先级/是否可自动选择/并发池，均由部署或用户设置声明。
- **请求事实**：所需多模态来自消息内容；所需上下文来自投影（`packages/llm/token-meter/src/index.ts:122-126` 的 `contextPressure`）；擅长方向来自 `classifyTask` 或调用方显式指定。
- **zone**：Session 投影 `zone`（`packages/api/session-controller/src/types.ts:660`、`zone.ts:36-43`），经 `gatewayZoneOf` 归一为三种 `Zone`。

---

## 2. 目标与边界

**目标**

- 一个纯函数 `rankModelRoutes(request, profile, live)`，输出排好序的候选路线。
- 网关故障切换与子智能体自动选择都建立在这一个函数上。
- zone 是 profile 的键：每个 zone 一份授权 + 能力声明 + 可选排序权重。
- 默认行为与现状等价（不回归），新变量按配置启用。

**非目标（本轮不做）**

- 不做“实测智慧/实测速度”的在线探测；智慧/速度是声明 tier，不是测量值。
- 不改预设（preset）与工具可见性边界。
- 不动 secure zone 的数据边界（本地模型 + 工具白名单）语义，只让它复用同一路由核心。
- 不把路由函数做成 Cordis 服务；它是纯规则，服务只负责组装 profile 与取实时事实。

---

## 3. 核心设计

### 3.1 分层：声明能力 vs 实时能力

```ts
/** 部署/用户声明的路线能力（配置边界校验）。 */
interface ModelRouteCapability {
  readonly provider: string
  readonly model: string
  /** 擅长方向；除 sensitive 外作为同智慧阶内的排序键。 */
  readonly natures: readonly ModelWorkNature[]
  /** 是否允许自动路由使用；手动选择不受影响。 */
  readonly autoSelectable: boolean
  /** 智慧程度 = 模型评分（数值，越高越强）；未声明排最后。排序第一键。 */
  readonly intelligence?: number
  /** 价格 tier；未声明排最后。 */
  readonly cost?: ModelCostTier
  /** 速度 tier；未声明排最后。 */
  readonly speed?: ModelSpeedTier
  /** 同偏好下的显式优先值，高者胜；默认 0。 */
  readonly priority?: number
  /** 网关故障切换层级；未声明排最后。 */
  readonly tier?: ModelTier
  /** 并发池；扇出时摊开用。 */
  readonly pool?: string
}

/** 实时能力事实（来自 ctx.llm，只读快照）。 */
interface LiveModelFacts {
  readonly online: boolean
  readonly contextWindow?: number
  readonly inputModalities?: readonly ModelModality[]
}
```

理由：把“事实”与“偏好”分开，排序函数才能独立测试（传入构造的 live 快照），也避免把 `ctx.llm` 拉进纯函数。

### 3.2 请求

```ts
interface ModelRoutingRequest {
  /** 数据边界；决定用哪份 zone profile。 */
  readonly zone: Zone
  /** 擅长方向；来自 classifyTask 或调用方显式指定。 */
  readonly nature?: ModelWorkNature
  /** 本次请求必须支持的输入模态；缺失即不设门槛。 */
  readonly requiredModalities?: readonly ModelModality[]
  /** 本次请求所需的最小上下文窗口；缺失即不设门槛。 */
  readonly minContextWindow?: number
}
```

### 3.3 zone profile

```ts
interface ZoneRouteProfile {
  readonly zone: Zone
  /** 该 zone 授权的精确路线（provider/model）。 */
  readonly routes: readonly AllowedModelRoute[]
  /** 该 zone 的声明能力条目。 */
  readonly capabilities: readonly ModelRouteCapability[]
  /** 可选排序权重；缺省用核心默认顺序。 */
  readonly ranking?: RouteRanking
}
```

`RouteRanking` 是有序准则列表，缺省 `[intelligence, nature, speed, cost, priority, tier]`（见 3.5）。每个 zone 可覆盖，满足不同边界偏好（例如 secure 只放本地模型，quick-qa 偏快偏便宜）。

### 3.4 资格过滤（硬门槛）

按顺序过滤，任一不满足即淘汰：

1. **zone 授权**：路线 ∈ `profile.routes`。
2. **可自动选择**：`capability.autoSelectable !== false`（手动选择路径不走此门槛）。
3. **provider 在线**：`live.online`。
4. **多模态**：`requiredModalities ⊆ live.inputModalities`。
5. **上下文**：`live.contextWindow >= minContextWindow`。
6. **sensitive 专属**：`nature === 'sensitive'` 时只接受 `LKL-GLM-5.2-FP8`（安全边界，不参与排序）。

未知值的策略单独定义，避免“未知”被当成“满足”：

- `live.inputModalities === undefined` 且请求要求 image：**淘汰并发响**（请求带图却发给未声明视觉的模型，只会在 provider 处失败）。
- `live.contextWindow === undefined`：`LlmModelContext.contextWindow` 本就是必填，正常不会出现；若出现按淘汰处理并在日志中标注。

### 3.5 排序（软偏好）

字典序，逐项比较，全部相等时用 `provider/model` id 稳定兜底：

| 序 | 准则 | 方向 | 未声明 |
|---|---|---|---|
| 1 | 智慧评分 | 高 → 低（**第一键**：高阶模型全方位优于低阶） | 排最后 |
| 2 | 擅长匹配 | 同智慧阶内：匹配 `nature` 优先（sensitive 已在门槛处理） | 视为匹配 |
| 3 | 速度 | 快 → 慢 | 排最后 |
| 4 | 价格 | 便宜 → 贵 | 排最后 |
| 5 | priority | 高 → 低 | 视为 0 |
| 6 | tier | expert → pool → local | 排最后 |

- **智慧第一**：用户明确要求——问题进来先看智慧程度，因为高阶模型在全方位优于低阶；只有在**同一智慧阶**内才关注擅长方向。
- 因此 `intelligence` 必须是**数值评分**（不是枚举），才能表达“同阶/不同阶”。
- 擅长方向从“硬门槛”降级为**同阶内的排序键**：不再因为 nature 不匹配而淘汰（`sensitive` 除外，它仍走门槛）。
- 智慧/速度/价格/tier 的**顺序可在 `RouteRanking` 中配置**；未配置用上面这一组。
- 该顺序与现状 `compareModelCapabilities`（priority → cost → speed）不同；接入时以“显式 `RouteRanking` 复现旧顺序”作为默认，保证不回归，再另行调整默认。

### 3.6 函数签名

```ts
export interface ScoredRoute {
  readonly provider: string
  readonly model: string
  /** 命中/未命中的排序依据，用于日志与诊断。 */
  readonly matched: Readonly<Record<string, string | number | boolean>>
}

/**
 * 对一条 zone 路线集合做资格过滤与排序。
 * @param request - 本次请求的 zone、擅长方向与硬门槛。
 * @param profile - 该 zone 的授权与声明能力。
 * @param live - provider/model → 实时事实。
 * @returns 排好序的候选，空数组表示无合格路线。
 */
export function rankModelRoutes(
  request: ModelRoutingRequest,
  profile: ZoneRouteProfile,
  live: ReadonlyMap<string, LiveModelFacts>,
): readonly ScoredRoute[]
```

纯函数、无 I/O、无模块级状态；相同输入必得相同输出（确定性测试）。

---

## 4. 两个消费面如何接入

### 4.1 网关故障切换

- `failoverChain(routing, zone)` 改为：把 `routing` 中该 zone 的条目映射成 `ZoneRouteProfile`（`tier` 进入声明能力），调用 `rankModelRoutes`，取排序结果。
- 这样 tier 从“唯一排序依据”变为“排序准则之一”，可叠加价格/速度/智慧/擅长。
- `nextRoute` 语义不变（不回头），但“下一条”现在是排序后的下一条。
- 失败请求的 `requiredModalities` / `minContextWindow` 从失败上下文取得，保证切换后仍能满足原请求（避免切到文本模型导致后续必失败）。

### 4.2 子智能体自动选择

- `selectModelForTask` / `selectModelsForFanout` / `selectModelsForNature` 改为薄封装：先由 Session 的 zone 解析出 `ZoneRouteProfile`，再调用核心。
- `classifyTask` 的输出映射为 `nature`（沿用 `taskCategoryToNature`）。
- 扇出的并发池逻辑（`assignOne`）保留：核心给出候选顺序，池 headroom 仍由 `ModelPoolTracker` 负责。
- **zone 来源**：`parent.session` 的 `zone` 投影。当前策略是 Session 级、未读 zone，需要补这一步。
- 记录事件 `subagent/model-auto-selection` 可扩展为带上排序依据（模型可见 ⟺ 已记录），便于诊断“为什么选了它”。

### 4.3 共享与不复用的部分

- **并发池**（`ModelPoolTracker`）是子智能体扇出特有的运行时状态，不进核心；核心只声明 `pool` 字段。
- **故障切换不回头**是网关特有语义，不进核心；核心只负责排序。
- **任务分类**（`classifyTask`）是子智能体特有，不进核心；核心只接收 `nature`。

---

## 5. 包归属与迁移路径

### 5.1 选项

| 选项 | 说明 | 代价 |
|---|---|---|
| **A. 新纯包 `packages/llm/model-routing`（建议）** | 拥有 zone 词汇、能力 schema、排序核心；`model-gateway` 与 `tool-subagent` 依赖它 | 新包骨架 + 迁移 `Zone`；一次性成本 |
| B. 扩展 `model-gateway` | 路由核心放进现有 `dsh-model-gateway` | 不改包结构，但“网关设置”包承担了通用路由规则，职责混杂 |
| C. 扩展 `tool-subagent` | 放进子智能体包 | 网关要反向依赖子智能体包，方向错误 |

建议 A：两个消费面共用一条规则，规则应有独立 owner（仓库约定“业务规则放在自己的包”）。`model-gateway` 退化为“设置 + 故障切换接线”，`tool-subagent` 退化为“调用方”。

### 5.2 迁移步骤（A）

1. 建 `packages/llm/model-routing`：`types.ts`（含 schemastery schema）、`rank.ts`（纯函数）、`index.ts`、`tests/`、`README.md`。
2. `Zone` / `ModelTier` / `AllowedModelRoute` 迁入本包；`model-gateway` 重新导出以保持既有导入不破，标注废弃并逐个改消费者。
3. `model-gateway-runtime` 的 `failoverChain` 改用核心（显式 `RouteRanking` 复现旧 tier 顺序）。
4. `tool-subagent` 的 `compareModelCapabilities` / `eligibleCandidates` / `candidatesForCategory` 改用核心；`ModelCapabilityTag` 字段迁入/对齐。
5. 设置 UI 增加“智慧”字段（`ui-settings-subagent`）与（可选）上下文/多模态展示；locale 走 typed dictionary。
6. 会话事件与投影 schema 升级，读侧兼容旧记录（缺字段 = 未声明）。

### 5.3 配置边界

- 排序准则与权重是**部署相关选择**，必须是 cordis.yml 可改的校验 `Config` 字段，不得写成 `DEFAULT_*` 常量（仓库约定“插件里不写死可调值”）。
- 未声明的能力字段保持“未声明”，不得用默认值物化一个部署没说过的偏好（沿用 `model-selection.ts:79-81` 的注释语义）。

---

## 6. 配置与 UI 影响

- `ui-settings-subagent`：能力标签表单增加 `intelligence` **数值输入**（模型评分，越高越强），并展示实时 `contextWindow`、`inputModalities`（只读，来自目录）。
- `ui-settings-model-gateway`：路由表除 zone/provider/model/tier 外，可显示该路线的声明能力与实时能力，便于解释故障切换顺序。
- 所有新增产品文案走 `en.json` / `zh.json` typed dictionary，英文 sentence case。
- 设置变更的读取侧要兼容旧文档：新字段缺省 = 未声明。

---

## 7. 会话日志与可观测

- 路由决策是 log-only（延续 `subagent/model-auto-selection`：无 `surfaceOp`，不进模型历史）。
- 若把排序依据写入事件，需同步升级 `model-selection-state.ts` 的 zod schema（`stateVersion` +1）与投影读取。
- 网关故障切换目前只写 warning 日志；建议切换时记录“从哪条到哪条、命中了哪些准则”，便于排查。

---

## 8. 测试策略

- **纯函数单测**（核心）：资格过滤的每条门槛、未知模态/未知上下文、排序每一项与未声明兜底、同分稳定性、空结果。
- **消费面行为测试**：网关用核心后仍按 tier 顺序（回归保护）；子智能体分类→nature→路线的行为不变。
- **配置边界测试**：新 schema 拒绝非法 tier/枚举，未声明不物化默认值。
- **真实组合测试**：按仓库测试约定，产品可见插件需 REAL-composition 测试，不能用手工 `ctx.plugin(...)` 代替。
- 测试另起服务/端口，不碰 `127.0.0.1:3080`。

---

## 9. 开放问题（需你决定）

1. **智慧评分的量纲**：任意非负实数（未声明排最后），还是固定 0–100？是否需要跨 provider 归一（不同厂商评分不可比）？
2. **排序默认顺序**：建议 `擅长(门槛) → 智慧 → 速度 → 价格 → priority → tier`；接入初期用显式 `RouteRanking` 复现旧顺序以免回归，是否同意？
3. **子智能体的 per-zone 策略来源**：是给子智能体选择设置加 zone 维度，还是让它复用网关路由表做授权、只保留全局能力标签？
4. **未知多模态**：请求带图但目录未声明模态时，淘汰并发响（建议），还是放行到 provider 再失败？
5. **上下文门槛取数**：用 `token-meter` 的投影 tokens，还是由调用方显式传入？子智能体选择发生在子任务创建时，父会话投影可能尚未包含子任务全文。
6. **包归属**：确认走选项 A（新包）还是 B（扩展 model-gateway）？

---

## 10. 决策摘要

- 一个纯函数：`rankModelRoutes(request, profile, live)`，两阶段（硬门槛 → 排序）。
- 六变量落位：多模态/上下文 = 硬门槛；**智慧评分 = 排序第一键**；擅长方向 = 同智慧阶内的排序键（`sensitive` 仍硬门槛）；速度/价格 = 后续排序；zone = profile 键。
- 智慧程度是**数值评分**（不是枚举），才能表达「同阶 / 不同阶」。
- 两个消费面共用：网关故障切换、子智能体自动选择；并发池/分类/不回头语义留在各自包内。
- 建议新包 `packages/llm/model-routing` 拥有规则与 zone 词汇。
- 默认不回归：接入初期用显式排序复现旧行为，再逐步启用新准则。

---

## 11. 部署与接入（已实施）

### 11.1 本地 router 模型

- 模型：`Knowledgator/gliclass-router-0.6B-v1.0`（魔搭，与 HF `scx-admin/scx-router-v0.1` 同构，Apache-2.0），GLiClass decoder-KV，Qwen3-0.6B backbone，约 0.6B，safetensors 2.52GB（float32）。
- 运行环境：conda `pytorch`（Python 3.12、torch 2.11+cu128），新增 `gliclass 0.1.22` / `transformers 5.24.1` / `modelscope 1.40.3`。
- 服务：已内化为包内脚本 `python/gliclass_router_server.py`（FastAPI + uvicorn，`POST /v1/classify`，模型常驻，单次约 60ms）；早期外部 `C:\Users\gly\router-eval\serve_router.py` 仅用于离线评估，不再需要。
- 关键结论：**标签必须带描述**。同一 checkpoint、同一样本集：
  - 裸标签（`code/test/...`）：58.3%；
  - 描述标签（`code: writing, modifying, fixing...`）：**86.1%**；
  - 描述标签 + prompt：77.8%；few-shot：更差（16–22%）。
  - 剩余错例集中在 `sensitive`（会被“代码/PR”带偏）与 `research`/`discussion` 边界；正则关键词对 `sensitive` 仍更准。

### 11.2 harness 接入

- 新插件入口 `@deepseek-ai/dsh-tool-subagent/model-router-service`：`Config{ enabled(默认 false), warmup(默认 true), conda(默认 `conda`), condaEnv(默认 `pytorch`), modelDir(默认包内 `models/gliclass-router-0.6B-v1.0`), port(0=系统分配), labels, timeoutMs, prepareTimeoutMs, graceMs, maxLogBytes }`，服务名 `subagentModelRouter`。
- **进程由 dsh 自己拉起并监管**（不再外部手动跑）：`conda run --no-capture-output -n <condaEnv> python <包内脚本> --model-dir <dir> --port <port>`，读 stdout 的 ready 帧 `{"url": "http://127.0.0.1:<port>"}` 拿到实际端口；单次启动、失败记日志并回退关键词；服务 fiber 卸载时 `terminate()` + `waitForExit()` 回收。
- **启动即预热**：`warmup` 默认 true，composition 启动时后台拉起（不阻塞启动）。因为 `subprocess` 服务晚于本服务激活，预热用 `ctx.inject(['subprocess'], …)` 等它就绪，否则会拿到空的服务栈。
- **挂在 Host 层**（`web-app/cordis.patch.yml`），全局共享一个 router 进程；不要挂进 preset 的 agent scope，否则每会话一个 2.4GB 进程。
- 模型权重放在包内 `packages/subagent/tool-subagent/models/`，**走 Git LFS**（`.gitattributes`：`.../models/** filter=lfs diff=lfs merge=lfs -text`），clone 时自动拉取；权重不进 npm 发布包。
- 服务脚本 `packages/subagent/tool-subagent/python/gliclass_router_server.py` 随包发布：自绑 loopback socket（端口 0 也能报出真实端口），FastAPI 提供 `/health` 与 `/v1/classify`。
- 新纯模块 `src/model-router.ts`：`classifyWithModelRouter`，任何传输/超时/畸形响应都返回 undefined，由调用方回退。
- `model-selection.ts`：新增 `selectModelForNature`（按 nature 选路线，sensitive 仍只接受 `LKL-GLM-5.2-FP8`）与 `classifyDelegationTask`（router 优先、关键词兜底，返回 `{ nature, category, source }`）。
- `index.ts`：委派时按 nature 选模型；`orchestration.plan` / `planFanout` 改为接收已分类的 nature。
- 会话事件 `subagent/model-auto-selection` **追加** `nature` 与 `classifier`，保留 `taskCategory`（由 nature 映射，兼容旧记录）。
- 测试：`model-router.spec.ts`（客户端）、`model-router-service.spec.ts`（脚本化 subprocess：启动参数、ready 帧、预热、回收）、`model-selection.spec.ts`、`orchestration.spec.ts`；包内 **66/66 通过**，`tsc -b` 干净。
- **真实启动验证**：临时在 `web-app/cordis.patch.yml` 打开 `enabled: true`，实例启动后日志出现 `ROUTER_START subprocess=true` → `ROUTER_READY http://127.0.0.1:56670`，端点返回 `top=test`，显存升到约 4.4GB。
- **两个“改了不生效”的坑**：① `dsh web` 从包内 `lib/` 加载插件，改 `src` 后必须 `tsc -b` + `tsdown` 重建；② profile 目录（`$DSH_HOME/profiles/web`）是 bundle 的快照，改仓库 bundle 后需重建 profile（`dsh rescue --from-default-profile web` 或删掉该 profile 目录）才生效。

### 11.3 开启方式

服务进程不需要手动起，也不需要外部注册：dsh 自己用 conda 拉起并回收。打开只需一行：

```yaml
- id: subagent-model-router
  name: '@deepseek-ai/dsh-tool-subagent/model-router-service'
  config:
    enabled: true
```

默认 `condaEnv: pytorch`（装 `gliclass`/`transformers`/`torch` 的那个环境）；换环境改这一项即可。模型默认读包内 `models/gliclass-router-0.6B-v1.0`。

### 11.4 未做

- 网关故障切换未接入 router 分类（只按六维画像排序）。
- 模型未量化（float32，约 2.4GB 显存）；后续可换 FP8/INT4 权重进一步降占用。
- 模型不随 npm 包发布（`files` 不含 `models/`）：部署到新机器走 LFS 拉取，或在没有 LFS 的环境自行准备 checkpoint。
- 需要 LFS 存储配额：当前 checkpoint 2.36GB，GitHub LFS 免费额度为 1GB 存储 + 1GB 下载/月。
- 子智能体侧已改用共享 `ModelProfile`（见 §12.5）。

---

## 12. 六维画像与路由图谱（已实施）

用户要求：智慧程度**按 level 分档**（不是连续评分），用户在页面里**自己填六维**，系统按规则排序，**输出路由图谱**。

### 12.1 决策

- 页面：**扩展现有「模型网关」设置页**（`ui-settings-model-gateway`）。
- 粒度：**每个模型一份六维画像**（`provider/model` 唯一），路由表只列 `zone/provider/model`。
- 排序：**填 level，系统按规则排**（用户明确“问题进来先看智慧程度；同阶才看擅长”）。
- level：**1–5 整数档**；`tier`（expert/pool/local）**被 level 取代**。
- 画像**共享一份**：网关页与子智能体选择读同一份（子智能体接入见 12.5）。

### 12.2 共享包 `packages/llm/model-routing`（新）

- `src/types.ts`：`ModelWorkNature` / `ModelCostTier` / `ModelSpeedTier` / `ModelIntelligenceLevel`（1–5）/ `ModelProfile`（六维）+ schemastery schema。
- `src/rank.ts`：`compareModelProfiles(left, right, nature?)` 与 `rankModelProfiles`。顺序：**level 高→低 → 同 level 内 nature 匹配 → speed 快→慢 → cost 便宜→贵 → provider/model id**；未声明排最后。
- 测试：`tests/rank.spec.ts`（5/5 通过）。

### 12.3 网关设置与运行时

- `model-gateway`：`ModelGatewaySettings` 增加 `profiles`；`ModelGatewayRouteEntry` 去掉 `tier`；`ModelGatewayConfigShape` 增加 `profiles` / `defaultProfiles`（volatile）。fallback 形状改为「历史路线 + 各模型 level」。
- `model-gateway-runtime`：`failoverChain(routing, profiles, zone, localModels)` 改用 `compareModelProfiles`；未声明画像的路线沉底（level 0）。
- **secure 边界（方案 2）**：`ModelGatewaySettings.localModels` 是部署声明的本地模型 id（`model-gateway-settings` 的 hidden volatile，web-app 默认列 `LKL-GLM-5.2-FP8`）；`failoverChain` 对 `zone === 'secure'` 只保留 `localModels` 里的模型，误列的远端路线会被丢弃，无法越过本地边界。
- `session-controller/secure-zone.ts`：secure 本地路线改为「该 zone 的网关路线」（原来按 `tier==='local'`）。

### 12.4 页面（路由图谱）

- 拓扑每条 zone 链按 level 排序，节点显示 **level 徽章**（1–5）+ provider/model。
- 节点点开 = 编辑该路线的六维：**level / 价格档 / 速度档 / 上下文窗口 / 多模态 / 擅长方向**（复选）。
- 新增路线：选 provider/model，自动建立默认画像（level 3）。
- 文案：`locale/en.json`、`locale/zh.json` 全套新键。

### 12.5 子智能体接入共享画像（已实施）

- `tool-subagent` 的 `ModelCapabilityTag` 现在 **`extends ModelProfile`**（六维来自 `@deepseek-ai/dsh-model-routing`），只保留子智能体特有的 `autoSelectable / priority / pool`；`MODEL_WORK_NATURES` / `ModelWorkNature` / `isModelWorkNature` / `ModelCostTier` / `ModelSpeedTier` 均从共享包 re-export，既有导入不破。
- 排序改为 **priority（人工）优先，然后共享规则**（level → nature → speed → cost → id）：`compareModelCapabilities = priority ?? compareModelProfiles`。
- `subagent/model-selection-policy` 投影 `stateVersion` 2 → 3；schema 给旧记录补 `level: 3` / `inputModalities: ['text']`，旧事件仍可读。
- 子智能体设置页六维齐全：**档位 / 价格档 / 速度档 / 上下文窗口 / 多模态 / 擅长方向**。
- 结果：**六维只在共享包定义一份**，网关页与子智能体页读同一份（模型画像 + 排序规则）。

### 12.7 数据集与评估

- `packages/llm/model-routing/tests/gateway-dataset.ts`：6 个真实感模型的六维 + 3 个 zone 路由表（含一条**误列进 secure 的远端路线**）。
- `tests/gateway-eval.ts`：可运行评估（`node --import tsx/esm .../gateway-eval.ts`），打印各 zone 链、secure 过滤、nature 感知顺序。
- `tests/gateway.spec.ts`：5 条回归断言（level 优先、同 level 内 nature、secure 只留本地、不回头）。

### 12.6 仍未做

- 网关故障切换接入 router 的 nature（失败切换时拿不到任务文本，需在请求开始选型时介入，属另一功能）。
