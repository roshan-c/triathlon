import type {
  ApiTokenInfo,
  AuthMeResponse,
  CreateDocumentInput,
  CreateIssueInput,
  CreateProjectInput,
  CreateTokenInput,
  CreateTokenResponse,
  Document,
  GitHubAppInfoResponse,
  GitHubSyncBackfillResponse,
  Issue,
  IssueComment,
  IssueDetailResponse,
  LinkDocumentIssueInput,
  MergePrInput,
  PrDetailResponse,
  Project,
  PullRequest,
  SubmitPrReviewInput,
  SyncResponse,
  UpdateDocumentInput,
  UpdateIssueInput,
  UpdateProjectInput,
} from "@triathlon/protocol";

export type MergeMethod = MergePrInput["method"];

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface ApiErrorPayload {
  error?: string;
  message?: string;
}

type ProjectPayload = Project | { project: Project };

type ProjectListPayload = Project[] | { projects: Project[] };

type IssuePayload = Issue | { issue: Issue };

type IssueListPayload = Issue[] | { issues: Issue[] };

type IssueCommentPayload = IssueComment | { comment: IssueComment };

type DocumentPayload = Document | { document: Document };

type DocumentListPayload = Document[] | { documents: Document[] };

type PrListPayload = PullRequest[] | { pullRequests: PullRequest[] };

type TokenListPayload = ApiTokenInfo[] | { tokens: ApiTokenInfo[] };

function headersFor(hasBody: boolean): Headers {
  const headers = new Headers();
  headers.set("accept", "application/json");

  if (hasBody) headers.set("content-type", "application/json");

  return headers;
}

function jsonInit(method: string, body: string): RequestInit {
  return {
    method,
    headers: headersFor(true),
    body,
  };
}

function getInit(): RequestInit {
  return { headers: headersFor(false) };
}

function unwrapProject(payload: ProjectPayload): Project {
  if ("project" in payload) return payload.project;

  return payload;
}

function unwrapProjectList(payload: ProjectListPayload): Project[] {
  if (Array.isArray(payload)) return payload;

  return payload.projects;
}

function unwrapIssue(payload: IssuePayload): Issue {
  if ("issue" in payload) return payload.issue;

  return payload;
}

function unwrapIssueList(payload: IssueListPayload): Issue[] {
  if (Array.isArray(payload)) return payload;

  return payload.issues;
}

function unwrapIssueComment(payload: IssueCommentPayload): IssueComment {
  if ("comment" in payload) return payload.comment;

  return payload;
}

function unwrapDocument(payload: DocumentPayload): Document {
  if ("document" in payload) return payload.document;

  return payload;
}

function unwrapDocumentList(payload: DocumentListPayload): Document[] {
  if (Array.isArray(payload)) return payload;

  return payload.documents;
}

function unwrapPrList(payload: PrListPayload): PullRequest[] {
  if (Array.isArray(payload)) return payload;

  return payload.pullRequests;
}

async function readErrorMessage(response: Response): Promise<string> {
  const text = await response.text();

  if (text.length === 0) return `${response.status} ${response.statusText}`;

  try {
    // SAFETY: Error responses from the Triathlon API are JSON objects with an optional error or message string.
    const payload = JSON.parse(text) as ApiErrorPayload;
    const message = payload.error ?? payload.message;

    if (message !== undefined && message.length > 0) return message;
  } catch {
    // Fall back to the raw response text below.
  }

  return text.slice(0, 300);
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);

  if (!response.ok) {
    const message = await readErrorMessage(response);
    throw new ApiError(message, response.status);
  }

  return response;
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  const text = await response.text();

  if (text.length === 0) throw new ApiError("Expected a JSON response body", response.status);

  // SAFETY: Response payloads are produced by the Triathlon API and match the declared @triathlon/protocol type.
  return JSON.parse(text) as T;
}

export async function requestVoid(path: string, init?: RequestInit): Promise<void> {
  const response = await send(path, init);
  await response.text();
}

export function getAuthMe(): Promise<AuthMeResponse> {
  return requestJson<AuthMeResponse>("/api/auth/me", getInit());
}

export function logout(): Promise<void> {
  return requestVoid("/api/auth/logout", { method: "POST", headers: headersFor(false) });
}

export async function listTokens(): Promise<ApiTokenInfo[]> {
  const payload = await requestJson<TokenListPayload>("/api/tokens", getInit());

  if (Array.isArray(payload)) return payload;

  return payload.tokens;
}

export function createToken(input: CreateTokenInput): Promise<CreateTokenResponse> {
  return requestJson<CreateTokenResponse>("/api/tokens", jsonInit("POST", JSON.stringify(input)));
}

export function deleteToken(tokenId: string): Promise<void> {
  return requestVoid(`/api/tokens/${encodeURIComponent(tokenId)}`, {
    method: "DELETE",
    headers: headersFor(false),
  });
}

export function getSync(since: number): Promise<SyncResponse> {
  return requestJson<SyncResponse>(`/api/sync?since=${since}`, getInit());
}

export async function listProjects(): Promise<Project[]> {
  const payload = await requestJson<ProjectListPayload>("/api/projects", getInit());

  return unwrapProjectList(payload);
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  const payload = await requestJson<ProjectPayload>(
    "/api/projects",
    jsonInit("POST", JSON.stringify(input)),
  );

  return unwrapProject(payload);
}

export async function updateProject(
  projectId: string,
  patch: UpdateProjectInput,
): Promise<Project> {
  const payload = await requestJson<ProjectPayload>(
    `/api/projects/${encodeURIComponent(projectId)}`,
    jsonInit("PATCH", JSON.stringify(patch)),
  );

  return unwrapProject(payload);
}

export function deleteProject(projectId: string): Promise<void> {
  return requestVoid(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    headers: headersFor(false),
  });
}

export function getGitHubAppInfo(): Promise<GitHubAppInfoResponse> {
  return requestJson<GitHubAppInfoResponse>("/api/github/app", getInit());
}

export function syncProjectGitHub(projectId: string): Promise<GitHubSyncBackfillResponse> {
  return requestJson<GitHubSyncBackfillResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/github-sync`,
    jsonInit("POST", "{}"),
  );
}

export async function listIssues(): Promise<Issue[]> {
  const payload = await requestJson<IssueListPayload>("/api/issues", getInit());

  return unwrapIssueList(payload);
}

export async function createIssue(input: CreateIssueInput): Promise<Issue> {
  const payload = await requestJson<IssuePayload>(
    "/api/issues",
    jsonInit("POST", JSON.stringify(input)),
  );

  return unwrapIssue(payload);
}

export function getIssueDetail(issueId: string): Promise<IssueDetailResponse> {
  return requestJson<IssueDetailResponse>(`/api/issues/${encodeURIComponent(issueId)}`, getInit());
}

export async function updateIssue(issueId: string, patch: UpdateIssueInput): Promise<Issue> {
  const payload = await requestJson<IssuePayload>(
    `/api/issues/${encodeURIComponent(issueId)}`,
    jsonInit("PATCH", JSON.stringify(patch)),
  );

  return unwrapIssue(payload);
}

export function deleteIssue(issueId: string): Promise<void> {
  return requestVoid(`/api/issues/${encodeURIComponent(issueId)}`, {
    method: "DELETE",
    headers: headersFor(false),
  });
}

export async function createIssueComment(
  issueId: string,
  bodyMd: string,
  author?: string,
): Promise<IssueComment> {
  const body = author === undefined ? { bodyMd } : { bodyMd, author };

  const payload = await requestJson<IssueCommentPayload>(
    `/api/issues/${encodeURIComponent(issueId)}/comments`,
    jsonInit("POST", JSON.stringify(body)),
  );

  return unwrapIssueComment(payload);
}

export async function listDocuments(): Promise<Document[]> {
  const payload = await requestJson<DocumentListPayload>("/api/documents", getInit());

  return unwrapDocumentList(payload);
}

export async function createDocument(input: CreateDocumentInput): Promise<Document> {
  const payload = await requestJson<DocumentPayload>(
    "/api/documents",
    jsonInit("POST", JSON.stringify(input)),
  );

  return unwrapDocument(payload);
}

export async function getDocument(documentId: string): Promise<Document> {
  const payload = await requestJson<DocumentPayload>(
    `/api/documents/${encodeURIComponent(documentId)}`,
    getInit(),
  );

  return unwrapDocument(payload);
}

export async function updateDocument(
  documentId: string,
  patch: UpdateDocumentInput,
): Promise<Document> {
  const payload = await requestJson<DocumentPayload>(
    `/api/documents/${encodeURIComponent(documentId)}`,
    jsonInit("PATCH", JSON.stringify(patch)),
  );

  return unwrapDocument(payload);
}

export function deleteDocument(documentId: string): Promise<void> {
  return requestVoid(`/api/documents/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
    headers: headersFor(false),
  });
}

export interface UploadDocumentInput {
  projectId: string;
  file: File;
  title?: string;
  slug?: string;
  parentId?: string | null;
}

export async function uploadDocument(input: UploadDocumentInput): Promise<Document> {
  const formData = new FormData();

  formData.append("projectId", input.projectId);
  formData.append("file", input.file);

  if (input.title !== undefined && input.title.trim().length > 0) {
    formData.append("title", input.title.trim());
  }

  if (input.slug !== undefined && input.slug.trim().length > 0) {
    formData.append("slug", input.slug.trim());
  }

  if (input.parentId !== undefined && input.parentId !== null) {
    formData.append("parentId", input.parentId);
  }

  const payload = await requestJson<DocumentPayload>("/api/documents/upload", {
    method: "POST",
    body: formData,
  });

  return unwrapDocument(payload);
}

export async function getDocumentContent(documentId: string): Promise<string> {
  const response = await send(`/api/documents/${encodeURIComponent(documentId)}/content`, {
    headers: { accept: "*/*" },
  });

  return response.text();
}

export async function updateDocumentContent(
  documentId: string,
  content: string | File,
): Promise<Document> {
  if (content instanceof File) {
    const formData = new FormData();
    formData.append("file", content);

    const payload = await requestJson<DocumentPayload>(
      `/api/documents/${encodeURIComponent(documentId)}/content`,
      {
        method: "PUT",
        body: formData,
      },
    );

    return unwrapDocument(payload);
  }

  const payload = await requestJson<DocumentPayload>(
    `/api/documents/${encodeURIComponent(documentId)}/content`,
    {
      method: "PUT",
      headers: {
        accept: "application/json",
        "content-type": "text/html; charset=utf-8",
      },
      body: content,
    },
  );

  return unwrapDocument(payload);
}

export function linkDocumentIssue(documentId: string, issueId: string): Promise<void> {
  const input: LinkDocumentIssueInput = { documentId, issueId };

  return requestVoid("/api/documents/links", jsonInit("POST", JSON.stringify(input)));
}

export function unlinkDocumentIssue(documentId: string, issueId: string): Promise<void> {
  const input: LinkDocumentIssueInput = { documentId, issueId };
  const query = `documentId=${encodeURIComponent(documentId)}&issueId=${encodeURIComponent(issueId)}`;

  return requestVoid(`/api/documents/links?${query}`, jsonInit("DELETE", JSON.stringify(input)));
}

export async function listPrs(): Promise<PullRequest[]> {
  const payload = await requestJson<PrListPayload>("/api/prs", getInit());

  return unwrapPrList(payload);
}

export function getPrDetail(prId: string): Promise<PrDetailResponse> {
  return requestJson<PrDetailResponse>(`/api/prs/${encodeURIComponent(prId)}`, getInit());
}

export function submitPrReview(prId: string, input: SubmitPrReviewInput): Promise<void> {
  return requestVoid(
    `/api/prs/${encodeURIComponent(prId)}/reviews`,
    jsonInit("POST", JSON.stringify(input)),
  );
}

export function mergePr(prId: string, method: MergeMethod): Promise<void> {
  const input: MergePrInput = { method };

  return requestVoid(
    `/api/prs/${encodeURIComponent(prId)}/merge`,
    jsonInit("POST", JSON.stringify(input)),
  );
}

export function rebasePr(prId: string): Promise<void> {
  return requestVoid(`/api/prs/${encodeURIComponent(prId)}/rebase`, {
    method: "POST",
    headers: headersFor(false),
  });
}

export function rerunPrChecks(prId: string): Promise<void> {
  return requestVoid(`/api/prs/${encodeURIComponent(prId)}/rerun-checks`, {
    method: "POST",
    headers: headersFor(false),
  });
}
