# Triathlon

A self-hosted, Linear-style issue tracker, document workspace, and GitHub PR review client built for solo developers and small teams — powered by **Cloudflare Workers** (`Hono` + `Effect` + `D1` + `R2` + Hibernating `SyncHub` Durable Object) with Web, CLI, MCP, and native **Rune** (macOS, Windows, iOS, WebAssembly) clients.

> **Try the live read-only demo:** **[https://tri.gart.cloud/demo](https://tri.gart.cloud/demo)** — zero sign-in required.

---

## Install

- **CLI (npm):** `npm i -g @triathlon/cli`
- **CLI (Homebrew):** `brew install roshan-c/triathlon/tri` (see `Formula/tri.rb`)
- **CLI (standalone):** download `tri.mjs` from [GitHub Releases](https://github.com/roshan-c/triathlon/releases/latest)
- **macOS (Apple Silicon):** download `Triathlon-macos-arm64.app.zip` from [GitHub Releases](https://github.com/roshan-c/triathlon/releases/latest)
- **Windows (x64):** download `Triathlon-windows-x64.exe` from [GitHub Releases](https://github.com/roshan-c/triathlon/releases/latest)

---

## Highlights

- **Server-First Real-Time Sync:** One Cloudflare Worker owns all state in D1 + R2 and broadcasts live WebSocket deltas via a Hibernating Durable Object (`SyncHub`) so every open client window stays in sync instantly.
- **Linear-Style Web UI (`packages/web`):** True-black UI, status-grouped issue list, `⌘K` command palette, keyboard triage (`j`/`k`, `s`, `p`, `c`), GitHub PR review with `@pierre/diffs` (inline line comments, CI checks, squash/merge/rebase), and Markdown + sandboxed HTML/MHTML Documents.
- **R2-Backed HTML & MHTML Documents:** Drag-and-drop saved web pages (`.html`, `.mhtml`, `.md`) directly into Documents to archive them in Cloudflare R2 and read them offline in a CSP-hardened, sandboxed viewer.
- **R2 Image Attachments:** Paste or drop PNG, JPEG, WebP, GIF, and AVIF images (up to 10 MB) into any Markdown editor to store them in R2 via `POST /api/attachments` and insert `![filename](/api/attachments/<id>)` at the cursor; authenticated clients stream them from `GET /api/attachments/:id` with private caching.
- **Interactive `/demo` Mode:** Open `/demo` (or append `?demo=1`) for a read-only, zero-network demo workspace seeded with projects, cycles, sub-issues, relations, inbox items, documents, and a sample PR diff viewer — plus full `⌘K` command palette search.
- **Two-Way GitHub App Integration:** Webhooks keep PRs, CI checks, reviews, and synced GitHub Issues up to date without polling, plus 1-click repository linking and backfill from Settings.
- **Native Clients (`packages/native`):** Unified Rust workspace built with [`anomalyco/rune`](https://github.com/anomalyco/rune) targeting **macOS**, **Windows**, **iOS**, and **WebAssembly** (`/rune/`). Native iOS and macOS apps include an in-app `WKWebView` viewer for HTML and MHTML documents.
- **Offline Write Queue:** Local mutations queue while disconnected and replay cleanly when connectivity returns.
- **Local `.tri/` Mirror, Metrics & MCP (`packages/cli`):**
  - `tri pull` / `tri push` mirrors issues, docs, and events into a repo's `.tri/` directory.
  - `tri docs upload <file>` uploads HTML/MHTML/Markdown files directly from the terminal.
  - `tri metrics` computes lead/cycle time locally from `.tri/events.jsonl`.
  - Remote HTTP MCP at `/mcp` and local stdio proxy via `tri mcp` (13 tools for issues, comments, docs, and PRs).

---

## What's New in v4.1.0

- **Cycles & Rollover:** Plan active, upcoming, and completed cycles with progress bars and one-click rollover of unfinished issues into the next cycle.
- **Sub-Issues & Relations:** Parent/child issue hierarchy with sub-issue progress plus `blocks`, `blocked_by`, and `relates_to` relations.
- **Inbox & Web Push Notifications:** Unified inbox for PR reviews, CI failures, comments, and issue activity, with mark-read/dismiss actions and optional Web Push notifications.
- **D1 FTS5 Full-Text Search:** Full-text search across issues, comments, documents, and pull requests, wired into the `⌘K` Command Palette.
- **R2 Image Attachments:** Paste or drop PNG, JPEG, WebP, GIF, and AVIF images (up to 10 MB) into any Markdown editor; stored in R2 and rendered inline.
- **Offline Write Queue:** Local mutations queue while disconnected and replay cleanly when connectivity returns.
- **Native HTML/MHTML Viewer:** Native iOS and macOS clients render saved HTML and MHTML documents inside an in-app `WKWebView` viewer.

---

## Workspace Layout

```text
packages/
  protocol/            # Shared Effect Schema entities, API contracts, WS deltas & errors
  server/              # Hono + Effect Cloudflare Worker, D1 migrations, R2, SyncHub DO, GitHub App, Remote MCP
    cloudflare.config.ts
    migrations/
  web/                 # React 19 + Tailwind 4 + @pierre/diffs web client (+ /rune/ WASM host)
  cli/                 # Effect-powered `tri` CLI, .tri/ mirror, local metrics, stdio MCP proxy
  native/              # Unified Rust / Rune workspace (triathlon-core, desktop, ios, web wasm32)
docs/
  SELF_HOSTING.md      # Full Cloudflare + GitHub App deployment guide
```

---

## Quick Start (Local Development)

Requires **Node.js 26+**, **pnpm 12+**, and (for native apps) **Rust 1.90+**.

```sh
git clone https://github.com/roshan-c/triathlon.git
cd triathlon
pnpm install
```

1. **Apply local D1 migrations:**

```sh
pnpm --filter @triathlon/server exec cf d1 migrations apply triathlon-db-dev --local --dir migrations
```

2. **Start the local Worker + Web UI** (in two terminals):

```sh
# Terminal 1: Cloudflare Worker + local D1/R2/Durable Object
pnpm dev:server

# Terminal 2: Vite Web UI (proxies /api, /api/ws, /mcp to the Worker)
pnpm dev:web
```

In local dev without `GITHUB_OAUTH_CLIENT_SECRET` set, authentication is bypassed automatically so you can test immediately at `http://localhost:5173/`.

To preview the full read-only UI without a backend, open `http://localhost:5173/demo` (or add `?demo=1` to any web URL). The hosted demo is live at [https://tri.gart.cloud/demo](https://tri.gart.cloud/demo) with zero sign-in required.

To test real GitHub OAuth & webhooks locally, copy `packages/server/.dev.vars.example` to `packages/server/.dev.vars` and fill in your GitHub App credentials.

---

## Self-Hosting on Cloudflare

See **[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)** for the complete walkthrough covering:

1. Creating a GitHub App (permissions, webhook events, OAuth callback)
2. Provisioning Cloudflare D1 & R2 and running migrations
3. Configuring Worker secrets & deploying (`cf deploy`)
4. Connecting the `tri` CLI, MCP clients, and native Rune apps

---

## Building Native & WASM Apps (`packages/native`)

```sh
cd packages/native

# Run workspace tests
cargo test --workspace

# macOS (.app bundle)
BUNDLE_ID=com.example.triathlon ./bundle-macos.sh

# Windows (.exe + Start Menu shortcut)
powershell -ExecutionPolicy Bypass -File .\bundle-windows.ps1

# iOS (Simulator or Device .app / .ipa)
BUNDLE_ID=com.example.triathlon.ios ./bundle-ios.sh --target sim --release

# WebAssembly (/rune/ bundle)
powershell -ExecutionPolicy Bypass -File .\bundle-web.ps1
```

---

## Verification

```sh
pnpm check   # oxlint (+ anti-slop), oxfmt --check, tsc --noEmit, vitest
pnpm build   # Build protocol, server, web, and cli
```

---

## License

[MIT](LICENSE)
