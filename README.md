# Amaze Web

Amaze Web is a self-hosted daemon and bundled web UI for monitoring and controlling local AI coding agents.

## Requirements

- Node.js 26+
- npm

## Install

```bash
cd amaze-server
npm install --workspaces --include-workspace-root
```

## Run

Start the daemon with the bundled web UI on port `11111`:

```bash
cd amaze-server
PASEO_APP_BASE_URL=http://127.0.0.1:11111 \
  node packages/cli/bin/amazeweb daemon start \
  --web-ui \
  --listen 127.0.0.1:11111 \
  --home ./.dev/amaze-home
```

Open:

```text
http://127.0.0.1:11111/
```

## Useful commands

```bash
cd amaze-server
npm run build:web-ui
npm run typecheck
npm run lint
node packages/cli/bin/amazeweb daemon status --home ./.dev/amaze-home
node packages/cli/bin/amazeweb daemon restart --web-ui --listen 127.0.0.1:11111 --home ./.dev/amaze-home
```

## Providers

Built-in local-compatible providers currently wired in this tree:

- `amaze`
- `omp`
- `pi`

`amaze` is OMP-compatible and uses the `amaze` executable.
