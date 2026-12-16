# Changelog

## v4.0.0 — Public Release

- **Cloudflare Workers Server (`packages/server`):** Hono + Effect Worker backed by D1, R2 (`DOCS_BUCKET`), and Hibernating Durable Object (`SyncHub`) for live WebSocket deltas.
- **Linear-Style Web UI (`packages/web`):** True-black UI, grouped issue list, `⌘K` command palette, keyboard triage, `@pierre/diffs` GitHub PR review & merge, Markdown editor, and sandboxed HTML/MHTML document viewer.
- **GitHub App Integration:** OAuth login, automatic installation/repo picker, 1-click PR/Issue backfill, and real-time webhook sync.
- **CLI & MCP (`packages/cli`):** `tri pull`/`push` `.tri/` mirror, `tri docs upload`, local `tri metrics`, remote `/mcp` endpoint, and `tri mcp` stdio proxy.
- **Unified Native Rune Apps (`packages/native`):** Shared `triathlon-core` crate powering macOS, Windows, iOS, and WebAssembly (`/rune/`) clients.
