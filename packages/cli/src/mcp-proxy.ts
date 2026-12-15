import { createInterface } from "node:readline";

import { Effect, Option, Schema } from "effect";

export class McpProxyError extends Schema.TaggedError<McpProxyError>()("McpProxyError", {
  message: Schema.String,
}) {}

const JsonRpcIdSchema = Schema.Union([Schema.String, Schema.Number, Schema.Null]);

const JsonRpcRequestMetaSchema = Schema.Struct({
  id: Schema.optionalKey(JsonRpcIdSchema),
});

const JsonRpcRequestMetaJsonSchema = Schema.fromJsonString(JsonRpcRequestMetaSchema);

function requestIdForLine(line: string): string | number | null {
  const decoded = Schema.decodeUnknownOption(JsonRpcRequestMetaJsonSchema)(line);

  if (Option.isSome(decoded)) {
    return decoded.value.id ?? null;
  }

  return null;
}

function errorLineFor(line: string, code: number, message: string): string {
  const id = requestIdForLine(line);

  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
}

function compactJsonLine(text: string): string {
  try {
    const serialized = JSON.stringify(JSON.parse(text));

    if (serialized !== undefined) {
      return serialized;
    }

    return text.trim();
  } catch {
    return text.trim();
  }
}

function parseEventStream(text: string): string[] {
  const payloads: string[] = [];
  let dataLines: string[] = [];

  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trimEnd();

    if (line.length === 0) {
      if (dataLines.length > 0) {
        payloads.push(dataLines.join("\n"));
        dataLines = [];
      }

      continue;
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length > 0) {
    payloads.push(dataLines.join("\n"));
  }

  return payloads;
}

function normalizeResponseLines(text: string, contentType: string | null): string[] {
  const trimmed = text.trim();

  if (trimmed.length === 0) {
    return [];
  }

  if (contentType !== null && contentType.includes("text/event-stream")) {
    const payloads = parseEventStream(trimmed);
    const lines: string[] = [];

    for (const payload of payloads) {
      lines.push(compactJsonLine(payload));
    }

    return lines;
  }

  return [compactJsonLine(trimmed)];
}

async function runProxyLoop(endpoint: string, token: string): Promise<void> {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let sessionId: string | undefined;

  try {
    for await (const rawLine of input) {
      const line = rawLine.trim();

      if (line.length === 0) {
        continue;
      }

      const headers = new Headers({
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      });

      if (sessionId !== undefined) {
        headers.set("Mcp-Session-Id", sessionId);
      }

      let response: Response;

      try {
        response = await fetch(endpoint, { method: "POST", headers, body: line });
      } catch (cause) {
        process.stdout.write(
          `${errorLineFor(line, -32000, `Transport error: ${String(cause)}`)}\n`,
        );

        continue;
      }

      const nextSessionId = response.headers.get("mcp-session-id");

      if (nextSessionId !== null && nextSessionId.length > 0) {
        sessionId = nextSessionId;
      }

      const text = await response.text();
      const contentType = response.headers.get("content-type");
      const payloads = normalizeResponseLines(text, contentType);

      if (payloads.length > 0) {
        for (const payload of payloads) {
          process.stdout.write(`${payload}\n`);
        }
      } else if (!response.ok) {
        process.stdout.write(`${errorLineFor(line, -32000, `HTTP ${response.status}`)}\n`);
      }
    }
  } finally {
    input.close();
  }
}

export function runMcpProxy(serverUrl: string, token: string): Effect.Effect<void, McpProxyError> {
  const endpoint = `${serverUrl.replace(/\/+$/u, "")}/mcp`;

  return Effect.tryPromise({
    try: () => runProxyLoop(endpoint, token),
    catch: (cause) =>
      new McpProxyError({
        message: `MCP proxy failed: ${String(cause)}`,
      }),
  });
}
