import type {
  ApiTokenInfo,
  AuthMeResponse,
  CreateCycleInput,
  CreateDocumentInput,
  CreateIssueInput,
  CreateIssueRelationInput,
  CreateProjectInput,
  CreateTokenInput,
  CreateTokenResponse,
  Cycle,
  Document,
  DocumentLink,
  GitHubAppInfoResponse,
  InboxItem,
  Issue,
  IssueComment,
  IssueDetailResponse,
  IssueRelation,
  MergePrInput,
  PrDetailResponse,
  PrDiffFile,
  PrCheckRun,
  PrReviewComment,
  Project,
  PullRequest,
  SearchHit,
  SubmitPrReviewInput,
  SyncResponse,
  UpdateCycleInput,
  UpdateDocumentInput,
  UpdateIssueInput,
  UpdateProjectInput,
} from "@triathlon/protocol";

interface DemoComment extends IssueComment {
  readonly issueId: string;
}

interface DemoState {
  seq: number;
  projects: Project[];
  issues: Issue[];
  cycles: Cycle[];
  relations: IssueRelation[];
  inbox: InboxItem[];
  documents: Document[];
  documentLinks: DocumentLink[];
  pullRequests: PullRequest[];
  comments: DemoComment[];
  prDetails: Map<string, PrDetailResponse>;
  tokens: ApiTokenInfo[];
}

interface DemoCommentBody {
  readonly author?: string;
  readonly bodyMd?: string;
}

interface DemoRolloverBody {
  readonly nextCycleId?: string | null;
}

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const hoursAgo = (hours: number): string => minutesAgo(hours * 60);

const daysAgo = (days: number): string => hoursAgo(days * 24);

const daysFromNow = (days: number): string => hoursAgo(-days * 24);

const nowIso = (): string => new Date().toISOString();

export function isDemoMode(): boolean {
  const { pathname, search } = window.location;

  if (pathname === "/demo" || pathname === "/demo/") return true;

  return new URLSearchParams(search).get("demo") === "1";
}

const DEMO_DIFF_TEXT = [
  "diff --git a/packages/server/src/app.ts b/packages/server/src/app.ts",
  "index 3a1b2c3..4d5e6f7 100644",
  "--- a/packages/server/src/app.ts",
  "+++ b/packages/server/src/app.ts",
  "@@ -1,5 +1,11 @@",
  ' import { Hono } from "hono";',
  " ",
  " const app = new Hono();",
  " ",
  "+const IMAGE_TYPES = new Map([",
  '+  ["image/png", "png"],',
  '+  ["image/jpeg", "jpg"],',
  "+]);",
  "+const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;",
  "+",
  " export default app;",
  "diff --git a/packages/web/src/lib/demo.ts b/packages/web/src/lib/demo.ts",
  "new file mode 100644",
  "index 0000000..c4d5e6f",
  "--- /dev/null",
  "+++ b/packages/web/src/lib/demo.ts",
  "@@ -0,0 +1,6 @@",
  "+export function isDemoMode(): boolean {",
  "+  const { pathname, search } = window.location;",
  '+  return pathname === "/demo" || new URLSearchParams(search).get("demo") === "1";',
  "+}",
  "+",
  '+export const DEMO_LINK = "https://github.com/roshan-c/triathlon";',
].join("\n");

const DEMO_PR_FILES: PrDiffFile[] = [
  {
    filename: "packages/server/src/app.ts",
    status: "modified",
    additions: 6,
    deletions: 0,
    previousFilename: null,
    patch: [
      "@@ -1,5 +1,11 @@",
      ' import { Hono } from "hono";',
      " ",
      " const app = new Hono();",
      " ",
      "+const IMAGE_TYPES = new Map([",
      '+  ["image/png", "png"],',
      '+  ["image/jpeg", "jpg"],',
      "+]);",
      "+const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;",
      "+",
      " export default app;",
    ].join("\n"),
  },
  {
    filename: "packages/web/src/lib/demo.ts",
    status: "added",
    additions: 6,
    deletions: 0,
    previousFilename: null,
    patch: [
      "@@ -0,0 +1,6 @@",
      "+export function isDemoMode(): boolean {",
      "+  const { pathname, search } = window.location;",
      '+  return pathname === "/demo" || new URLSearchParams(search).get("demo") === "1";',
      "+}",
      "+",
      '+export const DEMO_LINK = "https://github.com/roshan-c/triathlon";',
    ].join("\n"),
  },
];

const DEMO_PR_CHECKS: PrCheckRun[] = [
  {
    id: 1,
    name: "typecheck",
    status: "completed",
    conclusion: "success",
    htmlUrl: null,
  },
  {
    id: 2,
    name: "vitest",
    status: "completed",
    conclusion: "success",
    htmlUrl: null,
  },
  {
    id: 3,
    name: "oxlint",
    status: "completed",
    conclusion: "success",
    htmlUrl: null,
  },
];

const createDemoState = (): DemoState => {
  const projectTriathlon: Project = {
    id: "demo-project-triathlon",
    key: "TRI",
    name: "Triathlon",
    githubRepo: "roshan-c/triathlon",
    githubInstallationId: 42001,
    createdAt: daysAgo(90),
    updatedAt: minutesAgo(12),
  };

  const projectAtlas: Project = {
    id: "demo-project-atlas",
    key: "ATL",
    name: "Atlas Web",
    githubRepo: "roshan-c/atlas-web",
    githubInstallationId: 42002,
    createdAt: daysAgo(45),
    updatedAt: daysAgo(2),
  };

  const cycleSix: Cycle = {
    id: "demo-cycle-6",
    projectId: projectTriathlon.id,
    number: 6,
    name: "Cycle 6 · Polish",
    startsAt: daysAgo(21),
    endsAt: daysAgo(7),
    status: "completed",
    createdAt: daysAgo(28),
    updatedAt: daysAgo(7),
  };

  const cycleSeven: Cycle = {
    id: "demo-cycle-7",
    projectId: projectTriathlon.id,
    number: 7,
    name: "Cycle 7 · v4.1 Release",
    startsAt: daysAgo(5),
    endsAt: daysFromNow(9),
    status: "active",
    createdAt: daysAgo(8),
    updatedAt: minutesAgo(30),
  };

  const issues: Issue[] = [
    {
      id: "demo-issue-tri-1",
      projectId: projectTriathlon.id,
      parentId: null,
      cycleId: cycleSeven.id,
      number: 1,
      identifier: "TRI-1",
      title: "Ship R2 image attachments",
      bodyMd: [
        "Upload PNG, JPEG, WebP, GIF, and AVIF images to Cloudflare R2 and stream them back through an authenticated route.",
        "",
        "## Acceptance criteria",
        "",
        "- [x] `POST /api/attachments` validates MIME type and the 10 MB limit",
        "- [x] `GET /api/attachments/:id` streams from R2 with private caching",
        "- [x] Paste and drop images inside Markdown editors",
      ].join("\n"),
      status: "done",
      priority: "high",
      labels: ["r2", "web"],
      githubIssueNumber: 12,
      githubSyncEnabled: true,
      revision: 3,
      createdAt: daysAgo(12),
      updatedAt: hoursAgo(3),
    },
    {
      id: "demo-issue-tri-2",
      projectId: projectTriathlon.id,
      parentId: null,
      cycleId: cycleSeven.id,
      number: 2,
      identifier: "TRI-2",
      title: "Launch interactive /demo mode",
      bodyMd: [
        "Add a read-only public demo at `/demo` with a seeded workspace and zero network calls.",
        "",
        "Try opening the command palette with `⌘K` and jumping between issues, cycles, and PRs.",
      ].join("\n"),
      status: "in_progress",
      priority: "urgent",
      labels: ["web", "dx"],
      githubIssueNumber: 13,
      githubSyncEnabled: true,
      revision: 4,
      createdAt: daysAgo(9),
      updatedAt: minutesAgo(12),
    },
    {
      id: "demo-issue-tri-3",
      projectId: projectTriathlon.id,
      parentId: "demo-issue-tri-1",
      cycleId: cycleSeven.id,
      number: 3,
      identifier: "TRI-3",
      title: "Add inline image paste & drop",
      bodyMd: [
        "Pasting or dropping an image into a Markdown textarea should upload it and insert `![filename](/api/attachments/<id>)` at the cursor.",
        "",
        "The shared Markdown renderer should display images with a subtle border and rounded corners.",
      ].join("\n"),
      status: "in_review",
      priority: "medium",
      labels: ["web", "editor"],
      githubIssueNumber: null,
      githubSyncEnabled: false,
      revision: 2,
      createdAt: daysAgo(6),
      updatedAt: minutesAgo(42),
    },
    {
      id: "demo-issue-tri-4",
      projectId: projectTriathlon.id,
      parentId: "demo-issue-tri-2",
      cycleId: cycleSeven.id,
      number: 4,
      identifier: "TRI-4",
      title: "Tune FTS5 search snippets",
      bodyMd:
        "Keep command palette results concise by trimming snippets around the first matched term.",
      status: "todo",
      priority: "medium",
      labels: ["search"],
      githubIssueNumber: null,
      githubSyncEnabled: false,
      revision: 1,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(1),
    },
    {
      id: "demo-issue-tri-5",
      projectId: projectTriathlon.id,
      parentId: null,
      cycleId: cycleSix.id,
      number: 5,
      identifier: "TRI-5",
      title: "Harden GitHub webhook retries",
      bodyMd:
        "Verified webhook signature checks and idempotent inbox notifications for comments, CI failures, and review requests.",
      status: "done",
      priority: "high",
      labels: ["server", "github"],
      githubIssueNumber: 11,
      githubSyncEnabled: true,
      revision: 5,
      createdAt: daysAgo(20),
      updatedAt: daysAgo(8),
    },
    {
      id: "demo-issue-atl-1",
      projectId: projectAtlas.id,
      parentId: null,
      cycleId: null,
      number: 1,
      identifier: "ATL-1",
      title: "Swipe gestures on iOS client",
      bodyMd:
        "Add swipe actions for triage, edge swipe-back navigation, and haptic feedback on the native iOS client.",
      status: "backlog",
      priority: "low",
      labels: ["ios", "native"],
      githubIssueNumber: null,
      githubSyncEnabled: false,
      revision: 1,
      createdAt: daysAgo(3),
      updatedAt: daysAgo(2),
    },
  ];

  const relations: IssueRelation[] = [
    {
      id: "demo-relation-1",
      sourceIssueId: "demo-issue-tri-2",
      targetIssueId: "demo-issue-tri-3",
      kind: "blocks",
      createdAt: daysAgo(3),
    },
    {
      id: "demo-relation-2",
      sourceIssueId: "demo-issue-tri-1",
      targetIssueId: "demo-issue-tri-2",
      kind: "relates_to",
      createdAt: daysAgo(2),
    },
  ];

  const inbox: InboxItem[] = [
    {
      id: "demo-inbox-1",
      projectId: projectTriathlon.id,
      kind: "pr_review_requested",
      title: "Review requested on #42",
      body: "feat(web): add /demo mode and R2 image attachments",
      entityType: "pr",
      entityId: "demo-pr-42",
      readAt: null,
      createdAt: minutesAgo(18),
    },
    {
      id: "demo-inbox-2",
      projectId: projectTriathlon.id,
      kind: "comment",
      title: "Maya commented on TRI-3",
      body: "The paste handler works in both split and edit modes now.",
      entityType: "issue",
      entityId: "demo-issue-tri-3",
      readAt: null,
      createdAt: minutesAgo(64),
    },
    {
      id: "demo-inbox-3",
      projectId: projectTriathlon.id,
      kind: "issue_activity",
      title: "TRI-1 moved to Done",
      body: "All acceptance criteria verified in staging.",
      entityType: "issue",
      entityId: "demo-issue-tri-1",
      readAt: minutesAgo(140),
      createdAt: minutesAgo(180),
    },
  ];

  const architectureDoc: Document = {
    id: "demo-doc-architecture",
    projectId: projectTriathlon.id,
    parentId: null,
    slug: "architecture",
    title: "Architecture Overview",
    bodyMd: [
      "# Triathlon Architecture",
      "",
      "Triathlon is a server-first workspace running on Cloudflare Workers.",
      "",
      "## Components",
      "",
      "- **Worker API (`packages/server`):** Hono + Effect routes backed by D1 and R2.",
      "- **Web UI (`packages/web`):** React 19 + Tailwind 4 with live WebSocket sync.",
      "- **Realtime (`SyncHub`):** Hibernating Durable Object broadcasting delta events.",
      "- **MCP & CLI (`packages/cli`):** Local `.tri/` mirror plus remote MCP endpoint.",
      "",
      "> This demo workspace runs entirely in memory with zero network calls.",
      "",
      "## Example API",
      "",
      "```ts",
      'app.post("/api/attachments", async (c) => {',
      "  const formData = await c.req.formData();",
      '  const file = formData.get("file");',
      "  return c.json({ ok: true }, 201);",
      "});",
      "```",
    ].join("\n"),
    format: "markdown",
    blobKey: null,
    contentType: "text/markdown; charset=utf-8",
    byteSize: 1840,
    revision: 4,
    createdAt: daysAgo(14),
    updatedAt: hoursAgo(5),
  };

  const releaseDoc: Document = {
    id: "demo-doc-release",
    projectId: projectTriathlon.id,
    parentId: architectureDoc.id,
    slug: "v4-1-release-checklist",
    title: "v4.1 Release Checklist",
    bodyMd: [
      "# v4.1 Release Checklist",
      "",
      "- [x] Cycles with rollover",
      "- [x] Sub-issues and issue relations",
      "- [x] Unified Inbox view",
      "- [x] D1 FTS5 workspace search",
      "- [x] R2 image attachments",
      "- [x] Interactive `/demo` mode",
      "- [ ] Publish release notes",
    ].join("\n"),
    format: "markdown",
    blobKey: null,
    contentType: "text/markdown; charset=utf-8",
    byteSize: 720,
    revision: 2,
    createdAt: daysAgo(5),
    updatedAt: hoursAgo(2),
  };

  const pullRequest: PullRequest = {
    id: "demo-pr-42",
    projectId: projectTriathlon.id,
    githubNumber: 42,
    title: "feat(web): add /demo mode and R2 image attachments",
    bodyMd: [
      "## Summary",
      "",
      "- Adds a read-only `/demo` workspace with seeded projects, cycles, issues, inbox, PRs, and docs.",
      "- Adds R2-backed image attachments plus paste/drop support in Markdown editors.",
      "",
      "Closes TRI-2 and TRI-3.",
    ].join("\n"),
    state: "open",
    draft: false,
    headRef: "feat/demo-attachments",
    headSha: "7f3c2a1d9b6e5f4a3c2d1e0f9a8b7c6d5e4f3a2b",
    baseRef: "main",
    author: "roshan-c",
    ciStatus: "success",
    reviewState: "pending",
    linkedIssueIds: ["demo-issue-tri-2", "demo-issue-tri-3"],
    updatedAt: minutesAgo(12),
  };

  const reviewComments: PrReviewComment[] = [
    {
      id: 1,
      path: "packages/server/src/app.ts",
      line: 8,
      side: "RIGHT",
      body: "Validate the MIME type before writing to R2 so non-images fail with `400`.",
      author: "maya",
      createdAt: minutesAgo(34),
      inReplyToId: null,
    },
  ];

  const prDetails = new Map<string, PrDetailResponse>([
    [
      pullRequest.id,
      {
        pr: pullRequest,
        files: DEMO_PR_FILES,
        comments: reviewComments,
        checks: DEMO_PR_CHECKS,
        diffText: DEMO_DIFF_TEXT,
      },
    ],
  ]);

  const comments: DemoComment[] = [
    {
      id: "demo-comment-1",
      issueId: "demo-issue-tri-1",
      author: "maya",
      bodyMd:
        "R2 keys now use `attachments/<uuid>.<ext>` and stream with `Cache-Control: private, max-age=86400`.",
      githubCommentId: null,
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
    {
      id: "demo-comment-2",
      issueId: "demo-issue-tri-3",
      author: "roshan",
      bodyMd: "Paste and drop both insert Markdown at the caret. Please verify split view.",
      githubCommentId: null,
      createdAt: minutesAgo(42),
      updatedAt: minutesAgo(42),
    },
    {
      id: "demo-comment-3",
      issueId: "demo-issue-tri-2",
      author: "maya",
      bodyMd: "Demo mode seeds zero network calls — `⌘K` search runs against local data.",
      githubCommentId: null,
      createdAt: minutesAgo(11),
      updatedAt: minutesAgo(11),
    },
  ];

  return {
    seq: 42,
    projects: [projectTriathlon, projectAtlas],
    issues,
    cycles: [cycleSix, cycleSeven],
    relations,
    inbox,
    documents: [architectureDoc, releaseDoc],
    documentLinks: [
      { documentId: architectureDoc.id, issueId: "demo-issue-tri-1" },
      { documentId: releaseDoc.id, issueId: "demo-issue-tri-2" },
    ],
    pullRequests: [pullRequest],
    comments,
    prDetails,
    tokens: [],
  };
};

const demoState = createDemoState();

let demoCounter = 1;

const nextDemoId = (prefix: string): string => {
  demoCounter += 1;

  return `${prefix}-${demoCounter}`;
};

const bumpSeq = (): void => {
  demoState.seq += 1;
};

const jsonResponse = <T>(payload: T, status = 200): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const textResponse = (body: string): Response =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });

const parseBody = <T>(init: RequestInit | undefined, fallback: T): T => {
  const raw = init?.body;

  if (raw === undefined || raw === null) return fallback;

  const text = String(raw);

  if (!text.startsWith("{")) return fallback;

  try {
    // SAFETY: Demo API request bodies are JSON-encoded payloads matching @triathlon/protocol input shapes.
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

export function demoSyncSnapshot(): SyncResponse {
  return {
    seq: demoState.seq,
    projects: [...demoState.projects],
    issues: [...demoState.issues],
    documents: [...demoState.documents],
    documentLinks: [...demoState.documentLinks],
    pullRequests: [...demoState.pullRequests],
    events: [],
    cycles: [...demoState.cycles],
    relations: [...demoState.relations],
    inbox: [...demoState.inbox],
  };
}

const buildIssueDetail = (issueId: string): IssueDetailResponse | null => {
  const issue = demoState.issues.find((item) => item.id === issueId);

  if (issue === undefined) return null;

  const linkedDocumentIds = new Set<string>();

  for (const link of demoState.documentLinks) {
    if (link.issueId === issueId) linkedDocumentIds.add(link.documentId);
  }

  const linkedDocuments: Document[] = [];

  for (const document of demoState.documents) {
    if (linkedDocumentIds.has(document.id)) linkedDocuments.push(document);
  }

  const linkedPullRequests: PullRequest[] = [];

  for (const pullRequest of demoState.pullRequests) {
    if (pullRequest.linkedIssueIds.includes(issueId)) linkedPullRequests.push(pullRequest);
  }

  return {
    issue,
    comments: demoState.comments.filter((comment) => comment.issueId === issueId),
    linkedDocuments,
    linkedPullRequests,
  };
};

const buildSnippet = (text: string, query: string): string => {
  const normalized = text.replaceAll(/\s+/gu, " ").trim();

  if (normalized.length <= 140) return normalized;

  const lower = normalized.toLowerCase();
  const index = lower.indexOf(query);

  if (index < 0) return `${normalized.slice(0, 137)}…`;

  const start = Math.max(0, index - 40);
  const end = Math.min(normalized.length, index + query.length + 70);

  return `${start > 0 ? "…" : ""}${normalized.slice(start, end)}${end < normalized.length ? "…" : ""}`;
};

const searchDemo = (query: string, projectId: string | null, limit: number | null): SearchHit[] => {
  const normalized = query.trim().toLowerCase();

  if (normalized.length === 0) return [];

  const hits: SearchHit[] = [];

  for (const issue of demoState.issues) {
    if (projectId !== null && issue.projectId !== projectId) continue;

    const haystack =
      `${issue.identifier} ${issue.title} ${issue.bodyMd} ${issue.labels.join(" ")}`.toLowerCase();

    if (!haystack.includes(normalized)) continue;

    hits.push({
      entityType: "issue",
      entityId: issue.id,
      projectId: issue.projectId,
      title: `${issue.identifier} · ${issue.title}`,
      snippet: buildSnippet(issue.bodyMd.length > 0 ? issue.bodyMd : issue.title, normalized),
      identifier: issue.identifier,
    });
  }

  for (const comment of demoState.comments) {
    const issue = demoState.issues.find((item) => item.id === comment.issueId);

    if (issue === undefined) continue;

    if (projectId !== null && issue.projectId !== projectId) continue;

    if (!comment.bodyMd.toLowerCase().includes(normalized)) continue;

    hits.push({
      entityType: "comment",
      entityId: issue.id,
      projectId: issue.projectId,
      title: `Comment on ${issue.identifier}`,
      snippet: buildSnippet(comment.bodyMd, normalized),
      identifier: issue.identifier,
    });
  }

  for (const document of demoState.documents) {
    if (projectId !== null && document.projectId !== projectId) continue;

    const haystack = `${document.title} ${document.bodyMd}`.toLowerCase();

    if (!haystack.includes(normalized)) continue;

    hits.push({
      entityType: "document",
      entityId: document.id,
      projectId: document.projectId,
      title: document.title,
      snippet: buildSnippet(document.bodyMd, normalized),
    });
  }

  for (const pullRequest of demoState.pullRequests) {
    if (projectId !== null && pullRequest.projectId !== projectId) continue;

    const haystack =
      `#${pullRequest.githubNumber} ${pullRequest.title} ${pullRequest.bodyMd}`.toLowerCase();

    if (!haystack.includes(normalized)) continue;

    hits.push({
      entityType: "pr",
      entityId: pullRequest.id,
      projectId: pullRequest.projectId,
      title: `#${pullRequest.githubNumber} · ${pullRequest.title}`,
      snippet: buildSnippet(
        pullRequest.bodyMd.length > 0 ? pullRequest.bodyMd : pullRequest.title,
        normalized,
      ),
    });
  }

  return hits.slice(0, limit ?? 20);
};

const findIssue = (issueId: string): Issue | undefined =>
  demoState.issues.find((issue) => issue.id === issueId);

const handleDemoGet = (pathname: string, params: URLSearchParams): Response | null => {
  if (pathname === "/api/auth/me") {
    const payload: AuthMeResponse = { authenticated: true, login: "demo" };

    return jsonResponse(payload);
  }

  if (pathname === "/api/sync") return jsonResponse(demoSyncSnapshot());

  if (pathname === "/api/tokens") return jsonResponse(demoState.tokens);

  if (pathname === "/api/push/config") {
    return jsonResponse({ enabled: false, publicKey: null });
  }

  if (pathname === "/api/github/app") {
    const payload: GitHubAppInfoResponse = {
      configured: false,
      slug: null,
      installUrl: null,
      repos: [],
    };

    return jsonResponse(payload);
  }

  if (pathname === "/api/projects") return jsonResponse(demoState.projects);

  if (pathname === "/api/issues") {
    const projectId = params.get("projectId");
    const parentId = params.get("parentId");
    const cycleId = params.get("cycleId");
    const status = params.get("status");

    const issues = demoState.issues.filter((issue) => {
      if (projectId !== null && issue.projectId !== projectId) return false;

      if (status !== null && issue.status !== status) return false;

      if (parentId === "root" || parentId === "null" || parentId === "") {
        if (issue.parentId !== null) return false;
      } else if (parentId !== null && issue.parentId !== parentId) {
        return false;
      }

      if (cycleId === "none" || cycleId === "null" || cycleId === "") {
        if (issue.cycleId !== null) return false;
      } else if (cycleId !== null && issue.cycleId !== cycleId) {
        return false;
      }

      return true;
    });

    return jsonResponse(issues);
  }

  if (pathname === "/api/cycles") {
    const projectId = params.get("projectId");

    const cycles =
      projectId === null
        ? demoState.cycles
        : demoState.cycles.filter((cycle) => cycle.projectId === projectId);

    return jsonResponse(cycles);
  }

  if (pathname === "/api/inbox") {
    const projectId = params.get("projectId");
    const unreadOnly = params.get("unreadOnly") === "1" || params.get("unreadOnly") === "true";

    const items = demoState.inbox.filter((item) => {
      if (projectId !== null && item.projectId !== null && item.projectId !== projectId)
        return false;

      if (unreadOnly && item.readAt !== null) return false;

      return true;
    });

    return jsonResponse(items);
  }

  if (pathname === "/api/search") {
    const limitRaw = params.get("limit");
    const limitNumber = limitRaw === null ? undefined : Number(limitRaw);

    const limit =
      limitNumber !== undefined && Number.isFinite(limitNumber) && limitNumber > 0
        ? Math.floor(limitNumber)
        : null;

    return jsonResponse(searchDemo(params.get("q") ?? "", params.get("projectId"), limit));
  }

  if (pathname === "/api/documents") {
    const projectId = params.get("projectId");
    const parentId = params.get("parentId");

    const documents = demoState.documents.filter((document) => {
      if (projectId !== null && document.projectId !== projectId) return false;

      if (parentId === "root" || parentId === "null" || parentId === "") {
        if (document.parentId !== null) return false;
      } else if (parentId !== null && document.parentId !== parentId) {
        return false;
      }

      return true;
    });

    return jsonResponse(documents);
  }

  if (pathname === "/api/prs") {
    const projectId = params.get("projectId");
    const state = params.get("state");

    const pullRequests = demoState.pullRequests.filter((pullRequest) => {
      if (projectId !== null && pullRequest.projectId !== projectId) return false;

      if (state !== null && state.length > 0 && pullRequest.state !== state) return false;

      return true;
    });

    return jsonResponse(pullRequests);
  }

  const issueCommentMatch = /^\/api\/issues\/([^/]+)\/relations$/u.exec(pathname);

  if (issueCommentMatch !== null) {
    const issueId = issueCommentMatch[1] ?? "";

    const relations = demoState.relations.filter(
      (relation) => relation.sourceIssueId === issueId || relation.targetIssueId === issueId,
    );

    return jsonResponse(relations);
  }

  const issueMatch = /^\/api\/issues\/([^/]+)$/u.exec(pathname);

  if (issueMatch !== null) {
    const detail = buildIssueDetail(issueMatch[1] ?? "");

    if (detail === null) return jsonResponse({ error: "Issue not found" }, 404);

    return jsonResponse(detail);
  }

  const documentContentMatch = /^\/api\/documents\/([^/]+)\/content$/u.exec(pathname);

  if (documentContentMatch !== null) {
    const document = demoState.documents.find((item) => item.id === documentContentMatch[1]);

    if (document === undefined) return jsonResponse({ error: "Document not found" }, 404);

    return textResponse(document.bodyMd);
  }

  const documentMatch = /^\/api\/documents\/([^/]+)$/u.exec(pathname);

  if (documentMatch !== null) {
    const document = demoState.documents.find((item) => item.id === documentMatch[1]);

    if (document === undefined) return jsonResponse({ error: "Document not found" }, 404);

    const linkedIssueIds = demoState.documentLinks
      .filter((link) => link.documentId === document.id)
      .map((link) => link.issueId);

    return jsonResponse({ ...document, linkedIssueIds });
  }

  const prMatch = /^\/api\/prs\/([^/]+)$/u.exec(pathname);

  if (prMatch !== null) {
    const detail = demoState.prDetails.get(prMatch[1] ?? "");

    if (detail === undefined) return jsonResponse({ error: "Pull request not found" }, 404);

    const pullRequest = demoState.pullRequests.find((item) => item.id === prMatch[1]);

    return jsonResponse({
      ...detail,
      pr:
        pullRequest === undefined
          ? detail.pr
          : { ...pullRequest, linkedIssueIds: [...pullRequest.linkedIssueIds] },
    });
  }

  return null;
};

const slugify = (value: string): string => {
  const slug = value
    .toLowerCase()
    .trim()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");

  return slug.length > 0 ? slug : "document";
};

const handleIssueMutation = (
  method: string,
  pathname: string,
  init: RequestInit | undefined,
): Response | null => {
  const commentMatch = /^\/api\/issues\/([^/]+)\/comments$/u.exec(pathname);

  if (commentMatch !== null && method === "POST") {
    const issueId = commentMatch[1] ?? "";
    const issue = findIssue(issueId);

    if (issue === undefined) return jsonResponse({ error: "Issue not found" }, 404);

    const body = parseBody<DemoCommentBody>(init, {});
    const bodyMd = (body.bodyMd ?? "").trim();

    if (bodyMd.length === 0) return jsonResponse({ error: "Comment body is required" }, 400);

    const comment: DemoComment = {
      id: nextDemoId("demo-comment"),
      issueId,
      author: body.author ?? "demo",
      bodyMd,
      githubCommentId: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    demoState.comments.push(comment);
    bumpSeq();

    return jsonResponse(comment, 201);
  }

  const relationMatch = /^\/api\/issues\/([^/]+)\/relations$/u.exec(pathname);

  if (relationMatch !== null && method === "POST") {
    const sourceIssueId = relationMatch[1] ?? "";
    const body = parseBody<CreateIssueRelationInput>(init, { targetIssueId: "" });

    if (body.targetIssueId.length === 0) {
      return jsonResponse({ error: "targetIssueId is required" }, 400);
    }

    const relation: IssueRelation = {
      id: nextDemoId("demo-relation"),
      sourceIssueId,
      targetIssueId: body.targetIssueId,
      kind: body.kind ?? "relates_to",
      createdAt: nowIso(),
    };

    demoState.relations.push(relation);
    bumpSeq();

    return jsonResponse(relation, 201);
  }

  const issueMatch = /^\/api\/issues\/([^/]+)$/u.exec(pathname);

  if (issueMatch === null) return null;

  const issueId = issueMatch[1] ?? "";

  if (method === "PATCH") {
    const current = findIssue(issueId);

    if (current === undefined) return jsonResponse({ error: "Issue not found" }, 404);

    const patch = parseBody<UpdateIssueInput>(init, {});

    const updated: Issue = {
      id: current.id,
      projectId: current.projectId,
      parentId: patch.parentId !== undefined ? patch.parentId : current.parentId,
      cycleId: patch.cycleId !== undefined ? patch.cycleId : current.cycleId,
      number: current.number,
      identifier: current.identifier,
      title: patch.title ?? current.title,
      bodyMd: patch.bodyMd ?? current.bodyMd,
      status: patch.status ?? current.status,
      priority: patch.priority ?? current.priority,
      labels: patch.labels !== undefined ? [...patch.labels] : current.labels,
      githubIssueNumber:
        patch.githubIssueNumber !== undefined ? patch.githubIssueNumber : current.githubIssueNumber,
      githubSyncEnabled: patch.githubSyncEnabled ?? current.githubSyncEnabled,
      revision: current.revision + 1,
      createdAt: current.createdAt,
      updatedAt: nowIso(),
    };

    demoState.issues = demoState.issues.map((issue) => (issue.id === issueId ? updated : issue));
    bumpSeq();

    return jsonResponse(updated);
  }

  if (method === "DELETE") {
    demoState.issues = demoState.issues.filter((issue) => issue.id !== issueId);
    demoState.relations = demoState.relations.filter(
      (relation) => relation.sourceIssueId !== issueId && relation.targetIssueId !== issueId,
    );
    demoState.comments = demoState.comments.filter((comment) => comment.issueId !== issueId);
    bumpSeq();

    return jsonResponse({ ok: true });
  }

  return null;
};

const handleDemoMutation = async (
  method: string,
  pathname: string,
  params: URLSearchParams,
  init: RequestInit | undefined,
): Promise<Response | null> => {
  if (pathname === "/api/auth/logout" && method === "POST") {
    return jsonResponse({ ok: true });
  }

  if (pathname === "/api/attachments" && method === "POST") {
    return jsonResponse({ error: "Image uploads are disabled in the read-only demo." }, 403);
  }

  if (pathname === "/api/documents/upload" && method === "POST") {
    return jsonResponse({ error: "Document uploads are disabled in the read-only demo." }, 403);
  }

  if (pathname === "/api/issues" && method === "POST") {
    const body = parseBody<CreateIssueInput>(init, {
      projectId: "",
      title: "",
    });

    const project = demoState.projects.find((item) => item.id === body.projectId);

    if (project === undefined) return jsonResponse({ error: "Project not found" }, 404);

    let maxNumber = 0;

    for (const issue of demoState.issues) {
      if (issue.projectId === project.id && issue.number > maxNumber) maxNumber = issue.number;
    }

    const number = maxNumber + 1;

    const issue: Issue = {
      id: nextDemoId("demo-issue"),
      projectId: project.id,
      parentId: body.parentId ?? null,
      cycleId: body.cycleId ?? null,
      number,
      identifier: `${project.key}-${number}`,
      title: body.title,
      bodyMd: body.bodyMd ?? "",
      status: body.status ?? "todo",
      priority: body.priority ?? "none",
      labels: body.labels !== undefined ? [...body.labels] : [],
      githubIssueNumber: body.githubIssueNumber ?? null,
      githubSyncEnabled: body.githubSyncEnabled ?? false,
      revision: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    demoState.issues.push(issue);
    bumpSeq();

    return jsonResponse(issue, 201);
  }

  const issueMutation = handleIssueMutation(method, pathname, init);

  if (issueMutation !== null) return issueMutation;

  const relationMatch = /^\/api\/relations\/([^/]+)$/u.exec(pathname);

  if (relationMatch !== null && method === "DELETE") {
    demoState.relations = demoState.relations.filter(
      (relation) => relation.id !== relationMatch[1],
    );
    bumpSeq();

    return jsonResponse({ ok: true });
  }

  if (pathname === "/api/projects" && method === "POST") {
    const body = parseBody<CreateProjectInput>(init, { key: "", name: "" });

    const project: Project = {
      id: nextDemoId("demo-project"),
      key: body.key.toUpperCase(),
      name: body.name,
      githubRepo: body.githubRepo ?? null,
      githubInstallationId: body.githubInstallationId ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    demoState.projects.push(project);
    bumpSeq();

    return jsonResponse(project, 201);
  }

  const projectMatch = /^\/api\/projects\/([^/]+)$/u.exec(pathname);

  if (projectMatch !== null) {
    const projectId = projectMatch[1] ?? "";
    const current = demoState.projects.find((project) => project.id === projectId);

    if (current === undefined) return jsonResponse({ error: "Project not found" }, 404);

    if (method === "PATCH") {
      const patch = parseBody<UpdateProjectInput>(init, {});

      const updated: Project = {
        id: current.id,
        key: patch.key ?? current.key,
        name: patch.name ?? current.name,
        githubRepo: patch.githubRepo !== undefined ? patch.githubRepo : current.githubRepo,
        githubInstallationId:
          patch.githubInstallationId !== undefined
            ? patch.githubInstallationId
            : current.githubInstallationId,
        createdAt: current.createdAt,
        updatedAt: nowIso(),
      };

      demoState.projects = demoState.projects.map((project) =>
        project.id === projectId ? updated : project,
      );
      bumpSeq();

      return jsonResponse(updated);
    }

    if (method === "DELETE") {
      demoState.projects = demoState.projects.filter((project) => project.id !== projectId);
      demoState.issues = demoState.issues.filter((issue) => issue.projectId !== projectId);
      demoState.documents = demoState.documents.filter(
        (document) => document.projectId !== projectId,
      );
      demoState.cycles = demoState.cycles.filter((cycle) => cycle.projectId !== projectId);
      demoState.pullRequests = demoState.pullRequests.filter(
        (pullRequest) => pullRequest.projectId !== projectId,
      );
      demoState.inbox = demoState.inbox.filter((item) => item.projectId !== projectId);
      bumpSeq();

      return jsonResponse({ ok: true });
    }
  }

  if (pathname === "/api/cycles" && method === "POST") {
    const body = parseBody<CreateCycleInput>(init, {
      projectId: "",
      name: "",
      startsAt: nowIso(),
      endsAt: nowIso(),
    });

    const project = demoState.projects.find((item) => item.id === body.projectId);

    if (project === undefined) return jsonResponse({ error: "Project not found" }, 404);

    let maxNumber = 0;

    for (const cycle of demoState.cycles) {
      if (cycle.projectId === project.id && cycle.number > maxNumber) maxNumber = cycle.number;
    }

    const number = maxNumber + 1;

    const cycle: Cycle = {
      id: nextDemoId("demo-cycle"),
      projectId: project.id,
      number,
      name: body.name,
      startsAt: body.startsAt,
      endsAt: body.endsAt,
      status: body.status ?? "active",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    demoState.cycles.push(cycle);
    bumpSeq();

    return jsonResponse(cycle, 201);
  }

  const rolloverMatch = /^\/api\/cycles\/([^/]+)\/rollover$/u.exec(pathname);

  if (rolloverMatch !== null && method === "POST") {
    const cycleId = rolloverMatch[1] ?? "";
    const current = demoState.cycles.find((cycle) => cycle.id === cycleId);

    if (current === undefined) return jsonResponse({ error: "Cycle not found" }, 404);

    const body = parseBody<DemoRolloverBody>(init, {});

    let nextCycle =
      body.nextCycleId !== undefined && body.nextCycleId !== null
        ? demoState.cycles.find((cycle) => cycle.id === body.nextCycleId)
        : undefined;

    if (nextCycle === undefined) {
      let maxNumber = 0;

      for (const cycle of demoState.cycles) {
        if (cycle.projectId === current.projectId && cycle.number > maxNumber) {
          maxNumber = cycle.number;
        }
      }

      const startsAt = current.endsAt;
      const endsAt = new Date(new Date(startsAt).getTime() + 14 * 86_400_000).toISOString();

      nextCycle = {
        id: nextDemoId("demo-cycle"),
        projectId: current.projectId,
        number: maxNumber + 1,
        name: `Cycle ${maxNumber + 1}`,
        startsAt,
        endsAt,
        status: "active",
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      demoState.cycles.push(nextCycle);
    }

    const completed: Cycle = { ...current, status: "completed", updatedAt: nowIso() };
    let movedIssueCount = 0;

    demoState.cycles = demoState.cycles.map((cycle) =>
      cycle.id === completed.id ? completed : cycle,
    );
    demoState.issues = demoState.issues.map((issue) => {
      if (issue.cycleId !== current.id) return issue;

      if (issue.status === "done" || issue.status === "canceled") return issue;

      movedIssueCount += 1;

      return { ...issue, cycleId: nextCycle.id, updatedAt: nowIso() };
    });
    bumpSeq();

    return jsonResponse({
      cycle: completed,
      nextCycle,
      movedIssueCount,
    });
  }

  const cycleMatch = /^\/api\/cycles\/([^/]+)$/u.exec(pathname);

  if (cycleMatch !== null) {
    const cycleId = cycleMatch[1] ?? "";
    const current = demoState.cycles.find((cycle) => cycle.id === cycleId);

    if (current === undefined) return jsonResponse({ error: "Cycle not found" }, 404);

    if (method === "PATCH") {
      const patch = parseBody<UpdateCycleInput>(init, {});

      const updated: Cycle = {
        ...current,
        name: patch.name ?? current.name,
        startsAt: patch.startsAt ?? current.startsAt,
        endsAt: patch.endsAt ?? current.endsAt,
        status: patch.status ?? current.status,
        updatedAt: nowIso(),
      };

      demoState.cycles = demoState.cycles.map((cycle) => (cycle.id === cycleId ? updated : cycle));
      bumpSeq();

      return jsonResponse(updated);
    }

    if (method === "DELETE") {
      demoState.cycles = demoState.cycles.filter((cycle) => cycle.id !== cycleId);
      demoState.issues = demoState.issues.map((issue) =>
        issue.cycleId === cycleId ? { ...issue, cycleId: null } : issue,
      );
      bumpSeq();

      return jsonResponse({ ok: true });
    }
  }

  if (pathname === "/api/inbox/read-all" && method === "POST") {
    const projectId = params.get("projectId");
    const readAt = nowIso();
    let updated = 0;

    demoState.inbox = demoState.inbox.map((item) => {
      if (item.readAt !== null) return item;

      if (projectId !== null && item.projectId !== null && item.projectId !== projectId) {
        return item;
      }

      updated += 1;

      return { ...item, readAt };
    });
    bumpSeq();

    return jsonResponse({ ok: true, updated });
  }

  const inboxReadMatch = /^\/api\/inbox\/([^/]+)\/read$/u.exec(pathname);

  if (inboxReadMatch !== null && method === "POST") {
    const inboxId = inboxReadMatch[1] ?? "";
    const current = demoState.inbox.find((item) => item.id === inboxId);

    if (current === undefined) return jsonResponse({ error: "Inbox item not found" }, 404);

    const updated: InboxItem = { ...current, readAt: current.readAt ?? nowIso() };

    demoState.inbox = demoState.inbox.map((item) => (item.id === inboxId ? updated : item));
    bumpSeq();

    return jsonResponse(updated);
  }

  const inboxMatch = /^\/api\/inbox\/([^/]+)$/u.exec(pathname);

  if (inboxMatch !== null && method === "DELETE") {
    demoState.inbox = demoState.inbox.filter((item) => item.id !== inboxMatch[1]);
    bumpSeq();

    return jsonResponse({ ok: true });
  }

  if (pathname === "/api/documents" && method === "POST") {
    const body = parseBody<CreateDocumentInput>(init, {
      projectId: "",
      title: "Untitled document",
    });

    const document: Document = {
      id: nextDemoId("demo-doc"),
      projectId: body.projectId,
      parentId: body.parentId ?? null,
      slug: body.slug ?? slugify(body.title),
      title: body.title,
      bodyMd: body.bodyMd ?? "",
      format: body.format ?? "markdown",
      blobKey: body.blobKey ?? null,
      contentType: body.contentType ?? "text/markdown; charset=utf-8",
      byteSize: body.byteSize ?? (body.bodyMd ?? "").length,
      revision: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    demoState.documents.push(document);
    bumpSeq();

    return jsonResponse(document, 201);
  }

  if (pathname === "/api/documents/links" && method === "POST") {
    const body = parseBody<DocumentLink>(init, { documentId: "", issueId: "" });

    const exists = demoState.documentLinks.some(
      (link) => link.documentId === body.documentId && link.issueId === body.issueId,
    );

    if (!exists) demoState.documentLinks.push({ ...body });

    bumpSeq();

    return jsonResponse({ ...body });
  }

  if (pathname === "/api/documents/links" && method === "DELETE") {
    const body = parseBody<DocumentLink>(init, {
      documentId: params.get("documentId") ?? "",
      issueId: params.get("issueId") ?? "",
    });

    demoState.documentLinks = demoState.documentLinks.filter(
      (link) => !(link.documentId === body.documentId && link.issueId === body.issueId),
    );
    bumpSeq();

    return jsonResponse({ ok: true });
  }

  const documentContentMatch = /^\/api\/documents\/([^/]+)\/content$/u.exec(pathname);

  if (documentContentMatch !== null && method === "PUT") {
    const documentId = documentContentMatch[1] ?? "";
    const current = demoState.documents.find((document) => document.id === documentId);

    if (current === undefined) return jsonResponse({ error: "Document not found" }, 404);

    const raw = init?.body;
    let nextBody = String(raw ?? "");

    if (raw instanceof File) {
      nextBody = await raw.text();
    } else if (raw instanceof FormData) {
      const entry = raw.get("file");

      if (entry instanceof File) nextBody = await entry.text();
    }

    const updated: Document = {
      ...current,
      bodyMd: nextBody,
      byteSize: nextBody.length,
      revision: current.revision + 1,
      updatedAt: nowIso(),
    };

    demoState.documents = demoState.documents.map((document) =>
      document.id === documentId ? updated : document,
    );
    bumpSeq();

    return jsonResponse(updated);
  }

  const documentMatch = /^\/api\/documents\/([^/]+)$/u.exec(pathname);

  if (documentMatch !== null) {
    const documentId = documentMatch[1] ?? "";
    const current = demoState.documents.find((document) => document.id === documentId);

    if (current === undefined) return jsonResponse({ error: "Document not found" }, 404);

    if (method === "PATCH") {
      const patch = parseBody<UpdateDocumentInput>(init, {});

      const updated: Document = {
        ...current,
        parentId: patch.parentId !== undefined ? patch.parentId : current.parentId,
        slug: patch.slug ?? current.slug,
        title: patch.title ?? current.title,
        bodyMd: patch.bodyMd ?? current.bodyMd,
        format: patch.format ?? current.format,
        blobKey: patch.blobKey !== undefined ? patch.blobKey : current.blobKey,
        contentType: patch.contentType !== undefined ? patch.contentType : current.contentType,
        byteSize: patch.byteSize !== undefined ? patch.byteSize : current.byteSize,
        revision: current.revision + 1,
        updatedAt: nowIso(),
      };

      demoState.documents = demoState.documents.map((document) =>
        document.id === documentId ? updated : document,
      );
      bumpSeq();

      return jsonResponse(updated);
    }

    if (method === "DELETE") {
      demoState.documents = demoState.documents.filter((document) => document.id !== documentId);
      demoState.documentLinks = demoState.documentLinks.filter(
        (link) => link.documentId !== documentId,
      );
      bumpSeq();

      return jsonResponse({ ok: true });
    }
  }

  const prReviewMatch = /^\/api\/prs\/([^/]+)\/reviews$/u.exec(pathname);

  if (prReviewMatch !== null && method === "POST") {
    const prId = prReviewMatch[1] ?? "";
    const detail = demoState.prDetails.get(prId);

    if (detail === undefined) return jsonResponse({ error: "Pull request not found" }, 404);

    const input = parseBody<SubmitPrReviewInput>(init, { event: "COMMENT", body: "" });
    let reviewState: PullRequest["reviewState"] = "commented";

    if (input.event === "APPROVE") reviewState = "approved";
    else if (input.event === "REQUEST_CHANGES") reviewState = "changes_requested";

    const nextComments: PrReviewComment[] = [...detail.comments];
    let commentId = nextComments.length + 1;

    for (const comment of input.comments ?? []) {
      nextComments.push({
        id: commentId,
        path: comment.path,
        line: comment.line,
        side: comment.side,
        body: comment.body,
        author: "demo",
        createdAt: nowIso(),
        inReplyToId: null,
      });
      commentId += 1;
    }

    demoState.prDetails.set(prId, { ...detail, comments: nextComments });
    demoState.pullRequests = demoState.pullRequests.map((pullRequest) =>
      pullRequest.id === prId ? { ...pullRequest, reviewState, updatedAt: nowIso() } : pullRequest,
    );
    bumpSeq();

    return jsonResponse({ ok: true });
  }

  const prMergeMatch = /^\/api\/prs\/([^/]+)\/merge$/u.exec(pathname);

  if (prMergeMatch !== null && method === "POST") {
    const prId = prMergeMatch[1] ?? "";
    const input = parseBody<MergePrInput>(init, { method: "squash" });

    demoState.pullRequests = demoState.pullRequests.map((pullRequest) =>
      pullRequest.id === prId
        ? { ...pullRequest, state: "merged", updatedAt: nowIso() }
        : pullRequest,
    );
    const detail = demoState.prDetails.get(prId);

    if (detail !== undefined) {
      demoState.prDetails.set(prId, {
        ...detail,
        pr: { ...detail.pr, state: "merged", updatedAt: nowIso() },
      });
    }

    bumpSeq();

    return jsonResponse({ ok: true, method: input.method });
  }

  const prActionMatch = /^\/api\/prs\/([^/]+)\/(rebase|rerun-checks)$/u.exec(pathname);

  if (prActionMatch !== null && method === "POST") {
    bumpSeq();

    return jsonResponse({ ok: true, rerunRunIds: [] });
  }

  if (pathname === "/api/tokens" && method === "POST") {
    const input = parseBody<CreateTokenInput>(init, { name: "token" });

    const info: ApiTokenInfo = {
      id: nextDemoId("demo-token"),
      name: input.name,
      lastUsedAt: null,
      createdAt: nowIso(),
    };

    demoState.tokens.push(info);
    const payload: CreateTokenResponse = { token: "tri_demo_readonly_token", info };

    return jsonResponse(payload, 201);
  }

  const tokenMatch = /^\/api\/tokens\/([^/]+)$/u.exec(pathname);

  if (tokenMatch !== null && method === "DELETE") {
    demoState.tokens = demoState.tokens.filter((token) => token.id !== tokenMatch[1]);

    return jsonResponse({ ok: true });
  }

  return null;
};

export async function demoFetch(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, "https://demo.triathlon.local");
  const method = (init?.method ?? "GET").toUpperCase();
  const pathname = url.pathname;

  if (method === "GET") {
    const response = handleDemoGet(pathname, url.searchParams);

    if (response !== null) return response;
  } else {
    const response = await handleDemoMutation(method, pathname, url.searchParams, init);

    if (response !== null) return response;
  }

  return jsonResponse({ error: `Demo API does not handle ${method} ${pathname}` }, 404);
}
