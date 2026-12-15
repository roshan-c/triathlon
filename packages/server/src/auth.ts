import { Schema } from "effect";

import type { Env } from "./env.ts";

export const SESSION_COOKIE_NAME = "tri_session";

export const OAUTH_STATE_COOKIE_NAME = "tri_oauth_state";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export type AuthMethod = "session" | "token" | "dev" | "anonymous";

export interface AuthContext {
  readonly authenticated: boolean;
  readonly login: string | null;
  readonly actor: string;
  readonly method: AuthMethod;
}

const SessionPayloadSchema = Schema.Struct({
  login: Schema.String,
  exp: Schema.Number,
});

export type SessionPayload = Schema.Schema.Type<typeof SessionPayloadSchema>;

export interface CookieOptions {
  readonly maxAgeSeconds: number;
  readonly path: string;
  readonly secure: boolean;
  readonly sameSite?: "Lax" | "Strict";
}

const encoder = new TextEncoder();

const decoder = new TextDecoder();

export const toHex = (bytes: Uint8Array): string => {
  let output = "";

  for (const byte of bytes) {
    output += byte.toString(16).padStart(2, "0");
  }

  return output;
};

const binaryFromBytes = (bytes: Uint8Array): string => {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return binary;
};

export const toBase64Url = (bytes: Uint8Array): string =>
  btoa(binaryFromBytes(bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export const fromBase64Url = (value: string): Uint8Array => {
  const paddingLength = (4 - (value.length % 4)) % 4;
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat(paddingLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
};

export const randomHex = (byteLength: number): string => {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);

  return toHex(bytes);
};

export const hashToken = async (token: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));

  return toHex(new Uint8Array(digest));
};

export const generateRawToken = async (): Promise<string> => `tri_${randomHex(24)}`;

const hmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export const signSession = async (
  login: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> => {
  const payload: SessionPayload = {
    login,
    exp: nowSeconds + ttlSeconds,
  };

  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));

  return `${encodedPayload}.${toBase64Url(new Uint8Array(signature))}`;
};

export const verifySession = async (
  cookieValue: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> => {
  const separatorIndex = cookieValue.indexOf(".");

  if (separatorIndex <= 0) {
    return null;
  }

  const encodedPayload = cookieValue.slice(0, separatorIndex);
  const encodedSignature = cookieValue.slice(separatorIndex + 1);

  if (encodedPayload.length === 0 || encodedSignature.length === 0) {
    return null;
  }

  try {
    const key = await hmacKey(secret);

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(encodedSignature),
      encoder.encode(encodedPayload),
    );

    if (!valid) {
      return null;
    }

    const decodedText = decoder.decode(fromBase64Url(encodedPayload));
    const payload = Schema.decodeUnknownSync(SessionPayloadSchema)(JSON.parse(decodedText));

    if (payload.exp <= nowSeconds) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
};

export const parseCookieHeader = (header: string | undefined, name: string): string | null => {
  if (header === undefined || header.length === 0) {
    return null;
  }

  const parts = header.split(";");

  for (const part of parts) {
    const separatorIndex = part.indexOf("=");

    if (separatorIndex === -1) {
      continue;
    }

    const key = part.slice(0, separatorIndex).trim();

    if (key !== name) {
      continue;
    }

    const rawValue = part.slice(separatorIndex + 1).trim();

    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return null;
};

export const buildCookieHeader = (name: string, value: string, options: CookieOptions): string => {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    "HttpOnly",
    `SameSite=${options.sameSite ?? "Lax"}`,
    `Max-Age=${options.maxAgeSeconds}`,
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
};

export const sessionCookieHeader = (
  value: string,
  secure: boolean,
  maxAgeSeconds: number = SESSION_TTL_SECONDS,
): string =>
  buildCookieHeader(SESSION_COOKIE_NAME, value, {
    maxAgeSeconds,
    path: "/",
    secure,
    sameSite: "Lax",
  });

export const clearSessionCookieHeader = (secure: boolean): string =>
  sessionCookieHeader("", secure, 0);

export const oauthStateCookieHeader = (
  value: string,
  secure: boolean,
  maxAgeSeconds: number = 600,
): string =>
  buildCookieHeader(OAUTH_STATE_COOKIE_NAME, value, {
    maxAgeSeconds,
    path: "/api/auth/github",
    secure,
    sameSite: "Lax",
  });

export const clearOAuthStateCookieHeader = (secure: boolean): string =>
  oauthStateCookieHeader("", secure, 0);

export const isDevBypass = (env: Env): boolean =>
  env.DEV_BYPASS_AUTH === "true" ||
  (env.ENVIRONMENT === "development" && !env.GITHUB_OAUTH_CLIENT_SECRET);

export const sessionSecretFor = (env: Env): string =>
  env.SESSION_SECRET ?? env.GITHUB_OAUTH_CLIENT_SECRET ?? "triathlon-development-session-secret";

export const devAuthContext = (env: Env): AuthContext => {
  const login = env.ALLOWED_GITHUB_LOGIN ?? "dev";

  return {
    authenticated: true,
    login,
    actor: login,
    method: "dev",
  };
};

export const anonymousAuthContext = (): AuthContext => ({
  authenticated: false,
  login: null,
  actor: "anonymous",
  method: "anonymous",
});

export const requiresAuthentication = (path: string): boolean => {
  if (path.startsWith("/api/auth/")) {
    return false;
  }

  return path.startsWith("/api/") || path === "/mcp";
};
