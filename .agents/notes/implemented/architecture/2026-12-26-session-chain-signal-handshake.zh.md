# Agent Note: Session Chain 信号握手

Status: implemented

[English](2026-12-26-session-chain-signal-handshake.md) | 中文

## Problem

主线会话驱动一串相似任务时，希望每个任务占用独立任务会话：全新的子会话让上下文保持有界，失败的任务可以重试而不污染主线。例如同一个目标从进阶 8 打到 9、10，单个子会话可能运行数分钟，主线必须知道每个子会话何时结束。

轮询是最直接的实现，也是最直接的代价。短超时的 `wait_agent`、反复 `list_agents` 或定时提醒，每一次都会对主线全部历史发起一次完整模型请求，而且每条“仍在运行”的工具结果都会永久留在历史里。长链的大部分 token 会花在检查上。

推送信号消除了轮询，但它必须持久、幂等、有序且可恢复；它也不能变成模型必须参与的协议——占用模型步的 SYN/ACK 往返会比轮询更贵。

## Decision

链是主线会话持有的持久任务图。`packages/subagent/session-chain` 把 `chain/*` 事件追加到主线日志，并折叠成 `sessionChain` 投影。主线会话是链状态的唯一写者；每个子会话只写自己的日志。

握手属于传输层，不属于对话：

1. **SIG** — 运行时以 `delivery: 'caller'` 启动子会话，等待 `SubagentActivation.result`，再追加 `chain/task/settled`。子会话不花模型步宣告完成。
2. **ACK** — 主线运行时在行动前记录已接受的结算。投影按 `(taskId, attempt)` 去重，重放的结算不会重复生效。
3. **DONE** — `subagent/end` 与子会话终态 `turn/end` 确立静止。前一个任务的结算持久化之后，依赖任务才启动。

`advance: 'auto'` 的成功任务立即启动依赖任务，不唤醒任何人。耗尽重试的任务追加 `chain/blocked`，并向主线收件箱投递一条有界 `chain-signal` 通知；除链完成外，这是链里唯一的唤醒。`chain_next` 应用主线的 `advance`、`retry`、`skip` 或 `stop` 决定。

`packages/subagent/tool-session-chain` 暴露模型面：`chain_create`、`chain_next`、`chain_status`、`chain_abort`。模型看到的是链视图，不是包。

恢复在 `agent/created` 时读取投影。运行中的任务在子会话可读时从其终态 `turn/end` 结算；不可读的子会话按中断处理，并走同样的重试或阻塞策略。处于 `retrying` 与下一次启动之间的任务会被重启。

## Alternatives considered

**用 `wait_agent` 或 `list_agents` 轮询。** 每次检查都是对主线历史的一次完整模型请求，历史还会随检查增长。链已经知道子会话何时结算，轮询只增加成本。

**让握手对模型可见。** 对话中的 SYN/ACK 往返会在双方各花模型步，还会诱导模型复述或重复状态。传输事实是持久的，不需要模型参与。

**像 `ralph` 一样在主线的一个 turn 内等待每个子会话。** 这是最省的形式，对单次短运行仍然有效。但它让整个链期间主线 turn 保持打开，用户无法在任务之间插话，重启会丢失等待。链保留同样廉价的传输，但允许主线在任务之间结束 turn。

**复用 Team 任务板并补一个完成唤醒。** 任务板已有持久日志、revision 和 `blocked_by`，但完成不会唤醒 owner，仍需要桥接；它的语义是多 owner，而链是一个主线的有序任务。链保留自己的账本，复用同样的 revision/CAS 形状。

**把整条链跑成 `workflow` 脚本。** 脚本在一个 turn 内扇出并返回一个结果，不能给每个任务一个可单独恢复的持久会话，也无法在任务之间跨 Host 重启。

## Consequences

主线为阻塞或完成的链支付一次模型请求，而不是每次轮询。每次结算都持久且幂等，重启不会丢失任务或重复推进。失败子会话按配置次数重试后阻塞链，线性链不会静默跳过工作。

链新增了投影键、一组会话事件，以及必须随主线释放的运行时。恢复是尽力而为：无法读取的子会话即使已在崩溃窗口完成，也会被重试。一个主线会话只持有一条活动链，活动链不能追加任务；两者都是首版实现的边界。

## Testing

`packages/subagent/session-chain/tests/state.spec.ts` 覆盖纯折叠：生成 id、图校验、就绪、重试、阻塞与恢复。`tests/chain.spec.ts` 用真实 Agent loop、subagent 运行时、JSONL 持久化和脚本化 provider，驱动自动推进、重试耗尽、主线重试、并行汇合与 `ask` 推进。
