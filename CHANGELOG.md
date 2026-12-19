# Changelog

## v4.2.0 — Web Push, Native Cycles & Distribution

- **Web Push Notifications (`packages/server`, `packages/web`):** D1 `0004_push_subscriptions.sql`, Cloudflare Workers Web Crypto VAPID signing + RFC 8291 encryption on new Inbox items, Service Worker (`sw.js`), and Settings UI toggle + test push.
- **Native Cycles View & Outbox Inspector (`packages/native`):** Full Cycles view (progress bars + 1-click Rollover) and Offline Outbox inspector (Retry / Clear Queue) on both iOS and macOS.
- **Native Image Attachments (`packages/native`):** Drop images into Issues, Comments, or Docs on native desktop/iOS to upload to R2 (`/api/attachments`) and insert Markdown links automatically.
- **Native In-App `WKWebView` HTML/MHTML Viewer:** Embedded `WKWebView` via Rune's `NativeView` + pure-Rust MHTML parser with responsive viewport and strict CSP on iOS and macOS.
- **Easy Distribution (`packages/cli`, `packaging/homebrew`):** Publish-ready `@triathlon/cli` npm package metadata, standalone `tri.mjs` bundler, and Homebrew Formula (`Formula/tri.rb`) + Cask (`Casks/triathlon.rb`).

## v4.1.0 — Cycles, Inbox, Demo & Attachments

- **Cycles & Rollover (`packages/server`, `packages/web`):** Plan sprints with active/upcoming/completed cycles, progress bars, and one-click rollover of unfinished issues into the next cycle.
- **Sub-Issues & Relations:** Parent/child issue hierarchy with sub-issue progress plus `blocks`, `blocked_by`, and `relates_to` issue relations.
- **Unified Inbox:** Aggregated notifications for pull request reviews, CI failures, comments, and issue activity with mark-read and dismiss actions.
- **D1 FTS5 Workspace Search:** Full-text search across issues, comments, documents, and pull requests, wired into the `⌘K` Command Palette.
- **R2 Image Attachments:** `POST /api/attachments` uploads PNG, JPEG, WebP, GIF, and AVIF images (max 10 MB) to Cloudflare R2, and `GET /api/attachments/:id` streams them back with private caching. Paste or drop images into any Markdown editor to insert Markdown links automatically, with clean inline rendering.
- **Interactive `/demo` Mode:** Open `/demo` (or `?demo=1`) for a zero-network, read-only workspace seeded with projects, issues, sub-issues, relations, cycles, inbox items, documents, and a sample PR diff viewer.
- **Offline Write Queue:** Local mutations queue while disconnected and replay cleanly when connectivity returns.
- **Native iOS Gestures + Polish:** Swipe actions, edge swipe-back navigation, haptics, and viewport/table polish on the native iOS client.

## v4.0.0 — Public Release

- **Cloudflare Workers Server (`packages/server`):** Hono + Effect Worker backed by D1, R2 (`DOCS_BUCKET`), and Hibernating Durable Object (`SyncHub`) for live WebSocket deltas.
- **Linear-Style Web UI (`packages/web`):** True-black UI, grouped issue list, `⌘K` command palette, keyboard triage, `@pierre/diffs` GitHub PR review & merge, Markdown editor, and sandboxed HTML/MHTML document viewer.
- **GitHub App Integration:** OAuth login, automatic installation/repo picker, 1-click PR/Issue backfill, and real-time webhook sync.
- **CLI & MCP (`packages/cli`):** `tri pull`/`push` `.tri/` mirror, `tri docs upload`, local `tri metrics`, remote `/mcp` endpoint, and `tri mcp` stdio proxy.
- **Unified Native Rune Apps (`packages/native`):** Shared `triathlon-core` crate powering macOS, Windows, iOS, and WebAssembly (`/rune/`) clients.
