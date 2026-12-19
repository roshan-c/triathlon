import { Effect, Schema } from "effect";
import { Hono } from "hono";
import type { Context } from "hono";

import {
  ConflictError,
  CreateCycleInput,
  CreateDocumentInput,
  CreateIssueInput,
  CreateIssueRelationInput,
  CreateProjectInput,
  CreateTokenInput,
  GitHubApiError,
  IssueStatus,
  LinkDocumentIssueInput,
  MergePrInput,
  NotFoundError,
  PrState,
  PushSubscribeInput,
  PushUnsubscribeInput,
  RolloverCycleInput,
  StorageError,
  SubmitPrReviewInput,
  TriPushRequest,
  UnauthorizedError,
  UpdateCycleInput,
  UpdateDocumentInput,
  UpdateIssueInput,
  UpdateProjectInput,
  ValidationError,
} from "@triathlon/protocol";

import type {
  DocumentFormat,
  EntityType,
  InboxItem,
  Issue,
  Project,
  PullRequest,
} from "@triathlon/protocol";
import type { Env } from "./env.ts";

import {
  anonymousAuthContext,
  clearOAuthStateCookieHeader,
  devAuthContext,
  clearSessionCookieHeader,
  hashToken,
  isDevBypass,
  OAUTH_STATE_COOKIE_NAME,
  oauthStateCookieHeader,
  parseCookieHeader,
  randomHex,
  requiresAuthentication,
  SESSION_COOKIE_NAME,
  sessionCookieHeader,
  sessionSecretFor,
  signSession,
  verifySession,
} from "./auth.ts";
import type { AuthContext } from "./auth.ts";
import { gitHubAppForEnv, processGitHubWebhook, verifyWebhookSignature } from "./github.ts";
import { handleMcpRequest } from "./mcp.ts";
import {
  deletePushSubscription,
  pushConfigForEnv,
  savePushSubscription,
  sendInboxPushNotification,
  sendTestPushNotification,
} from "./push.ts";
import type { PushSendStats } from "./push.ts";
import type { MutationResult, RepoError, TriRepoService } from "./repo.ts";
import { triRepoForDb } from "./repo.ts";
import { publishDelta } from "./sync-hub.ts";

export interface AppVariables {
  auth: AuthContext;
}

export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

const CommentBodyInput = Schema.Struct({
  author: Schema.optionalKey(Schema.String),
  bodyMd: Schema.String,
});

const GitHubOAuthTokenSchema = Schema.Struct({
  access_token: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  error_description: Schema.optionalKey(Schema.String),
});

const GitHubUserSchema = Schema.Struct({
  login: Schema.String,
});

const runEffect = <A, E>(effect: Effect.Effect<A, E>): Promise<A> => Effect.runPromise(effect);

type AppRequestSchema =
  | typeof CreateTokenInput
  | typeof TriPushRequest
  | typeof CreateProjectInput
  | typeof UpdateProjectInput
  | typeof CreateIssueInput
  | typeof UpdateIssueInput
  | typeof CommentBodyInput
  | typeof CreateCycleInput
  | typeof UpdateCycleInput
  | typeof RolloverCycleInput
  | typeof CreateIssueRelationInput
  | typeof CreateDocumentInput
  | typeof PushSubscribeInput
  | typeof PushUnsubscribeInput
  | typeof LinkDocumentIssueInput
  | typeof UpdateDocumentInput
  | typeof SubmitPrReviewInput
  | typeof MergePrInput;

const decodeJson = <S extends AppRequestSchema>(text: string, schema: S): S["Type"] => {
  try {
    return Schema.decodeUnknownSync(schema)(JSON.parse(text));
  } catch {
    throw new ValidationError({ message: "Invalid JSON request body" });
  }
};

const decodePrState = (value: string): PrState => {
  try {
    return Schema.decodeUnknownSync(PrState)(value);
  } catch {
    throw new ValidationError({ message: `Invalid pull request state: ${value}`, field: "state" });
  }
};

const decodeIssueStatus = (value: string): IssueStatus => {
  try {
    return Schema.decodeUnknownSync(IssueStatus)(value);
  } catch {
    throw new ValidationError({ message: `Invalid issue status: ${value}`, field: "status" });
  }
};

const MAX_DOCUMENT_UPLOAD_BYTES = 50 * 1024 * 1024;

const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const IMAGE_ATTACHMENT_EXTENSIONS = new Map<string, string>([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["image/avif", "avif"],
]);

const ATTACHMENT_ID_PATTERN = /^[a-zA-Z0-9._-]+$/u;

const normalizeImageContentType = (value: string): string => {
  const [base] = value.toLowerCase().split(";");

  return base?.trim() ?? "";
};

const contentTypeForFormat = (format: DocumentFormat): string => {
  if (format === "html") return "text/html; charset=utf-8";

  if (format === "mhtml") return "multipart/related";

  return "text/markdown; charset=utf-8";
};

const extensionForFormat = (format: DocumentFormat): string => {
  if (format === "html") return "html";

  if (format === "mhtml") return "mhtml";

  return "md";
};

const detectDocumentFormat = (
  filename: string,
  mimeType: string,
  headText: string,
): DocumentFormat => {
  const lowerName = filename.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  if (
    lowerName.endsWith(".mhtml") ||
    lowerName.endsWith(".mht") ||
    lowerMime.includes("multipart/related") ||
    lowerMime.includes("message/rfc822")
  ) {
    return "mhtml";
  }

  if (
    lowerName.endsWith(".html") ||
    lowerName.endsWith(".htm") ||
    lowerMime.includes("text/html")
  ) {
    return "html";
  }

  if (
    lowerName.endsWith(".md") ||
    lowerName.endsWith(".markdown") ||
    lowerMime.includes("text/markdown")
  ) {
    return "markdown";
  }

  if (/content-type:\s*multipart\/related/iu.test(headText)) {
    return "mhtml";
  }

  if (/^\s*(?:<!doctype\s+html|<html\b)/iu.test(headText)) {
    return "html";
  }

  return "markdown";
};

const titleFromFilename = (filename: string): string => {
  const withoutExt = filename.replace(/\.[^./\\]+$/u, "");
  const cleaned = withoutExt.replaceAll(/[-_]+/gu, " ").trim();

  return cleaned.length > 0 ? cleaned : "Untitled document";
};

const extractDocumentTitle = (
  filename: string,
  format: DocumentFormat,
  headText: string,
): string => {
  if (format === "html") {
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/iu.exec(headText);
    const extracted = titleMatch?.[1]?.replaceAll(/\s+/gu, " ").trim();

    if (extracted !== undefined && extracted.length > 0) {
      return extracted;
    }
  } else if (format === "mhtml") {
    const subjectMatch = /^Subject:\s*(.+)$/imu.exec(headText);
    const subject = subjectMatch?.[1]?.trim();

    if (subject !== undefined && subject.length > 0 && !subject.startsWith("=?")) {
      return subject;
    }

    const titleMatch = /<title[^>]*>([^<]+)<\/title>/iu.exec(headText);
    const extracted = titleMatch?.[1]?.replaceAll(/\s+/gu, " ").trim();

    if (extracted !== undefined && extracted.length > 0) {
      return extracted;
    }
  }

  return titleFromFilename(filename);
};

const readFormString = (formData: FormData, key: string): string | undefined => {
  const entry = formData.get(key);

  if (entry === null || entry instanceof File) {
    return undefined;
  }

  const trimmed = entry.trim();

  return trimmed.length > 0 ? trimmed : undefined;
};

const deleteR2Keys = async (env: Env, keys: ReadonlyArray<string>): Promise<void> => {
  if (env.DOCS_BUCKET === undefined || keys.length === 0) {
    return;
  }

  try {
    await env.DOCS_BUCKET.delete([...keys]);
  } catch {
    // Best-effort cleanup of R2 objects after D1 deletion.
  }
};

const isProduction = (env: Env): boolean => env.ENVIRONMENT === "production";

const broadcastMutation = async <A>(
  env: Env,
  result: MutationResult<A>,
  entityType: EntityType,
  entityId: string,
  action: string,
): Promise<void> => {
  if (result.seq <= 0) {
    return;
  }

  await publishDelta(env, {
    type: "delta",
    seq: result.seq,
    projectId: result.projectId,
    entityType,
    entityId,
    action,
  });
};

const syncIssueOutbound = async (env: Env, repo: TriRepoService, issue: Issue): Promise<void> => {
  if (!issue.githubSyncEnabled) {
    return;
  }

  try {
    const project = await runEffect(repo.getProject(issue.projectId));

    if (project.githubRepo === null || project.githubInstallationId === null) {
      return;
    }

    const github = gitHubAppForEnv(env);

    if (issue.githubIssueNumber === null) {
      const created = await runEffect(
        github.createIssue(project, {
          title: issue.title,
          body: issue.bodyMd,
          labels: issue.labels,
        }),
      );

      await runEffect(repo.updateIssue(issue.id, { githubIssueNumber: created.number }, "github"));
    } else {
      await runEffect(github.updateIssue(project, issue.githubIssueNumber, issue));
    }
  } catch {
    // Outbound sync is best-effort; local changes still persist.
  }
};

const syncCommentOutbound = async (
  env: Env,
  repo: TriRepoService,
  issue: Issue,
  bodyMd: string,
): Promise<void> => {
  if (!issue.githubSyncEnabled || issue.githubIssueNumber === null) {
    return;
  }

  try {
    const project = await runEffect(repo.getProject(issue.projectId));

    if (project.githubRepo === null || project.githubInstallationId === null) {
      return;
    }

    const github = gitHubAppForEnv(env);

    await runEffect(github.createComment(project, issue.githubIssueNumber, bodyMd));
  } catch {
    // Outbound sync is best-effort.
  }
};

const loadPrWithProject = (
  repo: TriRepoService,
  idOrNumber: string,
): Effect.Effect<{ readonly pr: PullRequest; readonly project: Project }, RepoError> =>
  Effect.gen(function* () {
    const pr = yield* repo.getPullRequest(idOrNumber);
    const project = yield* repo.getProject(pr.projectId);

    return { pr, project };
  });

const reviewStateForEvent = (event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT") => {
  if (event === "APPROVE") {
    return "approved";
  }

  if (event === "REQUEST_CHANGES") {
    return "changes_requested";
  }

  return "commented";
};

const decodePushUnsubscribe = async (c: Context<AppEnv>): Promise<PushUnsubscribeInput> => {
  const text = (await c.req.text()).trim();

  if (text.length > 0) {
    return decodeJson(text, PushUnsubscribeInput);
  }

  const queryEndpoint = c.req.query("endpoint");

  if (queryEndpoint !== undefined && queryEndpoint.length > 0) {
    return { endpoint: queryEndpoint };
  }

  throw new ValidationError({
    message: "Push subscription endpoint is required",
    field: "endpoint",
  });
};

const pushInBackground = (c: Context<AppEnv>, task: Promise<PushSendStats>): void => {
  const settled = task.catch(() => undefined);

  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    // Test requests do not always provide an ExecutionContext; fire-and-forget is enough.
    void settled;
  }
};

export const createApp = () => {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const env = c.env;
    const auth = isDevBypass(env) ? devAuthContext(env) : await authenticateRequest(c.req.raw, env);
    c.set("auth", auth);

    if (c.req.method !== "OPTIONS" && requiresAuthentication(c.req.path) && !auth.authenticated) {
      return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    }

    await next();
  });

  app.onError((err, c) => {
    if (err instanceof NotFoundError) {
      return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    }

    if (err instanceof ConflictError) {
      return c.json({ error: err.message, code: "CONFLICT" }, 409);
    }

    if (err instanceof ValidationError) {
      return c.json({ error: err.message, code: "VALIDATION_ERROR" }, 400);
    }

    if (err instanceof UnauthorizedError) {
      return c.json({ error: err.message, code: "UNAUTHORIZED" }, 401);
    }

    if (err instanceof GitHubApiError) {
      return c.json({ error: err.message, code: "GITHUB_API_ERROR" }, 502);
    }

    if (err instanceof StorageError) {
      return c.json({ error: err.message, code: "STORAGE_ERROR" }, 500);
    }

    return c.json({ error: err.message, code: "INTERNAL_ERROR" }, 500);
  });

  app.get("/rune/triathlon_web_bg.wasm", async (c) => {
    if (c.env.DOCS_BUCKET === undefined) {
      return c.json({ error: "R2 storage is not configured", code: "STORAGE_UNAVAILABLE" }, 503);
    }

    const object = await c.env.DOCS_BUCKET.get("web-rune/triathlon_web_bg.wasm");

    if (object === null) {
      return c.json({ error: "Rune WASM bundle not found", code: "NOT_FOUND" }, 404);
    }

    const headers = new Headers();
    const versioned = c.req.query("v") !== undefined;

    headers.set("Content-Type", "application/wasm");
    headers.set("Content-Length", String(object.size));
    headers.set("ETag", object.httpEtag);
    headers.set(
      "Cache-Control",
      versioned ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate",
    );

    return new Response(object.body, { status: 200, headers });
  });

  app.get("/api/auth/github/start", (c) => c.redirect("/api/auth/github/login", 302));

  app.get("/api/auth/me", (c) => {
    const auth = c.get("auth");

    return c.json({ authenticated: auth.authenticated, login: auth.login });
  });

  app.get("/api/auth/github/login", (c) => {
    const env = c.env;
    const clientId = env.GITHUB_OAUTH_CLIENT_ID;
    const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET;

    if (clientId === undefined || clientSecret === undefined) {
      return c.json({ error: "GitHub OAuth is not configured", code: "OAUTH_NOT_CONFIGURED" }, 503);
    }

    const state = randomHex(16);
    const requestUrl = new URL(c.req.url);
    const forwardedHost = c.req.header("x-forwarded-host");
    const forwardedProto = c.req.header("x-forwarded-proto");

    const origin =
      forwardedHost !== undefined && forwardedHost.length > 0
        ? `${forwardedProto ?? requestUrl.protocol.replace(":", "")}://${forwardedHost}`
        : requestUrl.origin;

    const redirectUri = `${origin}/api/auth/github/callback`;

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "read:user user:email",
      state,
    });

    const headers = new Headers();

    headers.set("Location", `https://github.com/login/oauth/authorize?${params.toString()}`);
    headers.append("Set-Cookie", oauthStateCookieHeader(state, isProduction(env)));

    return new Response(null, { status: 302, headers });
  });

  app.get("/api/auth/github/callback", async (c) => {
    const env = c.env;
    const code = c.req.query("code");
    const state = c.req.query("state");
    const cookieState = parseCookieHeader(c.req.header("cookie"), OAUTH_STATE_COOKIE_NAME);

    if (
      code === undefined ||
      code.length === 0 ||
      state === undefined ||
      state.length === 0 ||
      cookieState === null ||
      cookieState !== state
    ) {
      return c.json(
        { error: "Invalid OAuth state or missing code", code: "OAUTH_STATE_INVALID" },
        400,
      );
    }

    const clientId = env.GITHUB_OAUTH_CLIENT_ID;
    const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET;

    if (clientId === undefined || clientSecret === undefined) {
      return c.json({ error: "GitHub OAuth is not configured", code: "OAUTH_NOT_CONFIGURED" }, 503);
    }

    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
      }),
    });

    if (!tokenResponse.ok) {
      return c.json({ error: "GitHub OAuth token exchange failed" }, 502);
    }

    let accessToken: string | undefined;

    try {
      const tokenPayload = Schema.decodeUnknownSync(GitHubOAuthTokenSchema)(
        await tokenResponse.json(),
      );

      accessToken = tokenPayload.access_token;
    } catch {
      return c.json({ error: "Invalid GitHub OAuth token response" }, 502);
    }

    if (accessToken === undefined) {
      return c.json({ error: "GitHub OAuth did not return an access token" }, 401);
    }

    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "triathlon-server",
      },
    });

    if (!userResponse.ok) {
      return c.json({ error: "Failed to load GitHub user" }, 502);
    }

    let login: string;

    try {
      const user = Schema.decodeUnknownSync(GitHubUserSchema)(await userResponse.json());

      login = user.login;
    } catch {
      return c.json({ error: "Invalid GitHub user response" }, 502);
    }

    const allowedLogin = env.ALLOWED_GITHUB_LOGIN;

    if (
      allowedLogin === undefined ||
      allowedLogin.trim().length === 0 ||
      login.toLowerCase() !== allowedLogin.trim().toLowerCase()
    ) {
      return c.json(
        {
          error: "GitHub account is not allowed to access this Triathlon instance",
          code: "FORBIDDEN",
        },
        403,
      );
    }

    const session = await signSession(login, sessionSecretFor(env));
    const headers = new Headers();

    headers.set("Location", "/");
    headers.append("Set-Cookie", sessionCookieHeader(session, isProduction(env)));
    headers.append("Set-Cookie", clearOAuthStateCookieHeader(isProduction(env)));

    return new Response(null, { status: 302, headers });
  });

  app.post("/api/auth/logout", (c) => {
    const response = c.json({ ok: true });

    response.headers.append("Set-Cookie", clearSessionCookieHeader(isProduction(c.env)));

    return response;
  });

  app.get("/api/tokens", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const tokens = await runEffect(repo.listTokens());

    return c.json(tokens);
  });

  app.post("/api/tokens", async (c) => {
    const input = decodeJson(await c.req.text(), CreateTokenInput);
    const repo = triRepoForDb(c.env.DB);
    const response = await runEffect(repo.createToken(input.name));

    return c.json(response, 201);
  });

  app.delete("/api/tokens/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);

    await runEffect(repo.revokeToken(c.req.param("id")));

    return c.json({ ok: true });
  });

  app.get("/api/sync", async (c) => {
    const sinceRaw = c.req.query("since") ?? "0";
    const sinceNumber = Number(sinceRaw);
    const sinceSeq = Number.isFinite(sinceNumber) && sinceNumber > 0 ? Math.floor(sinceNumber) : 0;
    const projectId = c.req.query("projectId");
    const repo = triRepoForDb(c.env.DB);
    const response = await runEffect(repo.getSyncSince(sinceSeq, projectId));

    return c.json(response);
  });

  app.post("/api/push", async (c) => {
    const forceQuery = c.req.query("force");
    const force = forceQuery === "true" || forceQuery === "1";
    const request = decodeJson(await c.req.text(), TriPushRequest);
    const repo = triRepoForDb(c.env.DB);

    const response = await runEffect(repo.applyTriPush(request, c.get("auth").actor, force));

    if (response.seq > 0) {
      await publishDelta(c.env, {
        type: "delta",
        seq: response.seq,
        projectId: request.projectId,
        entityType: "project",
        entityId: request.projectId,
        action: "pushed",
      });
    }

    return c.json(response);
  });

  app.get("/api/ws", (c) => {
    const id = c.env.SYNC_HUB.idFromName("global");
    const stub = c.env.SYNC_HUB.get(id);

    return stub.fetch(c.req.raw);
  });

  app.get("/api/push/config", (c) => c.json(pushConfigForEnv(c.env)));

  app.post("/api/push/subscribe", async (c) => {
    const input = decodeJson(await c.req.text(), PushSubscribeInput);
    const endpoint = input.endpoint.trim();
    const p256dh = input.keys.p256dh.trim();
    const auth = input.keys.auth.trim();

    if (endpoint.length === 0 || p256dh.length === 0 || auth.length === 0) {
      throw new ValidationError({
        message: "Push subscription endpoint and keys are required",
        field: "endpoint",
      });
    }

    await savePushSubscription(
      c.env.DB,
      { endpoint, keys: { p256dh, auth } },
      c.req.header("user-agent") ?? "",
    );

    return c.json({ ok: true });
  });

  app.delete("/api/push/subscribe", async (c) => {
    const input = await decodePushUnsubscribe(c);

    await deletePushSubscription(c.env.DB, input.endpoint);

    return c.json({ ok: true });
  });

  app.post("/api/push/unsubscribe", async (c) => {
    const input = await decodePushUnsubscribe(c);

    await deletePushSubscription(c.env.DB, input.endpoint);

    return c.json({ ok: true });
  });

  app.delete("/api/push/unsubscribe", async (c) => {
    const input = await decodePushUnsubscribe(c);

    await deletePushSubscription(c.env.DB, input.endpoint);

    return c.json({ ok: true });
  });

  app.post("/api/push/test", async (c) => {
    const stats = await sendTestPushNotification(c.env);

    return c.json(stats);
  });

  app.get("/api/projects", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const projects = await runEffect(repo.listProjects());

    return c.json(projects);
  });

  app.post("/api/projects", async (c) => {
    const input = decodeJson(await c.req.text(), CreateProjectInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.createProject(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "project", result.value.id, "created");

    return c.json(result.value, 201);
  });

  app.patch("/api/projects/:id", async (c) => {
    const input = decodeJson(await c.req.text(), UpdateProjectInput);
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(
      repo.updateProject(c.req.param("id"), input, c.get("auth").actor),
    );

    await broadcastMutation(c.env, result, "project", result.value.id, "updated");

    return c.json(result.value);
  });

  app.delete("/api/projects/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const projectId = c.req.param("id");
    const blobKeys = await runEffect(repo.listProjectDocumentBlobKeys(projectId));
    const result = await runEffect(repo.deleteProject(projectId, c.get("auth").actor));

    await deleteR2Keys(c.env, blobKeys);
    await broadcastMutation(c.env, result, "project", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.get("/api/issues", async (c) => {
    const statusRaw = c.req.query("status");
    const parentRaw = c.req.query("parentId");
    const cycleRaw = c.req.query("cycleId");

    const status =
      statusRaw === undefined || statusRaw.length === 0 ? undefined : decodeIssueStatus(statusRaw);

    let parentId: string | null | undefined;

    if (parentRaw === undefined) {
      parentId = undefined;
    } else if (parentRaw === "" || parentRaw === "root" || parentRaw === "null") {
      parentId = null;
    } else {
      parentId = parentRaw;
    }

    let cycleId: string | null | undefined;

    if (cycleRaw === undefined) {
      cycleId = undefined;
    } else if (cycleRaw === "" || cycleRaw === "none" || cycleRaw === "null") {
      cycleId = null;
    } else {
      cycleId = cycleRaw;
    }

    const repo = triRepoForDb(c.env.DB);

    const issues = await runEffect(
      repo.listIssues({ projectId: c.req.query("projectId"), status, parentId, cycleId }),
    );

    return c.json(issues);
  });

  app.post("/api/issues", async (c) => {
    const input = decodeJson(await c.req.text(), CreateIssueInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.createIssue(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "issue", result.value.id, "created");
    await syncIssueOutbound(c.env, repo, result.value);

    return c.json(result.value, 201);
  });

  app.get("/api/issues/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const detail = await runEffect(repo.getIssue(c.req.param("id")));

    return c.json(detail);
  });

  app.patch("/api/issues/:id", async (c) => {
    const input = decodeJson(await c.req.text(), UpdateIssueInput);
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(repo.updateIssue(c.req.param("id"), input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "issue", result.value.id, "updated");
    await syncIssueOutbound(c.env, repo, result.value);

    return c.json(result.value);
  });

  app.delete("/api/issues/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.deleteIssue(c.req.param("id"), c.get("auth").actor));

    await broadcastMutation(c.env, result, "issue", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.post("/api/issues/:id/comments", async (c) => {
    const body = decodeJson(await c.req.text(), CommentBodyInput);
    const issueId = c.req.param("id");
    const repo = triRepoForDb(c.env.DB);
    const issue = await runEffect(repo.getIssueEntity(issueId));

    const result = await runEffect(
      repo.addComment(
        {
          issueId: issue.id,
          author: body.author,
          bodyMd: body.bodyMd,
        },
        c.get("auth").actor,
      ),
    );

    await broadcastMutation(c.env, result, "comment", result.value.id, "created");
    await syncCommentOutbound(c.env, repo, issue, body.bodyMd);

    return c.json(result.value, 201);
  });

  app.get("/api/cycles", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const cycles = await runEffect(repo.listCycles({ projectId: c.req.query("projectId") }));

    return c.json(cycles);
  });

  app.post("/api/cycles", async (c) => {
    const input = decodeJson(await c.req.text(), CreateCycleInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.createCycle(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "cycle", result.value.id, "created");

    return c.json(result.value, 201);
  });

  app.patch("/api/cycles/:id", async (c) => {
    const input = decodeJson(await c.req.text(), UpdateCycleInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.updateCycle(c.req.param("id"), input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "cycle", result.value.id, "updated");

    return c.json(result.value);
  });

  app.delete("/api/cycles/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.deleteCycle(c.req.param("id"), c.get("auth").actor));

    await broadcastMutation(c.env, result, "cycle", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.post("/api/cycles/:id/rollover", async (c) => {
    const text = await c.req.text();
    const input = text.trim().length === 0 ? {} : decodeJson(text, RolloverCycleInput);
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(
      repo.rolloverCycle(c.req.param("id"), input.nextCycleId ?? undefined, c.get("auth").actor),
    );

    await broadcastMutation(c.env, result, "cycle", result.value.cycle.id, "rolled_over");

    return c.json(result.value);
  });

  app.get("/api/issues/:id/relations", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const relations = await runEffect(repo.listRelations(c.req.param("id")));

    return c.json(relations);
  });

  app.post("/api/issues/:id/relations", async (c) => {
    const input = decodeJson(await c.req.text(), CreateIssueRelationInput);
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(
      repo.createRelation(
        {
          sourceIssueId: c.req.param("id"),
          targetIssueId: input.targetIssueId,
          kind: input.kind,
        },
        c.get("auth").actor,
      ),
    );

    await broadcastMutation(c.env, result, "relation", result.value.id, "created");

    return c.json(result.value, 201);
  });

  app.delete("/api/relations/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.deleteRelation(c.req.param("id"), c.get("auth").actor));

    await broadcastMutation(c.env, result, "relation", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.get("/api/inbox", async (c) => {
    const unreadRaw = c.req.query("unreadOnly");
    const unreadOnly = unreadRaw === "1" || unreadRaw === "true";
    const repo = triRepoForDb(c.env.DB);

    const items = await runEffect(
      repo.listInbox({ projectId: c.req.query("projectId"), unreadOnly }),
    );

    return c.json(items);
  });

  app.post("/api/inbox/read-all", async (c) => {
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(
      repo.markAllInboxRead(c.req.query("projectId"), c.get("auth").actor),
    );

    await broadcastMutation(c.env, result, "inbox", "all", "read_all");

    return c.json({ ok: true, updated: result.value });
  });

  app.post("/api/inbox/:id/read", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.markInboxRead(c.req.param("id"), c.get("auth").actor));

    await broadcastMutation(c.env, result, "inbox", result.value.id, "read");

    return c.json(result.value);
  });

  app.delete("/api/inbox/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.deleteInboxItem(c.req.param("id"), c.get("auth").actor));

    await broadcastMutation(c.env, result, "inbox", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.get("/api/search", async (c) => {
    const query = c.req.query("q") ?? "";
    const limitRaw = c.req.query("limit");
    const limitNumber = limitRaw === undefined ? undefined : Number(limitRaw);

    const limit =
      limitNumber !== undefined && Number.isFinite(limitNumber) && limitNumber > 0
        ? Math.floor(limitNumber)
        : undefined;

    const repo = triRepoForDb(c.env.DB);
    const hits = await runEffect(repo.searchWorkspace(query, c.req.query("projectId"), limit));

    return c.json(hits);
  });

  app.get("/api/documents", async (c) => {
    const parentParam = c.req.query("parentId");
    let parentId: string | null | undefined;
    const repo = triRepoForDb(c.env.DB);

    if (parentParam === undefined) {
      parentId = undefined;
    } else if (parentParam === "" || parentParam === "root" || parentParam === "null") {
      parentId = null;
    } else {
      parentId = parentParam;
    }

    const documents = await runEffect(
      repo.listDocuments({ projectId: c.req.query("projectId"), parentId }),
    );

    return c.json(documents);
  });

  app.post("/api/documents", async (c) => {
    const input = decodeJson(await c.req.text(), CreateDocumentInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.createDocument(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "document", result.value.id, "created");

    return c.json(result.value, 201);
  });

  app.post("/api/documents/links", async (c) => {
    const input = decodeJson(await c.req.text(), LinkDocumentIssueInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.linkDocumentIssue(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "document", input.documentId, "linked");

    return c.json(result.value);
  });

  app.delete("/api/documents/links", async (c) => {
    const input = decodeJson(await c.req.text(), LinkDocumentIssueInput);
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.unlinkDocumentIssue(input, c.get("auth").actor));

    await broadcastMutation(c.env, result, "document", input.documentId, "unlinked");

    return c.json({ ok: true });
  });

  app.post("/api/attachments", async (c) => {
    const formData = await c.req.formData();
    const fileEntry = formData.get("file");

    if (!(fileEntry instanceof File)) {
      throw new ValidationError({ message: "An image upload is required", field: "file" });
    }

    if (fileEntry.size === 0) {
      throw new ValidationError({ message: "Image file is empty", field: "file" });
    }

    if (fileEntry.size > MAX_IMAGE_ATTACHMENT_BYTES) {
      throw new ValidationError({
        message: "Image exceeds the 10 MB upload limit",
        field: "file",
      });
    }

    const contentType = normalizeImageContentType(fileEntry.type);
    const extension = IMAGE_ATTACHMENT_EXTENSIONS.get(contentType);

    if (extension === undefined) {
      throw new ValidationError({
        message: "Only PNG, JPEG, WebP, GIF, and AVIF images are supported",
        field: "file",
      });
    }

    if (c.env.DOCS_BUCKET === undefined) {
      return c.json(
        {
          error: "R2 attachment storage (DOCS_BUCKET) is not configured",
          code: "STORAGE_UNAVAILABLE",
        },
        503,
      );
    }

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const id = `${crypto.randomUUID()}.${extension}`;
    const blobKey = `attachments/${id}`;

    await c.env.DOCS_BUCKET.put(blobKey, bytes, {
      httpMetadata: { contentType },
      customMetadata: { filename: fileEntry.name },
    });

    return c.json(
      {
        id,
        url: `/api/attachments/${id}`,
        filename: fileEntry.name,
        contentType,
        byteSize: bytes.byteLength,
      },
      201,
    );
  });

  app.get("/api/attachments/:id", async (c) => {
    const id = c.req.param("id");

    if (!ATTACHMENT_ID_PATTERN.test(id)) {
      throw new ValidationError({ message: "Invalid attachment id", field: "id" });
    }

    if (c.env.DOCS_BUCKET === undefined) {
      return c.json(
        {
          error: "R2 attachment storage (DOCS_BUCKET) is not configured",
          code: "STORAGE_UNAVAILABLE",
        },
        503,
      );
    }

    const object = await c.env.DOCS_BUCKET.get(`attachments/${id}`);

    if (object === null) {
      return c.json({ error: "Attachment not found", code: "NOT_FOUND" }, 404);
    }

    const contentType = object.httpMetadata?.contentType ?? "application/octet-stream";
    const headers = new Headers();

    headers.set("Content-Type", contentType);
    headers.set("Content-Length", String(object.size));
    headers.set("Cache-Control", "private, max-age=86400");
    headers.set("X-Content-Type-Options", "nosniff");

    return new Response(object.body, { status: 200, headers });
  });

  app.post("/api/documents/upload", async (c) => {
    const formData = await c.req.formData();
    const fileEntry = formData.get("file");

    if (!(fileEntry instanceof File)) {
      throw new ValidationError({ message: "A file upload is required", field: "file" });
    }

    const projectId = readFormString(formData, "projectId");

    if (projectId === undefined) {
      throw new ValidationError({ message: "projectId is required", field: "projectId" });
    }

    if (fileEntry.size > MAX_DOCUMENT_UPLOAD_BYTES) {
      throw new ValidationError({
        message: "Document exceeds the 50 MB upload limit",
        field: "file",
      });
    }

    const bytes = new Uint8Array(await fileEntry.arrayBuffer());
    const headSlice = bytes.subarray(0, Math.min(bytes.length, 16384));
    const headText = new TextDecoder("utf-8").decode(headSlice);
    const format = detectDocumentFormat(fileEntry.name, fileEntry.type, headText);

    const title =
      readFormString(formData, "title") ?? extractDocumentTitle(fileEntry.name, format, headText);

    const slug = readFormString(formData, "slug");
    const parentId = readFormString(formData, "parentId") ?? null;
    const repo = triRepoForDb(c.env.DB);
    const project = await runEffect(repo.getProject(projectId));
    const contentType = contentTypeForFormat(format);

    if (format === "markdown") {
      const bodyMd = new TextDecoder("utf-8").decode(bytes);

      const result = await runEffect(
        repo.createDocument(
          {
            projectId: project.id,
            parentId,
            slug,
            title,
            bodyMd,
            format: "markdown",
            blobKey: null,
            contentType,
            byteSize: bytes.byteLength,
          },
          c.get("auth").actor,
        ),
      );

      await broadcastMutation(c.env, result, "document", result.value.id, "created");

      return c.json(result.value, 201);
    }

    if (c.env.DOCS_BUCKET === undefined) {
      return c.json(
        {
          error: "R2 document storage (DOCS_BUCKET) is not configured",
          code: "STORAGE_UNAVAILABLE",
        },
        503,
      );
    }

    const blobKey = `docs/${project.id}/${crypto.randomUUID()}.${extensionForFormat(format)}`;

    await c.env.DOCS_BUCKET.put(blobKey, bytes, {
      httpMetadata: { contentType },
    });

    try {
      const result = await runEffect(
        repo.createDocument(
          {
            projectId: project.id,
            parentId,
            slug,
            title,
            bodyMd: "",
            format,
            blobKey,
            contentType,
            byteSize: bytes.byteLength,
          },
          c.get("auth").actor,
        ),
      );

      await broadcastMutation(c.env, result, "document", result.value.id, "created");

      return c.json(result.value, 201);
    } catch (error) {
      await deleteR2Keys(c.env, [blobKey]);
      throw error;
    }
  });

  app.get("/api/documents/:id/content", async (c) => {
    const repo = triRepoForDb(c.env.DB);

    const { document } = await runEffect(
      repo.getDocument(c.req.param("id"), c.req.query("projectId")),
    );

    const contentType = document.contentType ?? contentTypeForFormat(document.format);
    const filename = `${document.slug}.${extensionForFormat(document.format)}`;
    const disposition = c.req.query("download") === "1" ? "attachment" : "inline";
    const headers = new Headers();

    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `${disposition}; filename="${filename}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Content-Security-Policy", "sandbox");
    headers.set("Cache-Control", "private, no-cache");

    if (document.blobKey !== null) {
      if (c.env.DOCS_BUCKET === undefined) {
        return c.json(
          {
            error: "R2 document storage (DOCS_BUCKET) is not configured",
            code: "STORAGE_UNAVAILABLE",
          },
          503,
        );
      }

      const object = await c.env.DOCS_BUCKET.get(document.blobKey);

      if (object === null) {
        return c.json({ error: "Document content blob was not found", code: "NOT_FOUND" }, 404);
      }

      return new Response(object.body, { status: 200, headers });
    }

    return new Response(document.bodyMd, { status: 200, headers });
  });

  app.put("/api/documents/:id/content", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const { document } = await runEffect(repo.getDocument(c.req.param("id")));
    const requestType = c.req.header("content-type") ?? "";
    let bytes: Uint8Array;
    let nextFormat: DocumentFormat = document.format;

    if (requestType.toLowerCase().includes("multipart/form-data")) {
      const formData = await c.req.formData();
      const fileEntry = formData.get("file");

      if (!(fileEntry instanceof File)) {
        throw new ValidationError({ message: "A file upload is required", field: "file" });
      }

      if (fileEntry.size > MAX_DOCUMENT_UPLOAD_BYTES) {
        throw new ValidationError({
          message: "Document exceeds the 50 MB upload limit",
          field: "file",
        });
      }

      bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const headSlice = bytes.subarray(0, Math.min(bytes.length, 16384));
      const headText = new TextDecoder("utf-8").decode(headSlice);
      nextFormat = detectDocumentFormat(fileEntry.name, fileEntry.type, headText);
    } else {
      bytes = new Uint8Array(await c.req.arrayBuffer());

      if (bytes.byteLength > MAX_DOCUMENT_UPLOAD_BYTES) {
        throw new ValidationError({
          message: "Document exceeds the 50 MB upload limit",
          field: "body",
        });
      }
    }

    const contentType = contentTypeForFormat(nextFormat);

    if (nextFormat === "markdown") {
      const bodyMd = new TextDecoder("utf-8").decode(bytes);
      const oldBlobKey = document.blobKey;

      const result = await runEffect(
        repo.updateDocument(
          document.id,
          {
            bodyMd,
            format: "markdown",
            blobKey: null,
            contentType,
            byteSize: bytes.byteLength,
          },
          c.get("auth").actor,
        ),
      );

      if (oldBlobKey !== null) {
        await deleteR2Keys(c.env, [oldBlobKey]);
      }

      await broadcastMutation(c.env, result, "document", result.value.id, "updated");

      return c.json(result.value);
    }

    if (c.env.DOCS_BUCKET === undefined) {
      return c.json(
        {
          error: "R2 document storage (DOCS_BUCKET) is not configured",
          code: "STORAGE_UNAVAILABLE",
        },
        503,
      );
    }

    const blobKey =
      document.blobKey ??
      `docs/${document.projectId}/${document.id}.${extensionForFormat(nextFormat)}`;

    await c.env.DOCS_BUCKET.put(blobKey, bytes, {
      httpMetadata: { contentType },
    });

    const result = await runEffect(
      repo.updateDocument(
        document.id,
        {
          bodyMd: "",
          format: nextFormat,
          blobKey,
          contentType,
          byteSize: bytes.byteLength,
        },
        c.get("auth").actor,
      ),
    );

    await broadcastMutation(c.env, result, "document", result.value.id, "updated");

    return c.json(result.value);
  });

  app.get("/api/documents/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.getDocument(c.req.param("id"), c.req.query("projectId")));

    return c.json({ ...result.document, linkedIssueIds: result.linkedIssueIds });
  });

  app.patch("/api/documents/:id", async (c) => {
    const input = decodeJson(await c.req.text(), UpdateDocumentInput);
    const repo = triRepoForDb(c.env.DB);

    const result = await runEffect(
      repo.updateDocument(c.req.param("id"), input, c.get("auth").actor),
    );

    await broadcastMutation(c.env, result, "document", result.value.id, "updated");

    return c.json(result.value);
  });

  app.delete("/api/documents/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const result = await runEffect(repo.deleteDocument(c.req.param("id"), c.get("auth").actor));

    if (result.value.blobKey !== null) {
      await deleteR2Keys(c.env, [result.value.blobKey]);
    }

    await broadcastMutation(c.env, result, "document", result.value.id, "deleted");

    return c.json({ ok: true });
  });

  app.get("/api/prs", async (c) => {
    const stateRaw = c.req.query("state");

    const state =
      stateRaw === undefined || stateRaw.length === 0 ? undefined : decodePrState(stateRaw);

    const repo = triRepoForDb(c.env.DB);

    const pullRequests = await runEffect(
      repo.listPullRequests({ projectId: c.req.query("projectId"), state }),
    );

    return c.json(pullRequests);
  });

  app.get("/api/prs/:id", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const { pr, project } = await runEffect(loadPrWithProject(repo, c.req.param("id")));

    if (project.githubRepo === null || project.githubInstallationId === null) {
      return c.json({ pr, files: [], comments: [], checks: [], diffText: "" });
    }

    const github = gitHubAppForEnv(c.env);
    const detail = await runEffect(github.getPrDetail(project, pr));

    return c.json(detail);
  });

  app.post("/api/prs/:id/reviews", async (c) => {
    const input = decodeJson(await c.req.text(), SubmitPrReviewInput);
    const repo = triRepoForDb(c.env.DB);
    const { pr, project } = await runEffect(loadPrWithProject(repo, c.req.param("id")));
    const github = gitHubAppForEnv(c.env);

    await runEffect(github.submitPrReview(project, pr, input));

    const updated = await runEffect(
      repo.updatePullRequestReviewState(
        project.id,
        pr.githubNumber,
        reviewStateForEvent(input.event),
        c.get("auth").actor,
      ),
    );

    await broadcastMutation(c.env, updated, "pull_request", updated.value.id, "reviewed");

    return c.json({ ok: true, pr: updated.value });
  });

  app.post("/api/prs/:id/merge", async (c) => {
    const input = decodeJson(await c.req.text(), MergePrInput);
    const repo = triRepoForDb(c.env.DB);
    const { pr, project } = await runEffect(loadPrWithProject(repo, c.req.param("id")));
    const github = gitHubAppForEnv(c.env);

    await runEffect(github.mergePr(project, pr, input.method));

    const updated = await runEffect(
      repo.updatePullRequestState(project.id, pr.githubNumber, "merged", c.get("auth").actor),
    );

    await broadcastMutation(c.env, updated, "pull_request", updated.value.id, "merged");

    return c.json({ ok: true, pr: updated.value });
  });

  app.post("/api/prs/:id/rebase", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const { pr, project } = await runEffect(loadPrWithProject(repo, c.req.param("id")));
    const github = gitHubAppForEnv(c.env);

    await runEffect(github.updatePrBranch(project, pr));

    return c.json({ ok: true, pr });
  });

  app.post("/api/prs/:id/rerun-checks", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const { pr, project } = await runEffect(loadPrWithProject(repo, c.req.param("id")));
    const github = gitHubAppForEnv(c.env);
    const rerunRunIds = await runEffect(github.rerunFailedChecks(project, pr));

    return c.json({ ok: true, rerunRunIds });
  });

  app.get("/api/github/app", async (c) => {
    const github = gitHubAppForEnv(c.env);
    const info = await runEffect(github.getAppInfo());

    return c.json(info);
  });

  app.post("/api/projects/:id/github-sync", async (c) => {
    const repo = triRepoForDb(c.env.DB);
    const project = await runEffect(repo.getProject(c.req.param("id")));
    const github = gitHubAppForEnv(c.env);
    const result = await runEffect(github.syncProject(repo, project));
    const syncState = await runEffect(repo.getSyncSince(0, project.id));

    await publishDelta(c.env, {
      type: "delta",
      seq: syncState.seq,
      projectId: project.id,
      entityType: "project",
      entityId: project.id,
      action: "github_synced",
    });

    return c.json(result);
  });

  app.post("/webhooks/github", async (c) => {
    const secret = c.env.GITHUB_WEBHOOK_SECRET;

    if (secret === undefined || secret.length === 0) {
      return c.json(
        { error: "Webhook secret is not configured", code: "WEBHOOK_NOT_CONFIGURED" },
        503,
      );
    }

    const signature = c.req.header("x-hub-signature-256") ?? null;
    const payloadText = await c.req.text();
    const valid = await verifyWebhookSignature(payloadText, signature, secret);

    if (!valid) {
      return c.json({ error: "Invalid webhook signature", code: "INVALID_SIGNATURE" }, 401);
    }

    const eventName = c.req.header("x-github-event") ?? "";
    const repo = triRepoForDb(c.env.DB);
    const createdInboxItems: InboxItem[] = [];

    const result = await runEffect(
      processGitHubWebhook(repo, eventName, payloadText, (item) => {
        createdInboxItems.push(item);
      }),
    );

    for (const item of createdInboxItems) {
      pushInBackground(c, sendInboxPushNotification(c.env, item));
    }

    return c.json({ ok: true, handled: result.handled, event: result.event });
  });

  app.all("/mcp", async (c) => {
    const repo = triRepoForDb(c.env.DB);

    return handleMcpRequest(c.req.raw, repo, c.get("auth").actor);
  });

  app.notFound((c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }

    return c.json({ error: "Not found" }, 404);
  });

  return app;
};

const authenticateRequest = async (request: Request, env: Env): Promise<AuthContext> => {
  const authorization = request.headers.get("authorization");

  if (authorization !== null && authorization.startsWith("Bearer ")) {
    const token = authorization.slice("Bearer ".length).trim();

    if (token.startsWith("tri_")) {
      const repo = triRepoForDb(env.DB);

      try {
        const tokenHash = await hashToken(token);
        const tokenInfo = await runEffect(repo.verifyHash(tokenHash));

        if (tokenInfo !== null) {
          return {
            authenticated: true,
            login: null,
            actor: `token:${tokenInfo.name}`,
            method: "token",
          };
        }
      } catch {
        return anonymousAuthContext();
      }
    }
  }

  const sessionCookie = parseCookieHeader(
    request.headers.get("cookie") ?? undefined,
    SESSION_COOKIE_NAME,
  );

  if (sessionCookie !== null) {
    const payload = await verifySession(sessionCookie, sessionSecretFor(env));

    if (payload !== null) {
      return {
        authenticated: true,
        login: payload.login,
        actor: payload.login,
        method: "session",
      };
    }
  }

  return anonymousAuthContext();
};

export const app = createApp();
