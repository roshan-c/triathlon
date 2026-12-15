import { Schema } from "effect";

import { WsDeltaMessage } from "@triathlon/protocol";

import type { Env } from "./env.ts";

const jsonResponse = (body: string, status: number): Response =>
  new Response(body, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export const publishDelta = async (env: Env, message: WsDeltaMessage): Promise<void> => {
  if (!env.SYNC_HUB) {
    return;
  }

  try {
    const id = env.SYNC_HUB.idFromName("global");
    const stub = env.SYNC_HUB.get(id);
    await stub.fetch("https://sync-hub/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
    });
  } catch {
    // Broadcast is best-effort; persistent events remain available through /api/sync.
  }
};

export class SyncHub {
  private readonly ctx: DurableObjectState;
  readonly env: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && (url.pathname === "/connect" || url.pathname === "/api/ws")) {
      return this.handleConnect(request);
    }

    if (request.method === "POST" && url.pathname === "/broadcast") {
      return this.handleBroadcast(request);
    }

    return jsonResponse(JSON.stringify({ error: "Not found" }), 404);
  }

  private handleConnect(request: Request): Response {
    const upgradeHeader = request.headers.get("Upgrade");

    if (upgradeHeader === null || upgradeHeader.toLowerCase() !== "websocket") {
      return jsonResponse(JSON.stringify({ error: "Expected WebSocket upgrade" }), 426);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  private async handleBroadcast(request: Request): Promise<Response> {
    try {
      const body = await request.text();
      const message = Schema.decodeUnknownSync(WsDeltaMessage)(JSON.parse(body));
      const sockets = this.ctx.getWebSockets();
      const serialized = JSON.stringify(message);
      let delivered = 0;

      for (const socket of sockets) {
        try {
          socket.send(serialized);
          delivered += 1;
        } catch {
          // Ignore sockets that closed between lookup and send.
        }
      }

      return jsonResponse(JSON.stringify({ ok: true, delivered }), 200);
    } catch {
      return jsonResponse(JSON.stringify({ error: "Invalid broadcast payload" }), 400);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message instanceof ArrayBuffer) {
      return;
    }

    if (message.trim() === "ping" || message.trim() === "pong") {
      ws.send(JSON.stringify({ type: "pong" }));

      return;
    }

    try {
      const decoded = Schema.decodeUnknownSync(WsDeltaMessage)(JSON.parse(message));

      if (decoded.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
    } catch {
      // Ignore unknown client frames.
    }
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    wasClean: boolean,
  ): Promise<void> {
    let closeReason = reason;

    if (closeReason.length === 0) {
      closeReason = wasClean ? "Closed cleanly" : "Closed";
    }

    try {
      ws.close(code, closeReason);
    } catch {
      // Socket is already closed.
    }
  }

  async webSocketError(ws: WebSocket, cause: unknown): Promise<void> {
    try {
      ws.close(1011, cause instanceof Error ? cause.message : "WebSocket error");
    } catch {
      // Socket is already closed.
    }
  }
}
