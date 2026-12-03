# @deepseek-ai/dsh-dreamina-account

Reads the signed-in 即梦 account and credit balance for the Harness Settings
page, and resolves 即梦 generation model ids for delegations that name one. The
Service Provider shells out to the user's local `dreamina-canvas` CLI
(`auth account --format json`, `model ls <id> --format json`), which owns 即梦
authorization; the package stores no credential and never sees the CLI's tokens.

The projected view is Client-safe: display name, membership state, total
credits, and the individual granted batches. A missing CLI, an expired CLI
session, or a failed read becomes an `unavailable` view carrying a reason, so
the Settings card can explain itself without a Harness-side account.

Configuration (`cordis.yml`):

```yaml
- id: dreamina-account
  name: "@deepseek-ai/dsh-dreamina-account"
  config:
    command: ["dreamina-canvas"]   # executable or absolute path, plus leading args
    timeoutMs: 15000
    enabled: true
```

## Model Experience

This package issues no LLM model, token, or KV-cache requests and stores no
model-visible state. Its only Host effect is one short-lived subprocess per
account read, started by the Settings client when account state arrives and by
an explicit Sync, plus one per `resolveModel` call. A resolved model id reaches
the delegated child as prompt text owned by `tool-subagent`, not from this
package.

## Known Limitations and Deferred Work

- The CLI's own login state is authoritative: signing in or out inside the CLI
  changes what the next read reports, and Harness cannot initiate the 即梦
  authorization flow.
- The Service Provider does not cache: every `getAccount()` and `resolveModel()`
  runs the CLI once. The Settings client reads the account once when account
  state arrives and reuses that view until Sync, so a CLI session that changes
  later is not reflected until then. `resolveModel()` reports an unreadable CLI
  as `unavailable` with the same reasons as the account read.
- The card lives inside the DeepSeek account section, so it appears only while a
  DeepSeek account is signed in; the 即梦 read itself is independent of that grant.
- A bare `command` name resolves through the subprocess PATH, then through the
  conventional per-user executable directory (`%USERPROFILE%\bin` on Windows,
  `~/.local/bin` elsewhere) so a host started before the CLI was installed still
  finds it. Set an absolute path when neither lookup applies.
