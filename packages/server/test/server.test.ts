import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { NotFoundError } from "@triathlon/protocol";

import type {
  ApiTokenInfo,
  CreateTokenResponse,
  Document,
  DocumentLink,
  Issue,
  IssueComment,
  IssueDetailResponse,
  Project,
  PullRequest,
  SyncResponse,
  TriPushResponse,
} from "@triathlon/protocol";

import {
  hashToken,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  signSession,
  verifySession,
} from "../src/auth.ts";
import {
  extractPrIssueReferences,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../src/github.ts";
import { handleMcpRequest } from "../src/mcp.ts";
import type { DocumentWithLinks, MutationResult, TriRepoService } from "../src/repo.ts";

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
    expect(names.length).toBe(13);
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
