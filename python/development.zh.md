# Python 贡献者流程

[English](development.md) | 中文

## 验证 SDK

把虚拟环境放在 `python/` 之外，安装测试组，然后运行测试套件：

```sh
export UV_PROJECT_ENVIRONMENT="$PWD/tmp/py-sdk-venv"
uv sync --project python/sdk --group test
uv run --project python/sdk pytest
```

测试位于 `python/sdk/tests`，根目录的 `pytest.ini` 把收集范围指向那里。`test_bundled_runtime.py` 会驱动当前可用的内置 carrier，某个 carrier 的可执行文件尚未构建时它会跳过。`manual_sdk_agent_smoke.py` 与 `manual_sdk_shutdown_smoke.py` 用于手工驱动打包好的运行时。

## 目录结构

- `python/sdk/` —— `deepseek-harness-sdk` 包及其测试。
- `python/sdk-runtime/` —— `deepseek-harness-runtime-bin` wheel：`package.json` 是只含依赖的部署根，`src/deepseek_harness_runtime/` 是 Python 包，`platforms.json` 是 `hatch_build.py` 读取的按平台可执行文件清单。
