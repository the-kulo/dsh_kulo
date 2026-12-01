---
description: "kulo 的 DeepSeek Harness 个人定制版：上游基线、精简后的仓库、构建与运行命令，以及定制工作流模块。"
---

# 个人定制 DeepSeek Harness（kulo）

[English](README.md)

## 摘要

本仓库是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）的个人定制 fork。dsh 是由 DeepSeek AI 开发的开源 agent harness，采用「一切皆插件」的架构。本 fork 在上游 `v0.2.1-rc.3` 基线之上新增一组面向个人工作流的模块，并把仓库精简为源码、配置与 agent 约束。你可以用 `pnpm` 从本仓库直接构建并运行它。上游的测试套件、文档网站与门禁脚本在此仓库中不存在，因此本页只陈述实际存在的内容。逐模块的维护记录见 [PERSONAL_MODULES.md](PERSONAL_MODULES.md)。

## 目录

- [这个 fork 是什么](#这个-fork-是什么)
- [仓库结构](#仓库结构)
- [安装与构建](#安装与构建)
- [运行](#运行)
- [定制模块](#定制模块)
- [测试与验证](#测试与验证)
- [维护与安全](#维护与安全)
- [上游资源](#上游资源)
- [许可证](#许可证)

-----

## 这个 fork 是什么

上游项目是 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)，版本 `0.2.1-rc.3`。本 fork 的起点是提交 `22ddee3792`（2026-10-23），位于 `dsh-v0.2.1-rc.3` 标签之后第 1533 个提交，发布到 [the-kulo/dsh_kulo](https://github.com/the-kulo/dsh_kulo)。

相对上游，本仓库有两类改动：

- **新增个人工作流模块。** 轻问答、会话删除、工作方式历史页签、子智能体模型池、Token 用量统计、多模型讨论室与智能体团队，见[定制模块](#定制模块)。
- **精简仓库。** 测试、`test-support`、`docs/` 目录、文档网站、benchmarks、CI 工作流、Agent Notes、包级 README 以及非构建脚本均已删除。精简线和完整版线分别保留为存档标签 `archive/kulo-slim` 与 `archive/personal-cordis-workspace`。

本地分支：`master` 跟踪处于基线提交的 `origin/master`，`feature` 跟踪 `kulo/feature`，`stable` 与 `verify` 分别跟踪它们在 `kulo` 上的对应分支。本分支的历史与 `origin/master` 无关；在未重新建立基线之前，不要对它执行 diff、merge 或 rebase。

-----

## 仓库结构

工作区根在 [`pnpm-workspace.yaml`](pnpm-workspace.yaml) 中声明。

| 路径 | 内容 |
|---|---|
| `vendor/` | Vendored Cordis 与基础包，私有且已重新作用域 |
| `packages/` | 位于 `packages/<group>/<pkg>/` 的 `@deepseek-ai/dsh-<name>` 工作区 |
| `apps/` | `cli`、`desktop`、`desktop-host`、`plugin-market-generator`、`web` |
| `python/` | Python SDK 与运行时 |
| `native/` | `node-addon-system` 原生源码 |
| `patches/` | `pnpm` 的 `patchedDependencies` 补丁 |
| `scripts/` | 用 `tsx` 运行的构建、门禁与生成脚本 |
| `.agents/` | Agent 技能与 worktree |

`AGENTS.md` 是仓库的常驻指令文件，`.agents/skills/` 下的技能保存详细工作流。

-----

## 安装与构建

需要 Node.js `>=24.9.0` 与 pnpm `11.28.5`，均在 [`package.json`](package.json) 中声明。

```sh
pnpm install
pnpm run build
```

`pnpm run build` 运行 artifacts 范围：原生 addon、Typert 生成、Host 编译与打包、Desktop 打包、Client 编译与打包，以及 Web 构建。`pnpm run clean` 删除构建产物。`pnpm run build:lib:host` 与 `pnpm run build:lib:client` 只构建单个编译面，`pnpm run build:web` 只构建前端。

上游的 `test`、`typecheck`、`lint`、`duplication`、`hygiene`、`doc-sync` 与 `verify-*` 脚本在本仓库中未定义。

-----

## 运行

先构建产物，因为 `dsh web` 提供的是已构建的前端。

```sh
pnpm dsh web
```

该命令默认在 `http://127.0.0.1:3080` 启动 Web UI，并用默认浏览器打开。传入 `--no-open` 可不打开浏览器，传入 `--port 0` 让操作系统选择空闲端口，或传入 `--port 8080` 使用指定端口。`pnpm run start:web` 执行相同命令但不重新构建。

其它入口：

```sh
pnpm dsh --profile headless "task"   # answer one task, print the result, and exit
pnpm run start:desktop               # launch the built Desktop artifacts
pnpm run dev:desktop                 # build, then launch Desktop
```

真实 API 运行会读取 `DEEPSEEK_API_KEY`、可选的 `DEEPSEEK_BASE_URL` 以及根目录 `.env`。只有 `dsh` profile 才能启动受支持的 Node 应用；包 bin、demo 与公共 SDK 的参数转义都不是启动路径。

-----

## 定制模块

这些模块是本 fork 存在的理由。每个模块有一个专属维护 agent，共享底座包对模块维护者只读。

| 模块 | 作用 |
|---|---|
| 轻问答 | 无工具、无项目上下文的问答预设，带只读历史区 |
| 会话管理 | UI 与 Host 侧的会话删除，以及侧栏工作区浏览区 |
| 工作方式页签 | 智能体团队、子智能体、讨论室历史成为与对话同级的历史页签 |
| 子智能体模型池 | 按用途给模型分池，并为每个子智能体任务选一个模型 |
| Token 用量 | 设置内的用量仪表板，按日与按提供商聚合，配提交式热力图 |
| 多模型讨论室 | 多个模型就同一问题互相辩论并汇总结论 |
| 智能体团队 | 团队面板，含共享任务与独立历史页签 |
| 模型接入与命令 | 面向额外提供商的模型网关路由，以及改造后的 `+` 菜单 |

文件级的模块地图与维护约定由 [PERSONAL_MODULES.md](PERSONAL_MODULES.md) 负责。

-----

## 测试与验证

上游测试套件与 `packages/test-support` 已删除，`pnpm run test` 未定义。当前仍保留 38 个 spec 文件，`vitest` 由 `apps/web` 声明。要在容器镜像里驱动真实 Web 界面而不是在宿主机上跑，见 [UI QA container README](packages/experimental/ui-qa/container/README.md)。

运行覆盖改动的最小检查：

```sh
node node_modules/typescript/bin/tsc -b packages/<group>/<pkg> --pretty false
node apps/web/node_modules/vitest/vitest.mjs run packages/<group>/<pkg>/tests --reporter=dot
pnpm --filter @deepseek-ai/dsh-<pkg> run bundle
```

`127.0.0.1:3080` 是一个正在运行的服务，必须保持原样：不要重启它，不要改动它的 profile 或 `DSH_HOME`，也不要向它写入测试数据。需要 `dsh` 服务的测试应另起实例并使用其它端口，例如 `pnpm dsh web --port 0 --no-open`，读取打印出的 URL，并在 teardown 中停止进程。测试断言外部世界，而不是被测进程自己报告的成功。

标签 `archive/personal-cordis-workspace` 保存带测试与文档的完整版历史，是回取某个模块测试的来源。

-----

## 维护与安全

每个定制模块由一个 agent 维护。共享底座包 —— `packages/client/ui-conversation/`、`packages/client/ui-zone-shell/`、`packages/subagent/tool-subagent/`、`packages/api/remotes/`、`packages/client/ui-commands/` 与 `packages/preset/` —— 归底座 agent 所有，模块维护者只能通过底座 agent 修改它们。

- 绝不提交凭据。`.env` 与 `.npmrc` 不纳入版本控制，模型 key 放在机器上的 `~/.dsh/profiles/web/cordis.patch.yml`，不放进仓库。
- `cordis.yml` 在插件 `config` 与条目 `disabled` 下允许 `!!js`（绝不允许 `!js`）；其它元数据保持字面量。
- 绝不移动、覆盖或删除已提交的 Session 格式代次。SQLite schema 使用单调递增的 `SCHEMA_VERSION`。
- 出现外部可感知的破坏性变更时，用 `dsh-create-upgrade-guide` 技能记录。

公共 API 处于 pre-stable 阶段；变更时更新全部消费方。

-----

## 上游资源

- [DeepSeek Harness 仓库](https://github.com/deepseek-ai/deepseek-harness)
- [文档网站](https://deepseek-harness.github.io/deepseek-harness/)
- [Cordis](https://github.com/cordiverse/cordis) 及其论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

-----

## 许可证

[MIT](LICENSE)。

## 开发记录

<details>
<summary>进行中的上下文</summary>

上游 `README.md` 在精简提交 `9b60399a0a` 中被删除；这一对页面为本 fork 重新提供落地页。[PERSONAL_MODULES.md](PERSONAL_MODULES.md) 仍使用 `kulo-slim` 与 `feat/personal-cordis-workspace` 这两个分支名，而它们现在只以存档标签形式存在；它还把轻问答 UI 放在 `packages/client/ui-quick-qa/`，该包并不在当前源码树中。

</details>
