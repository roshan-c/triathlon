import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./packages/server/src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  const isProd = mode === "production";

  return {
    worker: {
      name: isProd ? "triathlon" : `triathlon-${mode}`,
      entrypoint,
      compatibility_date: "2026-12-01",
      compatibility_flags: ["nodejs_compat"],
      assets: {
        directory: "./packages/web/dist",
        not_found_handling: "single-page-application",
        binding: "ASSETS",
      },
      migrations: [
        {
          tag: "v1",
          new_sqlite_classes: ["SyncHub"],
        },
      ],
      bindings: {
        DB: bindings.d1({
          database_name: isProd ? "triathlon-db" : "triathlon-db-dev",
          database_id: process.env.CLOUDFLARE_D1_DATABASE_ID ?? "local-dev-db",
        }),
        SYNC_HUB: bindings.durableObject({
          class_name: "SyncHub",
        }),
        ENVIRONMENT: mode,
      },
    },
  };
});
