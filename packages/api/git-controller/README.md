# @deepseek-ai/dsh-api-git-controller

Host and Client faces for workspace git bindings: bind a workspace directory to a
remote git repository, inspect working-tree status and recent commits, commit on
demand, and stream live status changes over Typert Remote.

## What it does

- **Host** — `GitController` extends `TypertRemoteService`, namespaced `git`,
  providing the `ctx.remote.git` namespace. It calls through `ctx.git` (the git
  capability seam) and `workspaceRegistry` (durable binding storage).
- **Client** — `GitPanel` (service key `gitPanel`) holds the current workspace's
  git status and exposes a `useSyncExternalStore`-compatible `read`/`subscribe`
  surface for UI components. `follow(workspaceId)` opens a stream over
  `remote.git.watch()`; switching workspace aborts the previous stream.

## Remote API

| Method | Kind | Description |
|---|---|---|
| `status(workspaceId, signal)` | unary | Complete git status and recent commits. |
| `bind(workspaceId, input, signal)` | unary | Initialize git, configure remote, checkout branch, record binding. |
| `unbind(workspaceId, signal)` | unary | Clear the recorded binding without deleting the repo. |
| `setAutoCommit(workspaceId, autoCommit, signal)` | unary | Update only the auto-commit policy. |
| `setAutoPush(workspaceId, autoPush, signal)` | unary | Update only the auto-push policy. |
| `setSessionFullAccess(workspaceId, sessionFullAccess, signal)` | unary | Update only the session full-access policy. |
| `setRemote(workspaceId, remote, signal)` | unary | Re-point the origin remote and the recorded binding without touching branches or the checked-out HEAD. Throws `git/not-bound` when the workspace has no binding. |
| `commit(workspaceId, message, signal)` | unary | Stage all changes and commit. Throws `git/nothing-to-commit` when the tree has no changes. |
| `push(workspaceId, signal)` | unary | Publish the active branch to its origin remote and set upstream tracking. A rejection maps to `git/command-failed`. |
| `promote(workspaceId, signal)` | unary | Merge the active branch into the next chain entry and advance, then publish the new branch when `autoPush` is on. Throws `git/no-promotion-target` at the end of the chain and `git/promotion-conflict` on a merge conflict. |
| `checkoutBranch(workspaceId, branch, signal)` | unary | Check out another branch of the chain. Throws `git/invalid-branch` when it is not on the chain. |
| `setBranches(workspaceId, input, signal)` | unary | Replace the promotion chain, keeping the active branch when it stays. |
| `watch(workspaceId, signal)` | stream | Baseline status view, then a fresh view on each `git/changed` or `git/committed` event. |

## Client service

`ctx.gitPanel` implements `IGitPanel`:

```ts
interface IGitPanel {
  read(): GitPanelView
  subscribe(listener: () => void): () => void
  follow(workspaceId: WorkspaceId): Promise<void>
  refresh(): Promise<void>
  bind(input: GitBindInput): Promise<void>
  unbind(): Promise<void>
  setAutoCommit(autoCommit: boolean): Promise<void>
  setAutoPush(autoPush: boolean): Promise<void>
  setSessionFullAccess(sessionFullAccess: boolean): Promise<void>
  setRemote(remote: string): Promise<void>
  commit(message: string): Promise<void>
  push(): Promise<void>
  promote(): Promise<void>
  checkoutBranch(branch: string): Promise<void>
  setBranches(input: GitSetBranchesInput): Promise<void>
}
```

`follow` opens a `RemoteStreamHandle` over `remote.git.watch()`. A workspace
switch aborts the previous stream's `AbortController`, disposes the handle, and
opens a new stream. The stream is driven asynchronously so `follow()` returns
without waiting for the first frame; the model transitions through `loading`
until the baseline arrives.

Unary commands (`bind`, `unbind`, `setAutoCommit`, `setAutoPush`,
`setSessionFullAccess`, `setRemote`, `commit`, `push`, `promote`,
`checkoutBranch`, `setBranches`, `refresh`) call through `ctx.remote.git.<method>()` and install the returned `GitStatusView`
on success. On `ok: false` the model transitions to `error` with a readable
message and the caller receives a thrown `Error`.

`follow` is idempotent: when the requested workspace is already the live stream
target it keeps the stream, so repeat effect runs and command pre-follows are
no-ops. A stream that finishes on its own stops counting as live, and the next
`follow` for the same workspace opens a fresh one. Binding-only mutations on the
Host (`unbind`, `setAutoCommit`, `setAutoPush`, `setSessionFullAccess`,
`setRemote`, `setBranches`) notify the change feed, so every watch follower
receives a fresh view without a working-tree event.

## Configuration

- `maxCommits` (default 20): maximum number of recent commits returned in each
  status view. Must be a positive safe integer; fails loud at construction.

## Model Experience

The model reaches this package through the `git` Remote namespace that
`cordis_inspect` serves: `status` is the read path, the rest are model-invoked
commands, and `watch` streams status changes into a Client view rather than into
a prompt. `maxCommits` (default 20) bounds the commit half of each status view, so
one view's prompt cost tracks the working-tree file list plus at most that many
commit summaries. The package adds no session events and no prompt text of its
own, and it creates or invalidates no KV-cache entry; its results reach a prompt
only when a caller renders them.

## Known Limitations and Deferred Work

- The `watch` stream does not filter duplicate status views: two rapid
  `git/changed` events for the same directory produce two status rebuilds. A
  future iteration could debounce or compare version tokens from `git status`.
- The feed uses a simple trigger-per-event model (a `Deque<void>` sentinel)
  rather than workspace-controller's typed increment frames. Each trigger
  causes a full status rebuild from `ctx.git.status()` and `ctx.git.log()`.
- `unbind` does not remove the remote or delete the `.git` directory — it only
  clears the durable binding on the workspace entity. A future command could
  offer repository deletion as an explicit separate operation.
