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

# Start an isolated Web GUI inside the container and walk it.
podman run --rm --shm-size=1g dsh-uiqa \
  sh /src/dsh/packages/experimental/ui-qa/container/run-web-walkthrough.sh
```

`run-web-walkthrough.sh` binds an OS-assigned port, sets its own `DSH_HOME`,
prints the URL, and stops the server on exit. It never binds a host port and
never reads `~/.dsh`, so a running host instance is untouched.

Reports land in `/tmp/uiqa-web` inside the container; pass another directory as
the first argument, or copy them out with `podman cp`.

## Limits

- The image is only as current as the artifacts in the build context. Rebuild
  it after `pnpm run build` produces new `lib/` or `apps/web/dist` output.
- A clean in-image `pnpm run build:artifacts` does not currently succeed on
  this fork: the client aggregate resolves `vitest` and the fork-added
  `dsh-client-ui-session-list` through a warm `lib/`, and the aggregate also
  includes test files that do not type-check. Build on a host instead.
- The image builds the host `flock` addon (`pnpm run build:native-system`) but
  not the static-musl `landlock-run` launcher, which needs `musl-gcc`; sandbox
  confinement that requires Landlock is therefore unavailable in the image.
