# AGENTS.md — Vendored Packages

This directory contains source-vendored copies of the Cordis framework and its foundation libraries.

**Do NOT edit `vendor/*/src/` files casually.** Every local divergence from upstream belongs in the vendoring record; the `vendor/*/tsconfig.json` files are the exception — regenerated to fit the monorepo build, and they may be touched for type-checking policy changes (e.g., `noImplicitAny`).

When changes are unavoidable, follow the [vendoring policy](../AGENTS.md#vendoring-policy).
