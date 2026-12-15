import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare()],
  publicDir: "../web/dist",
  server: {
    allowedHosts: true,
  },
});
