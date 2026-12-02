# 跟进记录（PENDING）

本文件是**专门的跟进清单**，记录测试/排查中发现、但本轮**尚未修改**的项，按项目结构分区。
每条含：位置、问题、证据。CSS Modules 的哈希类名只能定位到包，标 `推断` 的需按语义类名再确认。

- 最后更新：2026-12-02
- 关联：`tmp/test-reports/SUMMARY.md`（测试总结）、`tmp/test-reports/<domain>/`（各域证据）
- 本轮用户决定：产品源码 / UI 线索**先不动**，只记录。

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

## packages/api/git-controller + packages/git/git（未改）

- 隔离实例启动告警：`git-controller (@deepseek-ai/dsh-api-git-controller): pending (waiting for service: git)`，Git 设置页功能未验证。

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
