# UI QA container

Builds the repository into an image that can run the UI QA agent's own specs and
walk the dsh Web GUI without touching a host install. The image carries Node,
pnpm, the native build toolchain, and headless Chromium with CJK fonts.

## Build

From the repository root:

```sh
podman build -f packages/experimental/ui-qa/container/Containerfile \
  --ignorefile packages/experimental/ui-qa/container/.containerignore \
  -t dsh-uiqa .
```

The build runs `pnpm install` and `pnpm run build:artifacts`, so the first
build is long. Build the context from a Linux checkout or a copy on a Linux
filesystem; a `/mnt/c` context works but copies slowly.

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
