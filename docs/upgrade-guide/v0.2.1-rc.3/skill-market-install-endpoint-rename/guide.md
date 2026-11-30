---
kind: upgrade-guide
description: "The skill market Remote endpoint skillMarket/install is renamed to skillMarket/installSkill."
---

# The skill market install endpoint is renamed

English | [中文](guide.zh.md)

## Change

Through v0.2.1-rc.3 the skill market Remote namespace exported `skillMarket/install` (HTTP `POST /api/skillMarket/install`, args `{ url, name }`). That method name collides with an internal member of the client's Remote namespace service, so mounting the `skillMarket` contribution threw and `@deepseek-ai/dsh-api-remotes` could not activate: the Web app reported `remote.skillMarket` missing and the Settings → Skills page never loaded. The endpoint is renamed to `skillMarket/installSkill`. Direct HTTP/RPC callers of the old endpoint are affected; the shipped Web client is updated in the same change.

## Migration

1. Callers of `POST /api/skillMarket/install` must call `POST /api/skillMarket/installSkill` with the same `{ args: { url, name } }` payload.
2. Client code calling `ctx.remote.skillMarket.install(url, name)` must call `ctx.remote.skillMarket.installSkill(url, name)`.
3. Confirm: start `pnpm dsh web --port 0 --no-open`, open the printed URL, and check that Settings → Skills renders its repository list instead of the plugin-load failure report.
