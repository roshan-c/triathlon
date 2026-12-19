# Self-Hosting Triathlon

Triathlon runs on **Cloudflare Workers** using **D1** (SQLite), **R2** (document blobs & optional Rune WASM), **Durable Objects** (`SyncHub` real-time WebSocket deltas), and **Static Assets** (the web SPA). Everything fits comfortably inside Cloudflare's free/low-cost tiers for solo developers.

---

## Prerequisites

- [Node.js 26+](https://nodejs.org/) & [pnpm 12+](https://pnpm.io/)
- A [Cloudflare account](https://dash.cloudflare.com/)
- A GitHub account

---

## 1. Authenticate with Cloudflare

```sh
pnpm install
pnpm exec cf auth login
```

---

## 2. Create D1 Database, R2 Bucket & Apply Migrations

Create the production D1 database:

```sh
pnpm exec cf d1 create triathlon-db
```

Copy the returned `database_id` UUID (`<D1_DATABASE_ID>`), then apply the SQL migrations:

```sh
CI=1 pnpm exec cf d1 migrations apply <D1_DATABASE_ID> --dir packages/server/migrations
```

Create the R2 bucket used for HTML/MHTML document blobs:

```sh
pnpm exec cf r2 buckets create triathlon-docs
```

---

## 3. Create a GitHub App

One GitHub App handles both **OAuth sign-in** and **repository / PR / Issue / webhook sync**.

Go to **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**:

- **GitHub App name:** e.g. `triathlon-yourname`
- **Homepage URL:** `https://<your-domain>` (e.g. `https://triathlon.<subdomain>.workers.dev` or your custom domain)
- **Callback URL:** `https://<your-domain>/api/auth/github/callback`
- **Webhook:**
  - Check **Active**
  - **Webhook URL:** `https://<your-domain>/webhooks/github`
  - **Webhook secret:** generate with `openssl rand -hex 32`

### Repository Permissions

| Permission        | Access       | Purpose                               |
| ----------------- | ------------ | ------------------------------------- |
| **Issues**        | Read & write | Two-way issue & comment sync          |
| **Pull requests** | Read & write | PR sync, diffs, inline reviews, merge |
| **Checks**        | Read & write | CI check status & re-run checks       |
| **Contents**      | Read & write | Merging / rebasing PR branches        |
| **Metadata**      | Read-only    | Auto-selected                         |

### Subscribe to Events

Check all 7 events:

- `Issues`
- `Issue comment`
- `Pull request`
- `Pull request review`
- `Pull request review comment`
- `Check run`
- `Check suite`

Set **Where can this GitHub App be installed?** to **Only on this account**, then click **Create GitHub App**.

### Collect Your Credentials

On the App's **General** page:

1. **App ID** → `GITHUB_APP_ID`
2. **Client ID** → `GITHUB_OAUTH_CLIENT_ID`
3. **Generate a new client secret** → `GITHUB_OAUTH_CLIENT_SECRET`
4. **Private keys → Generate a private key** → downloads a `.pem` file (`GITHUB_APP_PRIVATE_KEY`; Triathlon automatically handles both PKCS#1 and PKCS#8 PEM keys)
5. Generate a cookie signing secret: `openssl rand -hex 32` → `SESSION_SECRET`

---

## 4. Build & Deploy

Build the web UI:

```sh
pnpm --filter @triathlon/web build
```

Deploy the Worker + Static Assets:

```sh
cd packages/server
D1_DATABASE_ID=<D1_DATABASE_ID> pnpm exec cf deploy --mode production
```

_(Optional)_ To attach a custom domain on a Cloudflare-managed zone, pass `CLOUDFLARE_DOMAIN`:

```sh
D1_DATABASE_ID=<D1_DATABASE_ID> CLOUDFLARE_DOMAIN=tri.example.com pnpm exec cf deploy --mode production
```

---

## 5. Upload Worker Secrets

Create a temporary `packages/server/.dev.vars` (gitignored) from `packages/server/.dev.vars.example` with all 7 secrets:

```ini
GITHUB_OAUTH_CLIENT_ID=...
GITHUB_OAUTH_CLIENT_SECRET=...
ALLOWED_GITHUB_LOGIN=your-github-username
SESSION_SECRET=...
GITHUB_APP_ID=...
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----\n"
GITHUB_WEBHOOK_SECRET=...
```

Upload them to your Worker:

```sh
pnpm exec cf workers secrets bulk-edit triathlon --from-file packages/server/.dev.vars
```

If you used a `.workers.dev` URL, update your GitHub App's **Callback URL** and **Webhook URL** with the live URL printed by `cf deploy`.

---

## 6. Connect Repositories, CLI & MCP

1. Sign in at `https://<your-domain>` with GitHub.
2. Open **Settings → Projects**, click **Install / Manage on GitHub**, install the app on your repo(s), select a repo from the dropdown, and click **Sync now**.
3. Create a personal API token under **Settings → API Tokens**.
4. Connect the CLI:

```sh
pnpm --filter @triathlon/cli build
pnpm --filter @triathlon/cli link --global

tri login --url https://<your-domain> --token <your-api-token>
tri projects
tri init --key TRI --name "My Project"
tri pull
```

5. Connect MCP (works with Claude Code, Cursor, T3 Code, etc.):
   - **Direct HTTP MCP:** URL `https://<your-domain>/mcp` with header `Authorization: Bearer <your-api-token>`
   - **Stdio MCP proxy:** command `tri`, args `["mcp"]` (reuses `tri login` credentials)

---

## 7. Optional: Enable Web Push Notifications

Inbox Web Push notifications are optional. Without VAPID keys, the rest of Triathlon works normally and push subscriptions are disabled.

Generate a VAPID key pair (for example with `npx web-push generate-vapid-keys`), then add these Worker secrets:

```ini
VAPID_PUBLIC_KEY=<public-key>
VAPID_PRIVATE_KEY=<private-key>
VAPID_SUBJECT=mailto:you@example.com
```

Upload them together with your other secrets:

```sh
pnpm exec cf workers secrets bulk-edit triathlon --from-file packages/server/.dev.vars
```

`VAPID_SUBJECT` must be a `mailto:` URI or an `https://` URL that identifies the sender.

---

## 8. Optional: Deploy the Rune WebAssembly Build (`/rune/`)

To serve the experimental Rune WASM build at `https://<your-domain>/rune/`:

```sh
cd packages/native
# Build wasm32 bundle (produces target/web-rune/)
powershell -ExecutionPolicy Bypass -File .\bundle-web.ps1   # or equivalent cargo + wasm-bindgen on macOS/Linux

# Upload the WASM binary to R2
pnpm exec cf r2 objects put web-rune/triathlon_web_bg.wasm \
  --bucket-name triathlon-docs \
  --file target/web-rune/triathlon_web_bg.wasm \
  --content-type application/wasm

# Copy HTML + JS + snippets into packages/web/public/rune/ and redeploy
```
