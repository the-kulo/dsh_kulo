# Vendored packages

Source-vendored copies of the Cordis framework and its foundation libraries.
Each directory is a `private: true` workspace package, rescoped to the
`@deepseek-ai/*` namespace, and built by the ordinary package pipeline.

## Manifest

| Directory | Package | Version |
|---|---|---|
| `cordis` | `@deepseek-ai/cordis` | 4.0.5 |
| `cosmokit` | `@deepseek-ai/cosmokit` | 1.8.6 |
| `group` | `@deepseek-ai/cordis-plugin-group` | 1.0.5 |
| `hmr` | `@deepseek-ai/cordis-plugin-hmr` | 1.0.20 |
| `include` | `@deepseek-ai/cordis-plugin-include` | 1.0.10 |
| `loader` | `@deepseek-ai/cordis-plugin-loader` | 1.0.6 |
| `logger-console` | `@deepseek-ai/cordis-plugin-logger-console` | 1.0.5 |
| `schemastery` | `@deepseek-ai/schemastery` | 3.18.5 |
| `timer` | `@deepseek-ai/cordis-plugin-timer` | 1.1.7 |

## Workspace wiring

`pnpm-workspace.yaml` pins two of them as workspace links so ordinary
dependencies resolve to these copies:

```yaml
overrides:
  '@deepseek-ai/cosmokit': 'link:vendor/cosmokit'
  '@deepseek-ai/schemastery': 'link:vendor/schemastery'
```

## Local modifications

- **Package identity.** Every manifest is rescoped: names carry `@deepseek-ai/`,
  `repository.directory` points back into this repository, and `private: true`
  keeps them out of publication.
- **Compiler configuration.** The `tsconfig*.json` files under `vendor/*/` are
  regenerated to fit the monorepo build (project references, `rootDir`/`outDir`);
  they are not upstream source.

Beyond those, a change under `vendor/*/src/` is a local divergence: re-apply or
retire it through the sync procedure in the
[vendoring policy](../AGENTS.md#vendoring-policy), then rerun the package builds
and tests that cover it. Do not edit `vendor/*/src/` casually.
