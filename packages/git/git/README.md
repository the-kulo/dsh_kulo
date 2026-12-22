# @deepseek-ai/dsh-git

Git capability seam for the DeepSeek Harness: binds a workspace folder to a
remote git address, reports the working tree for the right-sidebar git tree,
and auto-generates git commits for each change.

## What it does

The package bundles three roles in one:

- **Service Definition** — the abstract `GitService` class and its request/result
  types, cordis events, and typed error classes.
- **Local Provider** — `LocalGitService` runs the resolved git executable through
  the `subprocess` capability with bounded output, timeouts, and cancellation.
- **Auto-commit Consumer** — listens for `turn/end` session events and creates a
  commit in the matching workspace when a git binding with `autoCommit: true` is
  present, then publishes the branch when the binding also sets `autoPush: true`.

## Service API

| Method | Description |
|--------|-------------|
| `discover(directory, signal?)` | Find the repository enclosing a directory; returns `undefined` when none. |
| `bind(request, signal?)` | Initialize git in a directory, set origin remote, and checkout the branch. |
| `status(directory, signal?)` | Report the complete working-tree status through `git status --porcelain=v2 --branch -z`. |
| `commit(request, signal?)` | Stage changes and commit with identity overrides; `request.paths` restricts the commit to those literal paths, omitted stages everything. Returns `{ committed: false }` when nothing is staged. |
| `log(directory, limit, signal?)` | List the `limit` most recent commits, newest first. |
| `listBranches(directory, signal?)` | List local branch names, or `[]` before the first commit. |
| `checkout(request, signal?)` | Check out a branch, creating it from HEAD when absent. |
| `promote(request, signal?)` | Merge `from` into `to` (creating `to` from `from` when absent); a conflict restores `from` and throws `GitPromotionConflictError`. |
| `push(request, signal?)` | Publish a branch to its origin remote and set that remote as upstream; a rejection (non-fast-forward, credentials, unreachable host) throws `GitCommandError` with git's stderr. |
| `setRemote(request, signal?)` | Point `origin` at a new URL, adding `origin` when absent; branches, HEAD, and the working tree stay untouched. |

## Events

| Event | Mode | Payload |
|-------|------|---------|
| `git/changed` | emit | `{ directory: string }` — the working tree or index changed. |
| `git/committed` | emit | `{ directory: string, commit: GitCommit }` — a commit was created. |

## Configuration

```ts
interface Config {
  executable: string         // default 'git'
  timeoutMs: number          // default 30000
  outputMaxBytes: number     // default 8 MiB
  stderrTailBytes: number    // default 16384
  terminateGraceMs: number   // default 2000
  autoCommit: {
    enabled: boolean         // default true
    debounceMs: number       // default 2000
    authorName: string       // default 'DeepSeek Harness'
    authorEmail: string      // default 'dsh@localhost'
    message: 'ai'|'template' // default 'ai'
    planAttempts: number     // default 3
    planTimeoutMs: number    // default 30000
  }
}
```

All numeric fields must be positive safe integers; invalid values fail plugin
load with a loud error. When the git executable is absent, the plugin loads
normally but every operation throws `GitUnavailableError`.

`stderrTailBytes` controls the retained stderr tail for diagnostics in
`GitCommandError`. `terminateGraceMs` is the grace period in milliseconds
for git child process termination after cancellation.

The `autoCommit` consumer requires the `workspaceRegistry` service. When
`autoCommit.enabled` is true and `workspaceRegistry` is unavailable, the
plugin fails at load. When `autoCommit.enabled` is false, the dependency is
not required.

`message: 'ai'` reads the `llm` and `modelGatewaySettings` services through
`ctx.get`; neither is required, and their absence falls back to the template.

## Model Experience

With `message: 'ai'`, one planning call per turn receives the changed paths,
the recent commit subjects, and the session id. It returns a JSON array of
`{ module, paths, message }` groups; each group becomes its own commit whose
subject is the model's message and whose body carries `Session: <id>`. Paths
the plan omits are committed afterwards as
`dsh: turn N — M file(s) not covered by the AI plan`. With
`message: 'template'` every turn is one `dsh: turn N — M file(s) changed`
commit.

The planner tries the session's routed provider/model first, then the live
model-gateway routes in table order, up to `planAttempts` attempts. Each attempt
runs at the route's least exposed reasoning effort (so thinking does not consume
the answer budget) with an 8192-token output cap sized for the 200-line change
list. When every attempt fails — or no `llm` service is mounted — the turn falls
back to the single template commit, so a planning failure never costs the
changes.

Commits are pushed only when the binding sets `autoPush`, which also publishes
promotions. The model does not see commits or pushes (no session event is added
for them).

The `git/changed` and `git/committed` events are Host-side only — they do not
enter the session log and are not model-visible.

## Known Limitations and Deferred Work

- Commit author identity comes from the configured `authorName`/`authorEmail`;
  per-workspace identity is deferred.
- Module grouping is model-judged from paths and recent subjects; the planner's
  prompt renders at most 200 change lines and 10 recent subjects, accepts at
  most 8 groups, and drops paths it cannot match instead of failing the turn.
- The planning call is an auxiliary model call over workspace state (changed
  paths, recent subjects), not conversation content; like compaction and title
  generation it adds no session event.
- Push always targets `origin` with `--set-upstream`; the harness never fetches,
  rebases, or force-pushes, so a diverged remote branch fails loud instead of
  being rewritten.
- Auto-push publishes the branch the commit landed on (the repository's current
  branch), which can differ from the binding's recorded active branch after a
  manual `git checkout`; a detached HEAD is not pushed.
- The local provider uses the host filesystem's `realpath` for path
  canonicalization, so it runs only on the Harness host.
- `WorkspaceGitBinding` is owned by `@deepseek-ai/dsh-workspace/types`; this
  package consumes it type-only and stores no binding state of its own.
