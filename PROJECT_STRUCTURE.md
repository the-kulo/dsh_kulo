# 项目结构

- 生成时间：2026-12-02（扫描自工作区根）。
- 省略：`node_modules/`、`lib/`、`dist/`、`.git/`、`*.tsbuildinfo`、构建缓存。
- 规模：`packages/` 51 组 / 375 包；`apps/` 5；`vendor/` 9。

## 顶层

```text
deepseek-harness/
├── .agents/            agent 技能（.agents/skills/）与 worktrees
├── .dsh-build/         构建缓存
├── apps/               应用：cli / desktop / desktop-host / plugin-market-generator / web
├── benchmarks/         性能夹具
├── native/             node-addon-system 源码（system）
├── packages/           @deepseek-ai/dsh-<pkg> 工作区（51 组 / 375 包）
├── patches/            pnpm patch 占位
├── python/             Python SDK（sdk / sdk-runtime）
├── scripts/            build / gate / generator 脚本（tsx 运行）
├── snapshots/          SDK 快照夹具
├── vendor/             vendored Cordis 基础包（private, rescoped）
├── website/            VitePress 构建产物
├── AGENTS.md           仓库约定（含测试约定、locale、Git 集成）
├── PERSONAL_MODULES.md 个人定制模块归属
├── PENDING.md          未修改项跟进清单
├── package.json        构建/发布脚本 + devDependencies
├── pnpm-workspace.yaml / pnpm-lock.yaml
├── tsconfig.json / tsconfig.base.json / tsconfig.base.client.json / tsconfig.host.json / tsconfig.client.json
├── tsdown.config.ts / pytest.ini / lefthook.yml / Makefile
└── README.md / README.zh.md / LICENSE / .editorconfig / .gitignore / .gitattributes / .jscpd.json / .env
```

## packages（51 组 / 375 包）

| 组 | 包数 | 包 |
|---|---:|---|
| acp | 1 | acp |
| api | 11 | account-controller, gateway, git-controller, job-controller, remote-access, remotes, session-controller, settings-controller, terminal-controller, workspace-controller, workspace-files |
| attachment | 2 | attachment, attachment-local |
| boot | 6 | app-boot, cmdline, config-editor, hmr, plugin-manager, plugin-market |
| browser-use | 1 | browser-use |
| bundle | 6 | acp-app, base, headless, sdk-app, sdk-minimal, web-app |
| client | 76 | connection, file-upload, hmr, locale, modules, product-analytics, resources, shortcuts, store, ui-agent-preset, ui-approval, ui-attachment, ui-brand-official, ui-chat, ui-commands, ui-conversation, ui-deepseek-model-label-1017, ui-deliverables, ui-directory-picker-browse, ui-directory-picker-native, ui-dockkit, ui-entry-customization, ui-file-drag, ui-git, ui-goal, ui-input-trigger, ui-jobs, ui-layout, ui-model-selection, ui-open-in-app, ui-permission-presets, ui-plan, ui-plugin-manager, ui-plugin-market, ui-primitives, ui-reference, ui-renderer, ui-schedule, ui-secret-mask, ui-session, ui-session-list, ui-settings, ui-settings-account, ui-settings-agent-loop, ui-settings-auto-shutdown, ui-settings-general, ui-settings-model-gateway, ui-settings-models, ui-settings-plugin-inventory, ui-settings-plugins, ui-settings-session-log, ui-settings-shell, ui-settings-skills, ui-settings-subagent, ui-settings-usage, ui-settings-web-search, ui-shortcuts, ui-sidebar, ui-sidebar-browser, ui-sidebar-documentpreview, ui-sidebar-files, ui-sidebar-right, ui-sidebar-terminal, ui-skill, ui-slots, ui-subagent, ui-theme, ui-tool, ui-trajectory, ui-user-questions, ui-workflow-run, ui-zone-quick-qa, ui-zone-secure, ui-zone-shell, ui-zone-workspace, web |
| compaction | 5 | command-compact, compaction, compaction-basic, compaction-image-offload, compaction-tool-result-pruner |
| computer-use | 1 | computer-use |
| context | 7 | agent-instructions, file-reference, file-reference-local, harness-dev-context, session-reference, time-context, tmux-context |
| core | 10 | agent, agent-default-model, agent-loop, agent-tool-presentation, scope, session, system-prompt, tool-executor-native, tool-executor-ptc, tools |
| credentials | 5 | authorization, credentials, credentials-local, deepseek-account, deepseek-account-platform |
| deliverables | 3 | deliverable-file-references, tool-present, workspace-changes |
| document | 1 | office-to-pdf |
| experimental | 64 | action-cards, agent-team, agent-team-profile, api-speech-to-text, auto-review, auto-shutdown, badge-skill-bundle, browser-use-chrome-devtools-mcp, browser-use-playwright-mcp, browser-use-runtime, browser-use-stagehand-native, claude-code-mods, client-ui-action-cards, client-ui-agent-team, client-ui-claude-code-mods, client-ui-cot-translation, client-ui-creation-recommendations, client-ui-discussion-room, client-ui-plugin-recommendations, client-ui-voice-input, computer-use-cua-driver-mcp, computer-use-cua-driver-native, cot-translation-bundle, creation-recommendations, cua, cua-bundle, cua-macos, discussion-room, discussion-room-profile, hook-protocol, hooks-claude-code, hooks-codex, inspector, inspector-profile, liveshare-protocol, personalized-recommendations, plugin-market-bundle, plugin-recommendations, ptc-runtime-python, ralph-bundle, session-inspector, session-search, session-title-all-prompts-llm, session-titles-bundle, skill-badge, speech-to-text, speech-to-text-sensevoice, subagent-oar, terminal-bundle, tool-agent-team, tool-ralph, tool-session-query, tool-subagent-oar, tool-terminal, tool-worktree, translator, ui-qa, voice-input-bundle, webhook, webhook-github, webhook-wecom, webworker-packer, webworker-runtime, worktree |
| extensions | 4 | cordis-client-runner, cordis-host-runner, tool-cordis, ui-cordis |
| fs | 8 | fs, fs-local, fs-observation-policy, fs-sandbox, fs-zones, tool-fs, tool-fs-search, tool-str-replace-editor |
| git | 1 | git |
| goal | 4 | command-goal, goal, goal-round-driver, tool-goal |
| guard | 2 | repeat-tool-reminder, timeout-policy |
| host | 9 | directory-picker, directory-picker-auto, directory-picker-browse, directory-picker-native, frontend-static, open-in-app, plugin-inventory, product-telemetry-otel, webserver |
| identity | 1 | anonymous-user-id |
| interaction | 5 | commands, permission-presets, tool-ask-user, user-approval, user-questions |
| jobs | 3 | jobs, jobs-local, tool-jobs |
| llm | 11 | deepseek-llm-api-extensions, llm, llm-deepseek, llm-deepseek-account, llm-deepseek-api-key, llm-pi-ai, llm-retry, model-gateway-runtime, model-routing, plugin-package-inventory-deepseek, token-meter |
| lsp | 3 | lsp, lsp-stdio, tool-lsp |
| mcp | 2 | mcp-client, mcp-resources |
| plan | 1 | plan-mode |
| preset | 3 | agent-preset, agent-preset-registry, persona |
| ptc-runtime | 2 | ptc-runtime, ptc-runtime-node |
| sandbox | 4 | sandbox, sandbox-local, sandbox-policy, sandbox-windows-acl |
| schedule | 2 | schedule, tool-schedule |
| sdk | 3 | client, protocol, server |
| session | 22 | message-quotes, session-checkpoint-policy, session-format, session-format-catalog, session-format-v0-to-v1, session-format-v1-to-v2, session-format-v2-to-v3, session-format-v3-to-v4, session-log-deepseek, session-persistence, session-persistence-jsonl, session-projection, session-projection-cache, session-stats, session-telemetry, session-telemetry-otel, session-title, session-title-first-prompt-llm, session-title-llm, session-turn-outline, tool-working-directory, working-directory |
| session-query | 3 | session-log-export, session-query, session-query-sqlite |
| settings | 1 | settings |
| shell | 10 | bash-local, bash-sandbox, pwsh-local, pwsh-sandbox, shell, shell-env, tool-bash, tool-bash-persistent, tool-pwsh, tool-pwsh-persistent |
| skill | 6 | skill, skill-filesystem, skill-market, skill-office, tool-skill, tool-workspace-dependencies |
| spill | 3 | spill, spill-local, spill-policy |
| ssh | 5 | fs-ssh, sandbox-ssh, ssh, ssh-helper-runtime, subprocess-ssh |
| storage | 4 | storage, storage-domain, storage-json, storage-sqlite |
| subagent | 10 | model-gateway, subagent, subagent-acp, subagent-claude-code, subagent-codex, subagent-dsh-sdk, subagent-fork-in-process, subagent-spawn-in-process, tool-subagent, tool-subagent-control |
| subprocess | 3 | subprocess, subprocess-local, win32-process |
| telemetry | 1 | otel |
| terminal | 2 | terminal, terminal-bash |
| todo | 1 | tool-todo |
| typert | 4 | generator, loader, protocol, registry |
| util | 22 | atomic-write, brand, chunked-list, code-language, crypto, deque, file-drag, home-paths, http-proxy, launch-environment, lazy-require, native-command, official-bundles, output-retention, package-manifest, plugin-detail, plugin-market-index, skill-market-index, time, timeout, values, workspace-path |
| web | 7 | tool-web, web, web-deepseek-api, web-fetch-http, web-search-deepseek, web-search-exa, web-search-perplexity |
| workflow | 3 | tool-workflow, workflow, workflow-ptc |
| workspace | 1 | workspace |

## apps

| 应用 | 说明 |
|---|---|
| cli | dsh CLI 入口（`node --import tsx/esm apps/cli/src/bin.ts`） |
| desktop | Desktop 应用 |
| desktop-host | Desktop 宿主 |
| plugin-market-generator | 插件市场生成器 |
| web | Web 前端（Vite，`apps/web`） |

## scripts

```text
scripts/AGENTS.md
scripts/build.ts
scripts/build-python-release.py
scripts/bundle-input-isolation.ts
scripts/change-scope.ts
scripts/check-macos-deployment-target.py
scripts/clean.ts
scripts/client-build-environment.ts
scripts/compile-referenced-projects.ts
scripts/experimental-package-policy.ts
scripts/generate-typert.ts
scripts/libreoffice-packages.d.mts
scripts/libreoffice-packages.mjs
scripts/markdown.ts
scripts/parallelism.ts
scripts/pnpm-invocation.ts
scripts/publication-payload.ts
scripts/run-gates.ts
scripts/shipped-locales.ts
scripts/test-fixture-cleanup.ts
scripts/ts-project.ts
scripts/typert-faces.ts
scripts/web-product-bundle-isolation.ts
scripts/workspace-package-globs.ts
```

release 子目录：
```text
scripts/release/bump.ts
scripts/release/families.spec.ts
scripts/release/families.ts
scripts/release/installed-product-isolation.spec.ts
scripts/release/installed-product-isolation.ts
scripts/release/pack.spec.ts
scripts/release/pack.ts
scripts/release/process.spec.ts
scripts/release/process.ts
scripts/release/publish.spec.ts
scripts/release/publish.ts
scripts/release/tarball.ts
scripts/release/verify.ts
scripts/release/verify-packed-install.spec.ts
scripts/release/verify-packed-install.ts
```

## vendor（vendored Cordis 基础包，private / rescoped）

```text
vendor/cordis
vendor/cosmokit
vendor/group
vendor/hmr
vendor/include
vendor/loader
vendor/logger-console
vendor/schemastery
vendor/timer
```

## native/system（@deepseek-ai/node-addon-system）

```text
native/system/
├── docs/            CLI 契约等
├── packages/       entry + darwin-arm64/darwin-x64/linux-arm64/linux-x64
├── scripts/        build.ts 等
└── test/fixtures/
```

## python

```text
python/
├── sdk/            Python SDK（src/deepseek_harness、tests、examples）
└── sdk-runtime/   运行时（src/deepseek_harness_runtime、platforms.json）
```

## .agents

```text
.agents/
├── skills/         agent 技能（dsh-* 系列）
└── worktrees/
```

## 其他

- `patches/`、`website/`（VitePress 产物）、`benchmarks/`、`snapshots/`、`.dsh-build/`（构建缓存）、`tmp/`（临时，gitignore）。
