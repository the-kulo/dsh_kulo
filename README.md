---
description: "The kulo personal fork of DeepSeek Harness: the upstream baseline, the pruned checkout, build and run commands, and the customized workflow modules."
---

# Personal DeepSeek Harness (kulo)

[中文](README.zh.md)

## Summary

This repository is a personal fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`), an open-source agent harness with an everything-is-a-plugin architecture. The fork adds personal workflow modules on the upstream `v0.2.1-rc.3` baseline and prunes the checkout to source, configuration, and agent constraints. You build and run the harness from this checkout with `pnpm`. The upstream test suite, documentation sources, and gate scripts are absent; `website/` keeps only VitePress build outputs, so this page states only what is present. The module-by-module maintenance notes live in [PERSONAL_MODULES.md](PERSONAL_MODULES.md).

## Table of Contents

- [What this fork is](#what-this-fork-is)
- [Repository layout](#repository-layout)
- [Install and build](#install-and-build)
- [Run](#run)
- [Customized modules](#customized-modules)
- [Tests and verification](#tests-and-verification)
- [Maintenance and security](#maintenance-and-security)
- [Upstream resources](#upstream-resources)
- [License](#license)

-----

## What this fork is

The upstream project is [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) at version `0.2.1-rc.3`. This fork starts from commit `22ddee3792` (2026-10-23), 1533 commits after the `dsh-v0.2.1-rc.3` tag, and publishes to [the-kulo/dsh_kulo](https://github.com/the-kulo/dsh_kulo).

Two kinds of change separate this checkout from upstream:

- **Added personal workflow modules.** Quick answers, session deletion, work-mode history tabs, a subagent model pool, token usage statistics, a multi-model discussion room, and an agent team are described under [Customized modules](#customized-modules).
- **Pruned repository.** Tests, `test-support`, the `docs/` tree, the documentation sources (only `website/` build outputs remain), benchmarks, CI workflows, Agent Notes, package READMEs, and non-build scripts are removed. The slim line and the full-version line are kept as the archive tags `archive/kulo-slim` and `archive/personal-cordis-workspace`.

Local branches: `master` tracks `origin/master` at the baseline commit, `feature` tracks `kulo/feature`, and `stable` and `verify` track their `kulo` counterparts. This branch's history is unrelated to `origin/master`; do not diff, merge, or rebase against it without re-establishing a base.

-----

## Repository layout

The workspace roots are declared in [`pnpm-workspace.yaml`](pnpm-workspace.yaml).

| Path | Contents |
|---|---|
| `vendor/` | Vendored Cordis and foundation packages, private and rescoped |
| `packages/` | `@deepseek-ai/dsh-<name>` workspaces at `packages/<group>/<pkg>/` |
| `apps/` | `cli`, `desktop`, `desktop-host`, `plugin-market-generator`, `web` |
| `python/` | Python SDK and runtime |
| `native/` | `node-addon-system` native source |
| `patches/` | `pnpm` `patchedDependencies` patches |
| `scripts/` | Build, gate, and generator scripts run with `tsx` |
| `.agents/` | Agent skills and worktrees |

`AGENTS.md` is the standing instruction file for the repository, and the skills under `.agents/skills/` hold the detailed workflows.

-----

## Install and build

Node.js `>=24.9.0` and pnpm `11.28.5` are required, as declared in [`package.json`](package.json).

```sh
pnpm install
pnpm run build
```

`pnpm run build` runs the artifact scope: the native addon, Typert generation, Host compile and bundle, Desktop bundle, Client compile and bundle, and the Web build. `pnpm run clean` removes build outputs. `pnpm run build:lib:host` and `pnpm run build:lib:client` build one compiler face, and `pnpm run build:web` builds only the frontend.

The upstream `test`, `typecheck`, `lint`, `duplication`, `hygiene`, `doc-sync`, and `verify-*` scripts are not defined in this checkout.

-----

## Run

Build the artifacts first, because `dsh web` serves the built frontend.

```sh
pnpm dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser. Pass `--no-open` to serve without opening a browser, `--port 0` to let the operating system choose a free port, or `--port 8080` to use a specific port. `pnpm run start:web` runs the same command without rebuilding.

Other entry points:

```sh
pnpm dsh --profile headless "task"   # answer one task, print the result, and exit
pnpm run start:desktop               # launch the built Desktop artifacts
pnpm run dev:desktop                 # build, then launch Desktop
```

Real-API runs read `DEEPSEEK_API_KEY`, optional `DEEPSEEK_BASE_URL`, and the root `.env`. Only `dsh` profiles launch supported Node applications; package bins, demos, and public SDK argument-vector escapes are not launch paths.

-----

## Customized modules

These modules are the reason this fork exists. Each one has a dedicated maintaining agent, and the shared base packages are read-only for the module owners.

| Module | What it adds |
|---|---|
| Quick answer | A tool-free, project-context-free question preset with a read-only history pane |
| Session management | Session deletion in the UI and on the Host, plus the sidebar workspace browser |
| Work-mode tabs | Agent team, subagent, and discussion-room history as first-class conversation tabs |
| Subagent model pool | Pools models by purpose and selects one for each subagent task |
| Token usage | A settings dashboard with daily and per-provider aggregates and a commit-style heatmap |
| Discussion room | Several models debate one question and merge a conclusion |
| Agent team | A team panel with shared tasks and its own history tab |
| Model access and commands | Model gateway routing for additional providers and the redesigned `+` menu |

[PERSONAL_MODULES.md](PERSONAL_MODULES.md) owns the file-level module map and the maintenance contract.

-----

## Tests and verification

The upstream test suite and `packages/test-support` are removed, and `pnpm run test` is not defined. Thirty-eight spec files remain, and `vitest` is declared by `apps/web`. To drive the real Web GUI inside a container image instead of on the host, see the [UI QA container README](packages/experimental/ui-qa/container/README.md).

Run the narrowest check that covers the change:

```sh
node node_modules/typescript/bin/tsc -b packages/<group>/<pkg> --pretty false
node apps/web/node_modules/vitest/vitest.mjs run packages/<group>/<pkg>/tests --reporter=dot
pnpm --filter @deepseek-ai/dsh-<pkg> run bundle
```

`127.0.0.1:3080` is a running service and must be left alone: never restart it, change its profile or `DSH_HOME`, or write test data into it. A test that needs a `dsh` server starts its own instance on another port, for example `pnpm dsh web --port 0 --no-open`, reads the printed URL, and stops the process in teardown. Tests assert the external world, not the tested process's own success report.

The tag `archive/personal-cordis-workspace` holds the full-version history with tests and documentation, and is the source for recovering a module's tests.

-----

## Maintenance and security

One agent maintains each customized module. The shared base packages — `packages/client/ui-conversation/`, `packages/client/ui-zone-shell/`, `packages/subagent/tool-subagent/`, `packages/api/remotes/`, `packages/client/ui-commands/`, and `packages/preset/` — belong to the base agent, and module owners change them only through the base agent.

- Never commit credentials. `.env` and `.npmrc` stay outside version control, and model keys live in `~/.dsh/profiles/web/cordis.patch.yml` on the machine, not in the repository.
- `cordis.yml` permits `!!js` (never `!js`) under plugin `config` and entry `disabled`; other metadata stays literal.
- Never move, overwrite, or delete a committed Session format generation. SQLite schemas use a monotonic `SCHEMA_VERSION`.

Public APIs are pre-stable; update every consumer when one changes.

-----

## Upstream resources

- [DeepSeek Harness repository](https://github.com/deepseek-ai/deepseek-harness)
- [Documentation site](https://deepseek-harness.github.io/deepseek-harness/)
- [Cordis](https://github.com/cordiverse/cordis) and its paper, [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)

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

## License

[MIT](LICENSE).

## Dev Note

<details>
<summary>Working context</summary>

The upstream `README.md` was removed by the slim commit `9b60399a0a`; this pair restores a landing page for the fork. [PERSONAL_MODULES.md](PERSONAL_MODULES.md) still names the branches `kulo-slim` and `feat/personal-cordis-workspace`, which now exist only as archive tags, places the quick-answer UI in `packages/client/ui-quick-qa/`, a package that is not in this tree, and lists `website/` among the removed trees while its VitePress build outputs stay tracked.

</details>
