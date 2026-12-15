# Triathlon

A headless-first, Linear-style work tracker for solo developers, built as a Cloudflare Workers server that any client window can connect to.

- **Server-first architecture:** One Cloudflare Worker (`Hono` + `Effect` + `D1` + `SyncHub` Hibernating Durable Object) owns all state and broadcasts live deltas to every connected window.
- **Linear-style Web Window (`packages/web`):** Fast grouped issue list (no Kanban), keyboard navigation, GitHub PR Review & Diff (`@pierre/diffs` with inline line comments, CI checks, merge/rebase), and pure Markdown Documents.
- **GitHub Issue & PR Sync:** GitHub App webhooks keep PRs, CI checks, and optionally synced native issues up to date without polling.
- **Local `.tri/` mirror & CLI (`packages/cli`):** `tri pull` / `tri push` mirrors issues, docs, and events into a repo's `.tri/` folder, `tri metrics` computes lead/cycle time locally without spending Cloudflare CPU, and `tri mcp` proxies stdio MCP to the server's remote `/mcp` endpoint.

---

## Workspace Layout

```text
cloudflare.config.ts   # Typed Cloudflare Worker, D1, Durable Object & Static Assets config
oxlint.config.ts       # Oxlint + vendored dmmulroy/anti-slop (+ anti-slop-effect)
packages/
  protocol/            # Shared Effect Schema entities, API contracts, WS deltas & errors
  server/              # Hono + Effect Cloudflare Worker, D1 migrations, SyncHub DO, GitHub App, Remote MCP
  web/                 # Linear-style React 19 + Tailwind 4 + @pierre/diffs client window
  cli/                 # Effect-powered `tri` CLI, .tri/ mirror, local metrics, stdio MCP proxy
```

---

## Quick Start

Requires Node.js 26 LTS+ and `pnpm` 12+.

```sh
pnpm install
pnpm check
```

### Local Development

```sh
# Start the Cloudflare Worker (with local D1 + SyncHub DO)
pnpm dev:server

# Start the Web UI window (proxies /api and /mcp to :8787)
pnpm dev:web
```

### CLI

```sh
tri login --url https://tri.example.com --token tri_...
tri init --key TRI --name "Triathlon" --repo owner/repo
tri pull
tri ls
tri new "Add inline review comments" -p high --gh-sync
tri push
tri metrics --format md
```

---

## License

MIT
