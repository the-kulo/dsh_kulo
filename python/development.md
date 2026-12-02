# Python contributor workflows

English | [中文](development.zh.md)

## Validate the SDK

Keep the virtual environment outside `python/`, install the test group, and run the suite:

```sh
export UV_PROJECT_ENVIRONMENT="$PWD/tmp/py-sdk-venv"
uv sync --project python/sdk --group test
uv run --project python/sdk pytest
```

The tests live in `python/sdk/tests`, and the root `pytest.ini` points collection there. `test_bundled_runtime.py` exercises the available bundled carriers and skips a carrier whose executable has not been built. `manual_sdk_agent_smoke.py` and `manual_sdk_shutdown_smoke.py` drive the packaged runtime by hand.

## Layout

- `python/sdk/` — the `deepseek-harness-sdk` package and its tests.
- `python/sdk-runtime/` — the `deepseek-harness-runtime-bin` wheel: `package.json` is the dependency-only deploy root, `src/deepseek_harness_runtime/` is the Python package, and `platforms.json` is the per-platform executable matrix `hatch_build.py` reads.
