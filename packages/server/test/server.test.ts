import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { Attachment, NotFoundError, PushConfigResponse } from "@triathlon/protocol";

import type {
  ApiTokenInfo,
  CreateTokenResponse,
  Cycle,
  Document,
  DocumentLink,
  InboxItem,
  Issue,
  IssueComment,
  IssueDetailResponse,
  IssueRelation,
  Project,
  PullRequest,
  SearchHit,
  SyncResponse,
  TriPushResponse,
} from "@triathlon/protocol";

import { createApp } from "../src/app.ts";
import {
  hashToken,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  signSession,
  verifySession,
} from "../src/auth.ts";
import {
  extractPrIssueReferences,
  processGitHubWebhook,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../src/github.ts";
import { handleMcpRequest } from "../src/mcp.ts";
import { listPushSubscriptions } from "../src/push.ts";
import type { Env } from "../src/env.ts";
import type { DocumentWithLinks, MutationResult, TriRepoService } from "../src/repo.ts";
import { triRepoForDb } from "../src/repo.ts";

const sampleProject: Project = {
  id: "project-1",
  key: "TRI",
  name: "Test Project",
  githubRepo: null,
  githubInstallationId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const sampleIssue: Issue = {
  id: "issue-1",
  projectId: "project-1",
  parentId: null,
  cycleId: null,
  number: 1,
  identifier: "TRI-1",
  title: "Test Issue",
  bodyMd: "",
  status: "todo",
  priority: "medium",
  labels: [],
  githubIssueNumber: null,
  githubSyncEnabled: false,
  revision: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const issueMutation = (): MutationResult<Issue> => ({
  value: sampleIssue,
  seq: 1,
  projectId: sampleProject.id,
});

const unavailableEffect = <A>(): Effect.Effect<A, NotFoundError> =>
  Effect.fail(new NotFoundError({ message: "Not implemented in test double" }));

const fakeRepo: TriRepoService = {
  listProjects: () => Effect.succeed([sampleProject]),
  getProject: () => Effect.succeed(sampleProject),
  createProject: () => unavailableEffect<MutationResult<Project>>(),
  updateProject: () => unavailableEffect<MutationResult<Project>>(),
  deleteProject: () => unavailableEffect<MutationResult<Project>>(),
  listIssues: () => Effect.succeed([sampleIssue]),
  getIssue: () => unavailableEffect<IssueDetailResponse>(),
  getIssueEntity: () => Effect.succeed(sampleIssue),
  createIssue: () => Effect.succeed(issueMutation()),
  updateIssue: () => Effect.succeed(issueMutation()),
  deleteIssue: () => unavailableEffect<MutationResult<Issue>>(),
  addComment: () => unavailableEffect<MutationResult<IssueComment>>(),
  listCycles: () => Effect.succeed([]),
  getCycle: () => unavailableEffect<Cycle>(),
  createCycle: () => unavailableEffect<MutationResult<Cycle>>(),
  updateCycle: () => unavailableEffect<MutationResult<Cycle>>(),
  deleteCycle: () => unavailableEffect<MutationResult<Cycle>>(),
  rolloverCycle: () =>
    unavailableEffect<
      MutationResult<{
        readonly cycle: Cycle;
        readonly nextCycle: Cycle;
        readonly movedIssueCount: number;
      }>
    >(),
  listRelations: () => Effect.succeed([]),
  createRelation: () => unavailableEffect<MutationResult<IssueRelation>>(),
  deleteRelation: () => unavailableEffect<MutationResult<IssueRelation>>(),
  listInbox: () => Effect.succeed([]),
  createInboxItem: () => unavailableEffect<MutationResult<InboxItem>>(),
  markInboxRead: () => unavailableEffect<MutationResult<InboxItem>>(),
  markAllInboxRead: () => unavailableEffect<MutationResult<number>>(),
  deleteInboxItem: () => unavailableEffect<MutationResult<InboxItem>>(),
  searchWorkspace: () => Effect.succeed([]),
  listDocuments: () => Effect.succeed([]),
  listProjectDocumentBlobKeys: () => Effect.succeed([]),
  getDocument: () => unavailableEffect<DocumentWithLinks>(),
  createDocument: () => unavailableEffect<MutationResult<Document>>(),
  updateDocument: () => unavailableEffect<MutationResult<Document>>(),
  deleteDocument: () => unavailableEffect<MutationResult<Document>>(),
  linkDocumentIssue: () => unavailableEffect<MutationResult<DocumentLink>>(),
  unlinkDocumentIssue: () => unavailableEffect<MutationResult<DocumentLink>>(),
  listPullRequests: () => Effect.succeed([]),
  getPullRequest: () => unavailableEffect<PullRequest>(),
  findPullRequestByGithubNumber: () => Effect.succeed(null),
  findProjectByGithubRepo: () => Effect.succeed(sampleProject),
  findIssueByGithubNumber: () => Effect.succeed(sampleIssue),
  upsertPullRequest: () => unavailableEffect<MutationResult<PullRequest>>(),
  updatePullRequestState: () => unavailableEffect<MutationResult<PullRequest>>(),
  updatePullRequestReviewState: () => unavailableEffect<MutationResult<PullRequest>>(),
  updatePullRequestCiStatus: () => unavailableEffect<MutationResult<PullRequest[]>>(),
  getSyncSince: () => unavailableEffect<SyncResponse>(),
  applyTriPush: () => unavailableEffect<TriPushResponse>(),
  listTokens: () => Effect.succeed([]),
  createToken: () => unavailableEffect<CreateTokenResponse>(),
  revokeToken: () => unavailableEffect<MutationResult<ApiTokenInfo>>(),
  verifyHash: () => Effect.succeed(null),
};

const JsonRpcResponseSchema = Schema.Struct({
  jsonrpc: Schema.String,
  id: Schema.Union([Schema.String, Schema.Number, Schema.Null]),
  result: Schema.optionalKey(
    Schema.Struct({
      protocolVersion: Schema.optionalKey(Schema.String),
      tools: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            name: Schema.String,
            description: Schema.optionalKey(Schema.String),
          }),
        ),
      ),
      content: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            type: Schema.String,
            text: Schema.String,
          }),
        ),
      ),
      serverInfo: Schema.optionalKey(
        Schema.Struct({
          name: Schema.String,
          version: Schema.String,
        }),
      ),
      isError: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  error: Schema.optionalKey(
    Schema.Struct({
      code: Schema.Number,
      message: Schema.String,
    }),
  ),
});

const makeMcpRequest = (payload: string): Request =>
  new Request("https://triathlon.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
  });

const decodeJsonRpcResponse = async (response: Response) =>
  Schema.decodeUnknownSync(JsonRpcResponseSchema)(await response.json());

describe("GitHub webhook signature verification", () => {
  it("accepts a valid sha256 signature", async () => {
    const payload = JSON.stringify({ action: "opened", number: 12 });
    const secret = "webhook-secret";
    const signature = await signWebhookPayload(payload, secret);
    const valid = await verifyWebhookSignature(payload, signature, secret);

    expect(valid).toBe(true);
  });

  it("rejects tampered payloads, wrong secrets, and missing signatures", async () => {
    const payload = JSON.stringify({ action: "opened", number: 12 });
    const secret = "webhook-secret";
    const signature = await signWebhookPayload(payload, secret);

    expect(await verifyWebhookSignature(`${payload} `, signature, secret)).toBe(false);
    expect(await verifyWebhookSignature(payload, signature, "other-secret")).toBe(false);
    expect(await verifyWebhookSignature(payload, null, secret)).toBe(false);
    expect(await verifyWebhookSignature(payload, "sha256=deadbeef", secret)).toBe(false);
  });
});

describe("PR issue reference extraction", () => {
  it("extracts matching project identifiers and numeric references", () => {
    const references = extractPrIssueReferences({
      text: "feat(TRI-12): fix #45, relates to TRI-12 and #45 plus TRI-3",
      projectKey: "TRI",
    });

    expect(references.identifiers).toEqual(["TRI-12", "TRI-3"]);
    expect(references.numbers).toEqual([45]);
  });

  it("filters identifiers from other projects when a project key is given", () => {
    const references = extractPrIssueReferences({
      text: "Fixes TRI-7 and OTHER-9 from branch tri-7",
      projectKey: "TRI",
    });

    expect(references.identifiers).toEqual(["TRI-7"]);
    expect(references.numbers).toEqual([]);
  });
});

describe("Auth token hashing and session signing", () => {
  it("hashes API tokens deterministically with SHA-256 hex", async () => {
    const first = await hashToken("tri_example_token");
    const second = await hashToken("tri_example_token");

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashToken("tri_other_token")).not.toBe(first);
  });

  it("signs and verifies session cookies and rejects tampering or expiry", async () => {
    const cookie = await signSession("roshan", "session-secret", 1000, 100);
    const verified = await verifySession(cookie, "session-secret", 1050);

    expect(verified?.login).toBe("roshan");
    expect(verified?.exp).toBe(1100);
    expect(await verifySession(cookie, "wrong-secret", 1050)).toBeNull();
    expect(await verifySession(`${cookie}x`, "session-secret", 1050)).toBeNull();
    expect(await verifySession(cookie, "session-secret", 1101)).toBeNull();
    expect(
      parseCookieHeader(`a=1; ${SESSION_COOKIE_NAME}=abc%2Edef; b=2`, SESSION_COOKIE_NAME),
    ).toBe("abc.def");
  });
});

describe("MCP JSON-RPC handling", () => {
  it("answers initialize requests", async () => {
    const response = await handleMcpRequest(
      makeMcpRequest(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "vitest", version: "1.0.0" },
          },
        }),
      ),
      fakeRepo,
      "test-actor",
    );

    const body = await decodeJsonRpcResponse(response);

    expect(response.status).toBe(200);
    expect(body.id).toBe(1);
    expect(body.result?.serverInfo?.name).toBe("triathlon");
    expect(body.result?.protocolVersion).toBe("2025-03-26");
  });

  it("accepts notifications/initialized with 202 and no body", async () => {
    const response = await handleMcpRequest(
      makeMcpRequest(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
      ),
      fakeRepo,
      "test-actor",
    );

    expect(response.status).toBe(202);
  });

  it("lists the expected tools", async () => {
    const response = await handleMcpRequest(
      makeMcpRequest(JSON.stringify({ jsonrpc: "2.0", id: "list", method: "tools/list" })),
      fakeRepo,
      "test-actor",
    );

    const body = await decodeJsonRpcResponse(response);
    const names = body.result?.tools?.map((tool) => tool.name) ?? [];

    expect(names).toContain("list_projects");
    expect(names).toContain("list_issues");
    expect(names).toContain("get_issue");
    expect(names).toContain("create_issue");
    expect(names).toContain("list_documents");
    expect(names).toContain("list_prs");
    expect(names).toContain("search_workspace");
    expect(names).toContain("list_cycles");
    expect(names).toContain("create_cycle");
    expect(names).toContain("list_inbox");
    expect(names).toContain("mark_inbox_read");
    expect(names.length).toBe(18);
  });

  it("dispatches tools/call for list_projects", async () => {
    const response = await handleMcpRequest(
      makeMcpRequest(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "list_projects", arguments: {} },
        }),
      ),
      fakeRepo,
      "test-actor",
    );

    const body = await decodeJsonRpcResponse(response);
    const text = body.result?.content?.[0]?.text ?? "";

    expect(response.status).toBe(200);
    expect(body.result?.isError).not.toBe(true);
    expect(text).toContain("Test Project");
  });

  it("returns a tool error result when a tool fails", async () => {
    const response = await handleMcpRequest(
      makeMcpRequest(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "get_issue", arguments: { id: "TRI-404" } },
        }),
      ),
      fakeRepo,
      "test-actor",
    );

    const body = await decodeJsonRpcResponse(response);
    const text = body.result?.content?.[0]?.text ?? "";

    expect(response.status).toBe(200);
    expect(body.result?.isError).toBe(true);
    expect(text).toContain("Not implemented in test double");
  });
});

type SqliteBindValue = string | number | bigint | null | Uint8Array;

const d1Meta = (lastRowId: number, changes: number) => ({
  duration: 0,
  size_after: 0,
  rows_read: 0,
  rows_written: 0,
  last_row_id: lastRowId,
  changed_db: changes > 0,
  changes,
});

class SqliteD1Statement {
  constructor(
    private readonly database: DatabaseSync,
    private readonly query: string,
    private readonly parameters: ReadonlyArray<SqliteBindValue> = [],
  ) {}

  bind(...values: SqliteBindValue[]): SqliteD1Statement {
    return new SqliteD1Statement(this.database, this.query, values);
  }

  async first<T = Record<string, SqliteBindValue>>(): Promise<T | null> {
    const row = this.database.prepare(this.query).get(...this.parameters);

    // SAFETY: node:sqlite returns the row shape selected by the SQL projection.
    return (row ?? null) as T | null;
  }

  async run<T = Record<string, SqliteBindValue>>(): Promise<D1Result<T>> {
    const result = this.database.prepare(this.query).run(...this.parameters);

    return {
      success: true,
      results: [],
      meta: d1Meta(Number(result.lastInsertRowid), Number(result.changes)),
    };
  }

  async all<T = Record<string, SqliteBindValue>>(): Promise<D1Result<T>> {
    const rows = this.database.prepare(this.query).all(...this.parameters);
    // SAFETY: node:sqlite returns row objects matching the requested row type.
    const results = rows as T[];

    return { success: true, results, meta: d1Meta(0, 0) };
  }

  raw<T = SqliteBindValue[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
  raw<T = SqliteBindValue[]>(options?: { columnNames?: false }): Promise<T[]>;
  async raw<T = SqliteBindValue[]>(options?: {
    columnNames?: boolean;
  }): Promise<T[] | [string[], ...T[]]> {
    const rows = this.database.prepare(this.query).all(...this.parameters);
    const values: T[] = [];

    for (const row of rows) {
      // SAFETY: node:sqlite row values match the selected SQLite columns.
      values.push(Object.values(row) as T);
    }

    if (options?.columnNames === true) {
      const columns = rows.length > 0 ? Object.keys(rows[0] ?? {}) : [];

      return [columns, ...values];
    }

    return values;
  }
}

class SqliteD1Database {
  constructor(private readonly database: DatabaseSync) {}

  prepare(query: string): D1PreparedStatement {
    // SAFETY: SqliteD1Statement implements the D1 prepared statement methods used by the repo.
    return new SqliteD1Statement(this.database, query) as D1PreparedStatement;
  }

  async batch<T = Record<string, SqliteBindValue>>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];

    this.database.exec("BEGIN");

    try {
      for (const statement of statements) {
        results.push(await statement.run<T>());
      }

      this.database.exec("COMMIT");

      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.database.exec(query);

    return { count: 1, duration: 0 };
  }

  withSession(): D1DatabaseSession {
    return this;
  }

  getBookmark(): string | null {
    return null;
  }

  async dump(): Promise<ArrayBuffer> {
    return new ArrayBuffer(0);
  }
}

const createSqliteD1 = (database: DatabaseSync): D1Database => new SqliteD1Database(database);

const freshRepo = () => {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec("PRAGMA foreign_keys = ON;");

  for (const file of [
    "0001_initial.sql",
    "0002_document_formats.sql",
    "0003_cycles_subissues_inbox_fts.sql",
    "0004_push_subscriptions.sql",
  ]) {
    const migrationUrl = new URL(`../migrations/${file}`, import.meta.url);
    const sql = readFileSync(migrationUrl.pathname, "utf8");

    sqlite.exec(sql);
  }

  const db = createSqliteD1(sqlite);

  return { repo: triRepoForDb(db), sqlite, db };
};

const run = <A, E>(effect: Effect.Effect<A, E>): Promise<A> => Effect.runPromise(effect);

describe("Cycles and rollover", () => {
  it("creates cycles, rolls over open issues, and completes the old cycle", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "CYC", name: "Cycle Test" }, "tester"));

    const cycleResult = await run(
      repo.createCycle(
        {
          projectId: project.value.id,
          name: "Sprint 1",
          startsAt: "2026-01-01T00:00:00.000Z",
          endsAt: "2026-01-14T00:00:00.000Z",
        },
        "tester",
      ),
    );

    const openIssue = await run(
      repo.createIssue(
        {
          projectId: project.value.id,
          title: "Open task",
          cycleId: cycleResult.value.id,
        },
        "tester",
      ),
    );

    const doneIssue = await run(
      repo.createIssue(
        {
          projectId: project.value.id,
          title: "Done task",
          status: "done",
          cycleId: cycleResult.value.id,
        },
        "tester",
      ),
    );

    const rollover = await run(repo.rolloverCycle(cycleResult.value.id, undefined, "tester"));

    expect(rollover.value.cycle.status).toBe("completed");
    expect(rollover.value.nextCycle.status).toBe("active");
    expect(rollover.value.movedIssueCount).toBe(1);

    const openAfter = await run(repo.getIssueEntity(openIssue.value.id));
    const doneAfter = await run(repo.getIssueEntity(doneIssue.value.id));

    expect(openAfter.cycleId).toBe(rollover.value.nextCycle.id);
    expect(doneAfter.cycleId).toBe(cycleResult.value.id);

    const cycles = await run(repo.listCycles({ projectId: project.value.id }));

    expect(cycles.length).toBe(2);

    const synced = await run(repo.getSyncSince(0, project.value.id));

    expect(synced.cycles.length).toBe(2);
    expect(synced.issues.length).toBe(2);
    expect(Array.isArray(synced.relations)).toBe(true);
    expect(Array.isArray(synced.inbox)).toBe(true);
  });

  it("rolls over into an explicitly provided next cycle", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "ROP", name: "Rollover" }, "tester"));

    const first = await run(
      repo.createCycle(
        {
          projectId: project.value.id,
          name: "Sprint A",
          startsAt: "2026-01-01T00:00:00.000Z",
          endsAt: "2026-01-14T00:00:00.000Z",
        },
        "tester",
      ),
    );

    const second = await run(
      repo.createCycle(
        {
          projectId: project.value.id,
          name: "Sprint B",
          startsAt: "2026-01-15T00:00:00.000Z",
          endsAt: "2026-01-28T00:00:00.000Z",
          status: "upcoming",
        },
        "tester",
      ),
    );

    const issue = await run(
      repo.createIssue(
        { projectId: project.value.id, title: "Carry over", cycleId: first.value.id },
        "tester",
      ),
    );

    const rollover = await run(repo.rolloverCycle(first.value.id, second.value.id, "tester"));
    const moved = await run(repo.getIssueEntity(issue.value.id));

    expect(rollover.value.nextCycle.id).toBe(second.value.id);
    expect(moved.cycleId).toBe(second.value.id);
  });
});

describe("Sub-issues and relations", () => {
  it("stores parent ids, filters sub-issues, and manages relations", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "REL", name: "Relations" }, "tester"));

    const parent = await run(
      repo.createIssue({ projectId: project.value.id, title: "Parent" }, "tester"),
    );

    const child = await run(
      repo.createIssue(
        { projectId: project.value.id, title: "Child", parentId: parent.value.id },
        "tester",
      ),
    );

    expect(child.value.parentId).toBe(parent.value.id);

    const children = await run(
      repo.listIssues({ projectId: project.value.id, parentId: parent.value.id }),
    );

    expect(children.map((issue) => issue.id)).toEqual([child.value.id]);

    const relation = await run(
      repo.createRelation(
        {
          sourceIssueId: parent.value.id,
          targetIssueId: child.value.id,
          kind: "blocks",
        },
        "tester",
      ),
    );

    const relations = await run(repo.listRelations(child.value.id));

    expect(relations.length).toBe(1);
    expect(relations[0]?.kind).toBe("blocks");
    expect(relations[0]?.sourceIssueId).toBe(parent.value.id);

    const synced = await run(repo.getSyncSince(0, project.value.id));

    expect(synced.relations.length).toBe(1);

    await run(repo.deleteRelation(relation.value.id, "tester"));
    expect((await run(repo.listRelations(parent.value.id))).length).toBe(0);
  });
});

// SAFETY: Push routes only access DB and auth bypass fields.
const pushEnvForDb = (db: D1Database): Env => ({
  DB: db,
  SYNC_HUB: {} as DurableObjectNamespace,
  ENVIRONMENT: "development",
  DEV_BYPASS_AUTH: "true",
});

describe("Web Push subscriptions", () => {
  it("reports push config based on VAPID configuration", async () => {
    const { db } = freshRepo();
    const app = createApp();
    const env = pushEnvForDb(db);

    const disabledResponse = await app.request(
      "https://triathlon.test/api/push/config",
      undefined,
      env,
    );

    expect(disabledResponse.status).toBe(200);

    const disabledConfig = Schema.decodeUnknownSync(PushConfigResponse)(
      await disabledResponse.json(),
    );

    expect(disabledConfig.enabled).toBe(false);
    expect(disabledConfig.publicKey).toBeNull();

    const enabledEnv: Env = {
      ...env,
      VAPID_PUBLIC_KEY: "test-public-key",
      VAPID_PRIVATE_KEY: "test-private-key",
    };

    const enabledResponse = await app.request(
      "https://triathlon.test/api/push/config",
      undefined,
      enabledEnv,
    );

    expect(enabledResponse.status).toBe(200);

    const enabledConfig = Schema.decodeUnknownSync(PushConfigResponse)(
      await enabledResponse.json(),
    );

    expect(enabledConfig.enabled).toBe(true);
    expect(enabledConfig.publicKey).toBe("test-public-key");
  });

  it("saves and removes a push subscription", async () => {
    const { db } = freshRepo();
    const app = createApp();
    const env = pushEnvForDb(db);

    const payload = {
      endpoint: "https://push.example.test/subscription-1",
      keys: {
        p256dh: "p256dh-key",
        auth: "auth-secret",
      },
    };

    const subscribeResponse = await app.request(
      "https://triathlon.test/api/push/subscribe",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "vitest-browser",
        },
        body: JSON.stringify(payload),
      },
      env,
    );

    expect(subscribeResponse.status).toBe(200);
    expect(await subscribeResponse.json()).toEqual({ ok: true });

    const firstRows = await listPushSubscriptions(db);

    expect(firstRows.length).toBe(1);
    expect(firstRows[0]?.endpoint).toBe(payload.endpoint);
    expect(firstRows[0]?.p256dh).toBe(payload.keys.p256dh);
    expect(firstRows[0]?.auth).toBe(payload.keys.auth);
    expect(firstRows[0]?.user_agent).toBe("vitest-browser");

    const duplicateResponse = await app.request(
      "https://triathlon.test/api/push/subscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...payload,
          keys: { p256dh: "updated-key", auth: "updated-auth" },
        }),
      },
      env,
    );

    expect(duplicateResponse.status).toBe(200);

    const updatedRows = await listPushSubscriptions(db);

    expect(updatedRows.length).toBe(1);
    expect(updatedRows[0]?.p256dh).toBe("updated-key");

    const unsubscribeResponse = await app.request(
      "https://triathlon.test/api/push/subscribe",
      {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: payload.endpoint }),
      },
      env,
    );

    expect(unsubscribeResponse.status).toBe(200);
    expect(await unsubscribeResponse.json()).toEqual({ ok: true });
    expect((await listPushSubscriptions(db)).length).toBe(0);
  });

  it("removes a subscription via the unsubscribe route and no-ops test pushes", async () => {
    const { db } = freshRepo();
    const app = createApp();
    const env = pushEnvForDb(db);

    await app.request(
      "https://triathlon.test/api/push/subscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          endpoint: "https://push.example.test/subscription-2",
          keys: { p256dh: "p256dh-key", auth: "auth-secret" },
        }),
      },
      env,
    );

    const unsubscribeResponse = await app.request(
      "https://triathlon.test/api/push/unsubscribe",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: "https://push.example.test/subscription-2" }),
      },
      env,
    );

    expect(unsubscribeResponse.status).toBe(200);
    expect(await unsubscribeResponse.json()).toEqual({ ok: true });
    expect((await listPushSubscriptions(db)).length).toBe(0);

    const testResponse = await app.request(
      "https://triathlon.test/api/push/test",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
      env,
    );

    expect(testResponse.status).toBe(200);
    expect(await testResponse.json()).toEqual({ ok: true, sent: 0, failed: 0, removed: 0 });
  });
});

describe("Inbox", () => {
  it("lists, marks read, marks all read, and deletes inbox items", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "INB", name: "Inbox" }, "tester"));

    const first = await run(
      repo.createInboxItem(
        {
          projectId: project.value.id,
          kind: "ci_failed",
          title: "CI failed",
          body: "Check failed",
          entityType: "pr",
          entityId: "pr-1",
        },
        "tester",
      ),
    );

    await run(
      repo.createInboxItem(
        {
          projectId: project.value.id,
          kind: "comment",
          title: "New comment",
          entityType: "issue",
          entityId: "issue-1",
        },
        "tester",
      ),
    );

    const all = await run(repo.listInbox({ projectId: project.value.id }));
    const unread = await run(repo.listInbox({ projectId: project.value.id, unreadOnly: true }));

    expect(all.length).toBe(2);
    expect(unread.length).toBe(2);

    const read = await run(repo.markInboxRead(first.value.id, "tester"));

    expect(read.value.readAt).not.toBeNull();
    expect(
      (await run(repo.listInbox({ projectId: project.value.id, unreadOnly: true }))).length,
    ).toBe(1);

    const readAll = await run(repo.markAllInboxRead(project.value.id, "tester"));

    expect(readAll.value).toBe(1);
    expect(
      (await run(repo.listInbox({ projectId: project.value.id, unreadOnly: true }))).length,
    ).toBe(0);

    await run(repo.deleteInboxItem(first.value.id, "tester"));
    expect((await run(repo.listInbox({ projectId: project.value.id }))).length).toBe(1);
  });
});

describe("Workspace search", () => {
  it("indexes issues, comments, and documents and searches with FTS5", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "SRCH", name: "Search" }, "tester"));

    const issue = await run(
      repo.createIssue(
        {
          projectId: project.value.id,
          title: "Fix login timeout",
          bodyMd: "Users cannot login when session expires",
        },
        "tester",
      ),
    );

    await run(
      repo.createDocument(
        {
          projectId: project.value.id,
          title: "Login guide",
          bodyMd: "How to debug login issues",
        },
        "tester",
      ),
    );
    await run(
      repo.addComment({ issueId: issue.value.id, bodyMd: "Login regression noted" }, "tester"),
    );

    const hits: SearchHit[] = await run(repo.searchWorkspace("login", project.value.id, 20));
    const types = new Set(hits.map((hit) => hit.entityType));

    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(types.has("issue")).toBe(true);
    expect(types.has("comment")).toBe(true);
    expect(types.has("document")).toBe(true);

    const issueHit = hits.find((hit) => hit.entityType === "issue");

    expect(issueHit?.identifier).toBe(issue.value.identifier);

    const special = await run(repo.searchWorkspace("C++ (beta)!", project.value.id));

    expect(Array.isArray(special)).toBe(true);

    const empty = await run(repo.searchWorkspace("   ", project.value.id));

    expect(empty).toEqual([]);
  });

  it("removes deleted entities and updates changed titles in the index", async () => {
    const { repo } = freshRepo();
    const project = await run(repo.createProject({ key: "IDX", name: "Index" }, "tester"));

    const issue = await run(
      repo.createIssue(
        { projectId: project.value.id, title: "Original zebra", bodyMd: "zebra body" },
        "tester",
      ),
    );

    const updated = await run(
      repo.updateIssue(
        issue.value.id,
        { title: "Renamed quokka", bodyMd: "quokka body" },
        "tester",
      ),
    );

    expect(updated.value.title).toBe("Renamed quokka");
    expect((await run(repo.searchWorkspace("zebra", project.value.id))).length).toBe(0);
    expect((await run(repo.searchWorkspace("quokka", project.value.id))).length).toBe(1);

    await run(repo.deleteIssue(issue.value.id, "tester"));
    expect((await run(repo.searchWorkspace("quokka", project.value.id))).length).toBe(0);
  });
});

describe("GitHub webhook inbox notifications", () => {
  it("creates inbox items for comments, CI failures, and PR reviews", async () => {
    const { repo } = freshRepo();

    const project = await run(
      repo.createProject({ key: "WH", name: "Webhook Project", githubRepo: "acme/app" }, "tester"),
    );

    const issue = await run(
      repo.createIssue(
        {
          projectId: project.value.id,
          title: "Webhook issue",
          githubIssueNumber: 5,
          githubSyncEnabled: false,
        },
        "tester",
      ),
    );

    const pr = {
      number: 9,
      title: "Test PR",
      body: "PR body",
      state: "open",
      draft: false,
      head: { ref: "feature", sha: "abc123" },
      base: { ref: "main" },
      user: { login: "octocat" },
    };

    const repository = { full_name: "acme/app" };

    const issueComment = await run(
      processGitHubWebhook(
        repo,
        "issue_comment",
        JSON.stringify({
          action: "created",
          issue: { number: 5, title: "Webhook issue", state: "open" },
          comment: { id: 101, body: "Please check this", user: { login: "reviewer" } },
          repository,
        }),
      ),
    );

    expect(issueComment.handled).toBe(true);

    const checkRun = await run(
      processGitHubWebhook(
        repo,
        "check_run",
        JSON.stringify({
          action: "completed",
          check_run: {
            name: "unit-tests",
            status: "completed",
            conclusion: "failure",
            head_sha: "abc123",
          },
          repository,
        }),
      ),
    );

    expect(checkRun.handled).toBe(true);

    const reviewRequested = await run(
      processGitHubWebhook(
        repo,
        "pull_request",
        JSON.stringify({
          action: "review_requested",
          pull_request: pr,
          repository,
        }),
      ),
    );

    expect(reviewRequested.handled).toBe(true);

    const reviewSubmitted = await run(
      processGitHubWebhook(
        repo,
        "pull_request_review",
        JSON.stringify({
          action: "submitted",
          review: { state: "approved", body: "Looks good", user: { login: "reviewer" } },
          pull_request: pr,
          repository,
        }),
      ),
    );

    expect(reviewSubmitted.handled).toBe(true);

    const reviewComment = await run(
      processGitHubWebhook(
        repo,
        "pull_request_review_comment",
        JSON.stringify({
          action: "created",
          comment: { id: 202, body: "Nit here", user: { login: "reviewer" } },
          pull_request: pr,
          repository,
        }),
      ),
    );

    expect(reviewComment.handled).toBe(true);

    const inbox = await run(repo.listInbox({ projectId: project.value.id }));
    const kinds = new Set(inbox.map((item) => item.kind));

    expect(inbox.length).toBe(5);
    expect(kinds.has("comment")).toBe(true);
    expect(kinds.has("ci_failed")).toBe(true);
    expect(kinds.has("pr_review_requested")).toBe(true);

    const commentItem = inbox.find((item) => item.kind === "comment");
    const ciItem = inbox.find((item) => item.kind === "ci_failed");

    expect(commentItem).toBeDefined();
    expect(ciItem?.title).toContain("CI failed");
    expect(issue.value.projectId).toBe(project.value.id);
  });
});

interface StoredR2Object {
  readonly bytes: Uint8Array;
  readonly contentType: string | undefined;
}

const r2Objects = new Map<string, StoredR2Object>();

class MemoryR2Bucket {
  async put(
    key: string,
    value: Uint8Array,
    options?: { readonly httpMetadata?: { readonly contentType?: string } },
  ): Promise<R2Object | null> {
    r2Objects.set(key, {
      bytes: new Uint8Array(value),
      contentType: options?.httpMetadata?.contentType,
    });

    return null;
  }

  async get(key: string): Promise<R2ObjectBody | null> {
    const entry = r2Objects.get(key);

    if (entry === undefined) return null;

    // SAFETY: GET /api/attachments/:id only reads object.body, object.size, and object.httpMetadata.
    return {
      key,
      size: entry.bytes.byteLength,
      httpMetadata: { contentType: entry.contentType },
      body: new Response(entry.bytes).body,
    } as R2ObjectBody;
  }

  async delete(keys: string | string[]): Promise<void> {
    const list = Array.isArray(keys) ? keys : [keys];

    for (const key of list) r2Objects.delete(key);
  }
}

// SAFETY: Attachment routes only access DOCS_BUCKET and auth bypass fields.
const attachmentEnv: Env = {
  DB: {} as D1Database,
  DOCS_BUCKET: new MemoryR2Bucket() as R2Bucket,
  SYNC_HUB: {} as DurableObjectNamespace,
  ENVIRONMENT: "development",
  DEV_BYPASS_AUTH: "true",
};

describe("R2 image attachments", () => {
  it("rejects non-image uploads and empty files with 400", async () => {
    const app = createApp();
    const textForm = new FormData();

    textForm.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));

    const textResponse = await app.request(
      "https://triathlon.test/api/attachments",
      { method: "POST", body: textForm },
      attachmentEnv,
    );

    expect(textResponse.status).toBe(400);

    const emptyForm = new FormData();

    emptyForm.append("file", new File([], "empty.png", { type: "image/png" }));

    const emptyResponse = await app.request(
      "https://triathlon.test/api/attachments",
      { method: "POST", body: emptyForm },
      attachmentEnv,
    );

    expect(emptyResponse.status).toBe(400);
  });

  it("stores PNG uploads in R2 and streams them back with private caching", async () => {
    r2Objects.clear();
    const app = createApp();

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);

    const form = new FormData();

    form.append("file", new File([pngBytes], "diagram.png", { type: "image/png" }));

    const uploadResponse = await app.request(
      "https://triathlon.test/api/attachments",
      { method: "POST", body: form },
      attachmentEnv,
    );

    expect(uploadResponse.status).toBe(201);

    const uploaded = Schema.decodeUnknownSync(Attachment)(await uploadResponse.json());

    expect(uploaded.id).toMatch(/^[0-9a-f-]+\.png$/iu);
    expect(uploaded.url).toBe(`/api/attachments/${uploaded.id}`);
    expect(uploaded.filename).toBe("diagram.png");
    expect(uploaded.contentType).toBe("image/png");
    expect(uploaded.byteSize).toBe(pngBytes.byteLength);
    expect(r2Objects.has(`attachments/${uploaded.id}`)).toBe(true);

    const getResponse = await app.request(
      `https://triathlon.test${uploaded.url}`,
      undefined,
      attachmentEnv,
    );

    expect(getResponse.status).toBe(200);
    expect(getResponse.headers.get("content-type")).toBe("image/png");
    expect(getResponse.headers.get("content-length")).toBe(String(pngBytes.byteLength));
    expect(getResponse.headers.get("cache-control")).toBe("private, max-age=86400");

    const downloaded = new Uint8Array(await getResponse.arrayBuffer());

    expect([...downloaded]).toEqual([...pngBytes]);

    const missingResponse = await app.request(
      "https://triathlon.test/api/attachments/00000000-0000-0000-0000-000000000000.png",
      undefined,
      attachmentEnv,
    );

    expect(missingResponse.status).toBe(404);
  });

  it("requires authentication for attachment retrieval", async () => {
    const app = createApp();

    // SAFETY: The auth test only needs an environment without dev auth bypass.
    const protectedEnv: Env = {
      ...attachmentEnv,
      ENVIRONMENT: "production",
      DEV_BYPASS_AUTH: "false",
      GITHUB_OAUTH_CLIENT_SECRET: "configured-secret",
    };

    const response = await app.request(
      "https://triathlon.test/api/attachments/00000000-0000-0000-0000-000000000000.png",
      undefined,
      protectedEnv,
    );

    expect(response.status).toBe(401);
  });
});
