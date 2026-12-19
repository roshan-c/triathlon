import { Effect, Schema } from "effect";

import {
  AuthMeResponse,
  Cycle,
  Document,
  InboxItem,
  Issue,
  IssueComment,
  IssueDetailResponse,
  PrDetailResponse,
  Project,
  PullRequest,
  SearchHit,
  SyncResponse,
  TriPushResponse,
} from "@triathlon/protocol";
import type {
  CreateCommentInput,
  CreateCycleInput,
  CreateDocumentInput,
  CreateIssueInput,
  CreateProjectInput,
  IssueStatus,
  PrState,
  RolloverCycleInput,
  TriPushRequest,
  UpdateDocumentInput,
  UpdateIssueInput,
} from "@triathlon/protocol";

import {
  ConfigError,
  localConfigPath,
  readLocalConfig,
  readUserConfig,
  userConfigPath,
} from "./config.js";
import type { UserConfig } from "./config.js";

export class TriApiError extends Schema.TaggedError<TriApiError>()("TriApiError", {
  message: Schema.String,
  method: Schema.String,
  path: Schema.String,
  status: Schema.optionalKey(Schema.Number),
}) {}

export interface TriClientOptions {
  readonly serverUrl: string;
  readonly token: string;
}

const AuthMeJsonSchema = Schema.fromJsonString(AuthMeResponse);

const ProjectJsonSchema = Schema.fromJsonString(Project);

const ProjectsJsonSchema = Schema.fromJsonString(Schema.Array(Project));

const IssueJsonSchema = Schema.fromJsonString(Issue);

const IssuesJsonSchema = Schema.fromJsonString(Schema.Array(Issue));

const IssueDetailJsonSchema = Schema.fromJsonString(IssueDetailResponse);

const IssueCommentJsonSchema = Schema.fromJsonString(IssueComment);

const DocumentJsonSchema = Schema.fromJsonString(Document);

const DocumentsJsonSchema = Schema.fromJsonString(Schema.Array(Document));

const PullRequestsJsonSchema = Schema.fromJsonString(Schema.Array(PullRequest));

const PrDetailJsonSchema = Schema.fromJsonString(PrDetailResponse);

const SyncJsonSchema = Schema.fromJsonString(SyncResponse);

const PushJsonSchema = Schema.fromJsonString(TriPushResponse);

const SearchHitsJsonSchema = Schema.fromJsonString(Schema.Array(SearchHit));

const CyclesJsonSchema = Schema.fromJsonString(Schema.Array(Cycle));

const CycleJsonSchema = Schema.fromJsonString(Cycle);

const CycleRolloverResult = Schema.Struct({
  cycle: Cycle,
  nextCycle: Cycle,
  movedIssueCount: Schema.Number,
});

const CycleRolloverJsonSchema = Schema.fromJsonString(CycleRolloverResult);

const InboxItemsJsonSchema = Schema.fromJsonString(Schema.Array(InboxItem));

const InboxItemJsonSchema = Schema.fromJsonString(InboxItem);

const InboxReadAllJsonSchema = Schema.fromJsonString(
  Schema.Struct({
    ok: Schema.Boolean,
    updated: Schema.Number,
  }),
);

export type CycleRolloverResult = Schema.Schema.Type<typeof CycleRolloverResult>;

export interface InboxReadAllResult {
  readonly ok: boolean;
  readonly updated: number;
}

function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/u, "");
}

function summarizeBody(text: string): string {
  const trimmed = text.trim();

  if (trimmed.length > 200) {
    return `${trimmed.slice(0, 200)}...`;
  }

  return trimmed;
}

function withQuery(
  path: string,
  params: ReadonlyArray<readonly [string, string | number | undefined]>,
): string {
  const search = new URLSearchParams();

  for (const [key, value] of params) {
    if (value === undefined) {
      continue;
    }

    search.set(key, String(value));
  }

  const query = search.toString();

  if (query.length === 0) {
    return path;
  }

  return `${path}?${query}`;
}

function decodeResponse<A, E>(
  effect: Effect.Effect<A, E>,
  method: string,
  path: string,
): Effect.Effect<A, TriApiError> {
  return effect.pipe(
    Effect.mapError(
      (cause) =>
        new TriApiError({
          message: `Invalid response body from ${method} ${path}: ${String(cause)}`,
          method,
          path,
        }),
    ),
  );
}

function readUserConfigEffect(): Effect.Effect<UserConfig | null, ConfigError> {
  return Effect.try({
    try: () => readUserConfig(),
    catch: (cause) =>
      new ConfigError({
        message: `Cannot read ${userConfigPath()}: ${String(cause)}`,
      }),
  });
}

export class TriClient {
  readonly serverUrl: string;
  readonly token: string;

  constructor(options: TriClientOptions) {
    this.serverUrl = trimTrailingSlashes(options.serverUrl);
    this.token = options.token;
  }

  me(): Effect.Effect<AuthMeResponse, TriApiError> {
    const path = "/api/auth/me";
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(AuthMeJsonSchema)(text), "GET", path);
    });
  }

  listProjects(): Effect.Effect<readonly Project[], TriApiError> {
    const path = "/api/projects";
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(ProjectsJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  createProject(input: CreateProjectInput): Effect.Effect<Project, TriApiError> {
    const path = "/api/projects";
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(ProjectJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  listIssues(
    projectId?: string,
    status?: IssueStatus,
  ): Effect.Effect<readonly Issue[], TriApiError> {
    const path = withQuery("/api/issues", [
      ["projectId", projectId],
      ["status", status],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(IssuesJsonSchema)(text), "GET", path);
    });
  }

  getIssue(idOrIdentifier: string): Effect.Effect<IssueDetailResponse, TriApiError> {
    const path = `/api/issues/${encodeURIComponent(idOrIdentifier)}`;
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(IssueDetailJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  createIssue(input: CreateIssueInput): Effect.Effect<Issue, TriApiError> {
    const path = "/api/issues";
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(IssueJsonSchema)(text), "POST", path);
    });
  }

  updateIssue(id: string, input: UpdateIssueInput): Effect.Effect<Issue, TriApiError> {
    const path = `/api/issues/${encodeURIComponent(id)}`;
    const textEffect = this.requestText("PATCH", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(IssueJsonSchema)(text),
        "PATCH",
        path,
      );
    });
  }

  addComment(input: CreateCommentInput): Effect.Effect<IssueComment, TriApiError> {
    const path = `/api/issues/${encodeURIComponent(input.issueId)}/comments`;
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(IssueCommentJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  listDocuments(projectId?: string): Effect.Effect<readonly Document[], TriApiError> {
    const path = withQuery("/api/documents", [["projectId", projectId]]);
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(DocumentsJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  getDocument(idOrSlug: string, projectId?: string): Effect.Effect<Document, TriApiError> {
    const path = withQuery(`/api/documents/${encodeURIComponent(idOrSlug)}`, [
      ["projectId", projectId],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(DocumentJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  createDocument(input: CreateDocumentInput): Effect.Effect<Document, TriApiError> {
    const path = "/api/documents";
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(DocumentJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  updateDocument(id: string, input: UpdateDocumentInput): Effect.Effect<Document, TriApiError> {
    const path = `/api/documents/${encodeURIComponent(id)}`;
    const textEffect = this.requestText("PATCH", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(DocumentJsonSchema)(text),
        "PATCH",
        path,
      );
    });
  }

  uploadDocument(input: {
    readonly projectId: string;
    readonly filename: string;
    readonly bytes: Uint8Array;
    readonly title?: string;
    readonly slug?: string;
  }): Effect.Effect<Document, TriApiError> {
    const path = "/api/documents/upload";
    const url = `${this.serverUrl}${path}`;
    const token = this.token;

    return Effect.gen(function* () {
      const formData = new FormData();
      const copy = new Uint8Array(input.bytes.byteLength);
      copy.set(input.bytes);
      const blob = new Blob([copy]);

      formData.append("projectId", input.projectId);
      formData.append("file", blob, input.filename);

      if (input.title !== undefined && input.title.trim().length > 0) {
        formData.append("title", input.title.trim());
      }

      if (input.slug !== undefined && input.slug.trim().length > 0) {
        formData.append("slug", input.slug.trim());
      }

      const response = yield* Effect.tryPromise({
        try: () =>
          fetch(url, {
            method: "POST",
            headers: {
              Accept: "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: formData,
          }),
        catch: (cause) =>
          new TriApiError({
            message: `Request to ${url} failed: ${String(cause)}`,
            method: "POST",
            path,
          }),
      });

      if (!response.ok) {
        const errorText = yield* Effect.promise(() => response.text());
        const detail = summarizeBody(errorText);

        return yield* new TriApiError({
          message: `POST ${path} failed with HTTP ${response.status}${detail.length > 0 ? `: ${detail}` : ""}`,
          method: "POST",
          path,
          status: response.status,
        });
      }

      const text = yield* Effect.promise(() => response.text());

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(DocumentJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  getDocumentContent(id: string): Effect.Effect<Uint8Array, TriApiError> {
    const path = `/api/documents/${encodeURIComponent(id)}/content`;
    const url = `${this.serverUrl}${path}`;
    const token = this.token;

    return Effect.gen(function* () {
      const response = yield* Effect.tryPromise({
        try: () =>
          fetch(url, {
            method: "GET",
            headers: {
              Accept: "*/*",
              Authorization: `Bearer ${token}`,
            },
          }),
        catch: (cause) =>
          new TriApiError({
            message: `Request to ${url} failed: ${String(cause)}`,
            method: "GET",
            path,
          }),
      });

      if (!response.ok) {
        const errorText = yield* Effect.promise(() => response.text());
        const detail = summarizeBody(errorText);

        return yield* new TriApiError({
          message: `GET ${path} failed with HTTP ${response.status}${detail.length > 0 ? `: ${detail}` : ""}`,
          method: "GET",
          path,
          status: response.status,
        });
      }

      const buffer = yield* Effect.promise(() => response.arrayBuffer());

      return new Uint8Array(buffer);
    });
  }

  listPrs(projectId?: string, state?: PrState): Effect.Effect<readonly PullRequest[], TriApiError> {
    const path = withQuery("/api/prs", [
      ["projectId", projectId],
      ["state", state],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(PullRequestsJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  getPr(id: string): Effect.Effect<PrDetailResponse, TriApiError> {
    const path = `/api/prs/${encodeURIComponent(id)}`;
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(PrDetailJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  search(
    query: string,
    projectId?: string,
    limit?: number,
  ): Effect.Effect<readonly SearchHit[], TriApiError> {
    const path = withQuery("/api/search", [
      ["q", query],
      ["projectId", projectId],
      ["limit", limit],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(SearchHitsJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  listCycles(projectId?: string): Effect.Effect<readonly Cycle[], TriApiError> {
    const path = withQuery("/api/cycles", [["projectId", projectId]]);
    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(CyclesJsonSchema)(text), "GET", path);
    });
  }

  createCycle(input: CreateCycleInput): Effect.Effect<Cycle, TriApiError> {
    const path = "/api/cycles";
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(CycleJsonSchema)(text), "POST", path);
    });
  }

  rolloverCycle(id: string, nextCycleId?: string): Effect.Effect<CycleRolloverResult, TriApiError> {
    const path = `/api/cycles/${encodeURIComponent(id)}/rollover`;
    const input: RolloverCycleInput = nextCycleId === undefined ? {} : { nextCycleId };
    const textEffect = this.requestText("POST", path, JSON.stringify(input));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(CycleRolloverJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  listInbox(
    projectId?: string,
    unreadOnly?: boolean,
  ): Effect.Effect<readonly InboxItem[], TriApiError> {
    const path = withQuery("/api/inbox", [
      ["projectId", projectId],
      ["unreadOnly", unreadOnly === true ? "true" : undefined],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(InboxItemsJsonSchema)(text),
        "GET",
        path,
      );
    });
  }

  markInboxRead(id: string): Effect.Effect<InboxItem, TriApiError> {
    const path = `/api/inbox/${encodeURIComponent(id)}/read`;
    const textEffect = this.requestText("POST", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(InboxItemJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  markAllInboxRead(projectId?: string): Effect.Effect<InboxReadAllResult, TriApiError> {
    const path = withQuery("/api/inbox/read-all", [["projectId", projectId]]);
    const textEffect = this.requestText("POST", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(
        Schema.decodeUnknownEffect(InboxReadAllJsonSchema)(text),
        "POST",
        path,
      );
    });
  }

  sync(since: number, projectId?: string): Effect.Effect<SyncResponse, TriApiError> {
    const path = withQuery("/api/sync", [
      ["since", since],
      ["projectId", projectId],
    ]);

    const textEffect = this.requestText("GET", path);

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(SyncJsonSchema)(text), "GET", path);
    });
  }

  push(req: TriPushRequest, force = false): Effect.Effect<TriPushResponse, TriApiError> {
    const params: Array<readonly [string, string | number | undefined]> = [];

    if (force) {
      params.push(["force", "true"]);
    }

    const path = withQuery("/api/push", params);
    const textEffect = this.requestText("POST", path, JSON.stringify(req));

    return Effect.gen(function* () {
      const text = yield* textEffect;

      return yield* decodeResponse(Schema.decodeUnknownEffect(PushJsonSchema)(text), "POST", path);
    });
  }

  private requestText(
    method: string,
    path: string,
    body?: string,
  ): Effect.Effect<string, TriApiError> {
    const url = `${this.serverUrl}${path}`;

    const headers = {
      Accept: "application/json",
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
    };

    return Effect.gen(function* () {
      const response = yield* Effect.tryPromise({
        try: () => fetch(url, { method, headers, body }),
        catch: (cause) =>
          new TriApiError({
            message: `Request to ${url} failed: ${String(cause)}`,
            method,
            path,
          }),
      });

      if (!response.ok) {
        const errorText = yield* Effect.promise(() => response.text());
        const detail = summarizeBody(errorText);

        return yield* new TriApiError({
          message: `${method} ${path} failed with HTTP ${response.status}${detail.length > 0 ? `: ${detail}` : ""}`,
          method,
          path,
          status: response.status,
        });
      }

      return yield* Effect.promise(() => response.text());
    });
  }
}

export function loadUserClient(): Effect.Effect<TriClient, ConfigError> {
  return Effect.gen(function* () {
    const user = yield* readUserConfigEffect();

    if (user === null) {
      return yield* new ConfigError({
        message: "Not logged in. Run `tri login --url <url> --token <token>` first.",
      });
    }

    return new TriClient({ serverUrl: user.serverUrl, token: user.token });
  });
}

export function loadTriClient(cwd = process.cwd()): Effect.Effect<TriClient, ConfigError> {
  return Effect.gen(function* () {
    const user = yield* readUserConfigEffect();

    if (user === null) {
      return yield* new ConfigError({
        message: "Not logged in. Run `tri login --url <url> --token <token>` first.",
      });
    }

    const local = yield* Effect.try({
      try: () => readLocalConfig(cwd),
      catch: (cause) =>
        new ConfigError({
          message: `Cannot read ${localConfigPath(cwd)}: ${String(cause)}`,
        }),
    });

    const serverUrl = local?.serverUrl ?? user.serverUrl;

    return new TriClient({ serverUrl, token: user.token });
  });
}
