# UI QA container

An image that runs the UI QA agent without touching a host install: it carries
Node, pnpm, the native toolchain, and headless Chromium with CJK fonts. The
agent's own specs run directly, and the dsh Web GUI can be started inside the
container on an OS-assigned port with its own `DSH_HOME`.

## Build

The image carries the checkout's built artifacts (`apps/web/dist` and each
package's `lib/`) instead of rebuilding them, so build it from a checkout that
`pnpm run build` has already produced:

```sh
podman build -f packages/experimental/ui-qa/container/Containerfile \
  --ignorefile packages/experimental/ui-qa/container/.containerignore \
  -t dsh-uiqa .
```

Build the context from a Linux checkout or a copy on a Linux filesystem; a
`/mnt/c` context works but copies slowly. The first build downloads the
registry; later builds reuse the Buildah cache mount.

## Run

```sh
# The agent's unit specs, then its opt-in browser end-to-end specs.
podman run --rm --shm-size=1g dsh-uiqa \
  sh /src/dsh/packages/experimental/ui-qa/container/run-self-tests.sh

# Start an isolated Web GUI inside the container and walk its landing page.
podman run --rm --shm-size=1g dsh-uiqa \
  sh /src/dsh/packages/experimental/ui-qa/container/run-web-walkthrough.sh
```

`run-web-walkthrough.sh` binds an OS-assigned port, sets its own `DSH_HOME`,
prints the URL, and stops the server on exit. It never binds a host port and
never reads `~/.dsh`, so a running host instance is untouched.

Reports land in `/tmp/uiqa-web` inside the container; pass another directory as
the first argument, or copy them out with `podman cp`.

## Walking more than the landing page

`run-ui-drive.sh` starts the same isolated GUI and then drives a scenario,
capturing a screenshot, a snapshot, and the deterministic-rule findings at every
step:

```sh
podman run --rm --shm-size=1g -v ~/ui-drive:/tmp/drive dsh-uiqa \
  sh /src/dsh/packages/experimental/ui-qa/container/run-ui-drive.sh \
  desktop /tmp/drive 1440x900
```

Scenarios are JSON documents under `scenarios/`: `desktop.json` (landing,
Plugins, Automation tasks, Settings), `settings.json` (each settings section),
and `mobile.json` (the same surfaces at 390x844). Each step is a `navigate`,
`click`, `clickText`, `type`, `wait`, `scroll`, `viewport`, or `snapshot` action;
`drive-ui.ts` header comment documents them. Add a scenario for a surface you
review often, and keep the steps to what a person actually does.

## Limits

- The image is only as current as the artifacts in the build context. Rebuild
  it after `pnpm run build` produces new `lib/` or `apps/web/dist` output.
- **A package's client bundle can be stale.** A whole-tree
  `pnpm exec tsdown --env.DSH_BUILD_FACE client` run may leave the previous
  `lib/client.js` in place for a package you just edited, and so does a context
  copy that carries an older `lib/`. Rebuild the package alone
  (`pnpm --filter <pkg> run bundle`) before concluding an edit had no effect.
- A clean in-image `pnpm run build:artifacts` does not currently succeed on
  this fork: the client aggregate resolves `vitest` and the fork-added
  `dsh-client-ui-session-list` through a warm `lib/`, and the aggregate also
  includes test files that do not type-check. Build on a host instead.
- The image builds the host `flock` addon (`pnpm run build:native-system`) but
  not the static-musl `landlock-run` launcher, which needs `musl-gcc`; sandbox
  confinement that requires Landlock is therefore unavailable in the image.
