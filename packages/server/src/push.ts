import type { InboxItem } from "@triathlon/protocol";

import type { Env } from "./env.ts";
import { fromBase64Url, toBase64Url } from "./auth.ts";

const encoder = new TextEncoder();

const PUSH_RECORD_SIZE = 4096;

const PUSH_TTL_SECONDS = 86_400;

const VAPID_TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;

export interface PushConfig {
  readonly enabled: boolean;
  readonly publicKey: string | null;
}

export interface PushSubscriptionRecord {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly user_agent: string;
  readonly created_at: string;
}

export interface PushSubscribeValues {
  readonly endpoint: string;
  readonly keys: {
    readonly p256dh: string;
    readonly auth: string;
  };
}

export interface PushMessage {
  readonly title: string;
  readonly body: string;
  readonly url: string;
}

export interface PushSendStats {
  readonly ok: boolean;
  readonly sent: number;
  readonly failed: number;
  readonly removed: number;
}

export const pushConfigForEnv = (env: Env): PushConfig => {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const enabled = publicKey.length > 0 && privateKey.length > 0;

  return { enabled, publicKey: enabled ? publicKey : null };
};

export const isPushEnabled = (env: Env): boolean => pushConfigForEnv(env).enabled;

export const listPushSubscriptions = async (db: D1Database): Promise<PushSubscriptionRecord[]> => {
  const result = await db
    .prepare(
      "SELECT id, endpoint, p256dh, auth, user_agent, created_at FROM push_subscriptions ORDER BY created_at ASC",
    )
    .all<PushSubscriptionRecord>();

  return result.results ?? [];
};

export const savePushSubscription = async (
  db: D1Database,
  input: PushSubscribeValues,
  userAgent: string,
): Promise<void> => {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  await db
    .prepare(
      "INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = excluded.created_at",
    )
    .bind(id, input.endpoint, input.keys.p256dh, input.keys.auth, userAgent, createdAt)
    .run();
};

export const deletePushSubscription = async (db: D1Database, endpoint: string): Promise<number> => {
  const result = await db
    .prepare("DELETE FROM push_subscriptions WHERE endpoint = ?")
    .bind(endpoint)
    .run();

  return result.meta.changes;
};

const deletePushSubscriptions = async (
  db: D1Database,
  endpoints: readonly string[],
): Promise<void> => {
  for (const endpoint of endpoints) {
    await deletePushSubscription(db, endpoint);
  }
};

const concatBytes = (parts: readonly Uint8Array[]): Uint8Array => {
  let totalLength = 0;

  for (const part of parts) {
    totalLength += part.length;
  }

  const output = new Uint8Array(new ArrayBuffer(totalLength));
  let offset = 0;

  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }

  return output;
};

const hmacKeyFor = (raw: Uint8Array): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

const hmacSha256 = async (keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> => {
  const key = await hmacKeyFor(keyBytes);
  const signature = await crypto.subtle.sign("HMAC", key, data);

  return new Uint8Array(signature);
};

const hkdfExtract = (salt: Uint8Array, ikm: Uint8Array): Promise<Uint8Array> =>
  hmacSha256(salt, ikm);

const hkdfExpand = async (
  prk: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> => {
  const key = await hmacKeyFor(prk);
  const output = new Uint8Array(new ArrayBuffer(length));
  let previous = new Uint8Array(0);
  let counter = 1;
  let written = 0;

  while (written < length) {
    const input = concatBytes([previous, info, new Uint8Array([counter])]);
    const block = new Uint8Array(await crypto.subtle.sign("HMAC", key, input));
    const remaining = length - written;
    const slice = block.length > remaining ? block.subarray(0, remaining) : block;

    output.set(slice, written);
    written += slice.length;
    previous = block;
    counter += 1;
  }

  return output;
};

const encryptPushPayload = async (
  payloadText: string,
  p256dh: string,
  authSecret: string,
): Promise<Uint8Array> => {
  const userAgentPublic = fromBase64Url(p256dh);
  const auth = fromBase64Url(authSecret);

  if (userAgentPublic.length !== 65 || auth.length < 16) {
    throw new Error("Invalid push subscription keys");
  }

  const generated = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);

  // SAFETY: generateKey with ECDH always returns a CryptoKeyPair.
  const keyPair = generated as CryptoKeyPair;
  const exportedPublic = await crypto.subtle.exportKey("raw", keyPair.publicKey);

  if (!(exportedPublic instanceof ArrayBuffer)) {
    throw new Error("Failed to export ephemeral push key");
  }

  const applicationServerPublic = new Uint8Array(exportedPublic);

  const userAgentKey = await crypto.subtle.importKey(
    "raw",
    userAgentPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const ecdhParams = { name: "ECDH", public: userAgentKey };
  const sharedBits = await crypto.subtle.deriveBits(ecdhParams, keyPair.privateKey, 256);

  const sharedSecret = new Uint8Array(sharedBits);
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));

  const keyInfo = concatBytes([
    encoder.encode("WebPush: info\u0000"),
    userAgentPublic,
    applicationServerPublic,
  ]);

  const prkKey = await hkdfExtract(auth, sharedSecret);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const prk = await hkdfExtract(salt, ikm);

  const contentEncryptionKey = await hkdfExpand(
    prk,
    encoder.encode("Content-Encoding: aes128gcm\u0000"),
    16,
  );

  const nonce = await hkdfExpand(prk, encoder.encode("Content-Encoding: nonce\u0000"), 12);
  const plaintext = concatBytes([encoder.encode(payloadText), new Uint8Array([0x02])]);

  const aesKey = await crypto.subtle.importKey(
    "raw",
    contentEncryptionKey,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext),
  );

  const header = new Uint8Array(new ArrayBuffer(16 + 4 + 1 + applicationServerPublic.length));

  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, PUSH_RECORD_SIZE, false);
  header[20] = applicationServerPublic.length;
  header.set(applicationServerPublic, 21);

  return concatBytes([header, ciphertext]);
};

const vapidAuthorization = async (
  env: Env,
  endpoint: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> => {
  const publicKeyText = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKeyText = env.VAPID_PRIVATE_KEY?.trim() ?? "";

  if (publicKeyText.length === 0 || privateKeyText.length === 0) {
    throw new Error("VAPID keys are not configured");
  }

  const publicKey = fromBase64Url(publicKeyText);
  const privateKey = fromBase64Url(privateKeyText);

  if (publicKey.length !== 65 || privateKey.length !== 32) {
    throw new Error("Invalid VAPID key format");
  }

  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(publicKey.slice(1, 33)),
      y: toBase64Url(publicKey.slice(33, 65)),
      d: toBase64Url(privateKey),
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const subject = env.VAPID_SUBJECT?.trim() ?? "mailto:admin@triathlon.local";
  const header = toBase64Url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));

  const claims = toBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: nowSeconds + VAPID_TOKEN_LIFETIME_SECONDS,
        sub: subject,
      }),
    ),
  );

  const signingInput = `${header}.${claims}`;

  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(signingInput),
  );

  const token = `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
  const serverKey = toBase64Url(publicKey);

  return `vapid t=${token}, k=${serverKey}`;
};

const deliverPushMessage = async (
  env: Env,
  subscription: PushSubscriptionRecord,
  message: PushMessage,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<Response> => {
  const encrypted = await encryptPushPayload(
    JSON.stringify(message),
    subscription.p256dh,
    subscription.auth,
  );

  const authorization = await vapidAuthorization(env, subscription.endpoint, nowSeconds);

  return fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: String(PUSH_TTL_SECONDS),
      Urgency: "normal",
      Authorization: authorization,
    },
    body: encrypted,
  });
};

export const sendPushNotification = async (
  env: Env,
  message: PushMessage,
  nowSeconds?: number,
): Promise<PushSendStats> => {
  if (!isPushEnabled(env)) {
    return { ok: true, sent: 0, failed: 0, removed: 0 };
  }

  const subscriptions = await listPushSubscriptions(env.DB);
  const expiredEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;

  for (const subscription of subscriptions) {
    try {
      const response = await deliverPushMessage(env, subscription, message, nowSeconds);

      if (response.status === 404 || response.status === 410) {
        expiredEndpoints.push(subscription.endpoint);
        failed += 1;
      } else if (response.ok) {
        sent += 1;
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
    }
  }

  if (expiredEndpoints.length > 0) {
    await deletePushSubscriptions(env.DB, expiredEndpoints);
  }

  return { ok: true, sent, failed, removed: expiredEndpoints.length };
};

export const sendInboxPushNotification = async (
  env: Env,
  item: InboxItem,
): Promise<PushSendStats> => {
  if (!isPushEnabled(env)) {
    return { ok: true, sent: 0, failed: 0, removed: 0 };
  }

  const body = item.body.trim().length > 0 ? item.body : `New ${item.kind} activity`;

  return sendPushNotification(env, {
    title: item.title,
    body,
    url: "/?view=inbox",
  });
};

export const sendTestPushNotification = async (
  env: Env,
  nowSeconds?: number,
): Promise<PushSendStats> =>
  sendPushNotification(
    env,
    {
      title: "Triathlon test notification",
      body: "Push notifications are working.",
      url: "/",
    },
    nowSeconds,
  );
