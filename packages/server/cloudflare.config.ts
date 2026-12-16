import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  const isProd = mode === "production";
  const workerName = isProd ? "triathlon" : `triathlon-${mode}`;

  const domains = isProd
    ? (process.env.CLOUDFLARE_DOMAIN ?? "")
        .split(",")
        .map((d) => d.trim())
        .filter((d) => d.length > 0)
    : [];

  return {
    worker: {
      name: workerName,
      entrypoint,
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      domains,
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*", "/webhooks/*", "/mcp", "/rune/triathlon_web_bg.wasm"],
      },
      exports: {
        SyncHub: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        ASSETS: bindings.assets(),
        DB: bindings.d1({
          name: isProd ? "triathlon-db" : "triathlon-db-dev",
          id:
            process.env.D1_DATABASE_ID ??
            process.env.CLOUDFLARE_D1_DATABASE_ID ??
            "11111111-1111-4111-8111-111111111111",
        }),
        DOCS_BUCKET: bindings.r2({
          name: isProd ? "triathlon-docs" : "triathlon-docs-dev",
        }),
        SYNC_HUB: bindings.durableObject({
          worker: workerName,
          exportName: "SyncHub",
        }),
        ENVIRONMENT: bindings.text(mode),
        GITHUB_OAUTH_CLIENT_ID: bindings.secret(),
        GITHUB_OAUTH_CLIENT_SECRET: bindings.secret(),
        ALLOWED_GITHUB_LOGIN: bindings.secret(),
        SESSION_SECRET: bindings.secret(),
        GITHUB_APP_ID: bindings.secret(),
        GITHUB_APP_PRIVATE_KEY: bindings.secret(),
        GITHUB_WEBHOOK_SECRET: bindings.secret(),
      },
    },
  };
});
