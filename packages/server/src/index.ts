import { app } from "./app.ts";

import type { Env } from "./env.ts";

export { SyncHub } from "./sync-hub.ts";

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
};
