import { Context, Effect, Schema } from "effect";

import {
  CiStatus,
  ConflictError,
  CycleStatus,
  DocumentFormat,
  InboxEntityType,
  InboxKind,
  IssuePriority,
  IssueRelationKind,
  IssueStatus,
  NotFoundError,
  PrState,
  ReviewState,
  SearchEntityType,
  StorageError,
  ValidationError,
} from "@triathlon/protocol";

import type {
  ApiTokenInfo,
  CreateCommentInput,
  CreateCycleInput,
  CreateDocumentInput,
  CreateIssueInput,
  CreateIssueRelationInput,
  CreateProjectInput,
  CreateTokenResponse,
  Cycle,
  Document,
  DocumentLink,
  EntityType,
  InboxItem,
  Issue,
  IssueComment,
  IssueDetailResponse,
  IssueRelation,
  LinkDocumentIssueInput,
  Project,
  PullRequest,
  SearchHit,
  SyncResponse,
  TriEvent,
  TriPushConflict,
  TriPushRequest,
  TriPushResponse,
  UpdateCycleInput,
  UpdateDocumentInput,
  UpdateIssueInput,
  UpdateProjectInput,
} from "@triathlon/protocol";

import { generateRawToken, hashToken } from "./auth.ts";
import { extractPrIssueReferences } from "./github.ts";

export type RepoError = ConflictError | NotFoundError | StorageError | ValidationError;

export interface MutationResult<A> {
  readonly value: A;
  readonly seq: number;
  readonly projectId: string | null;
}

export interface IssueFilter {
  readonly projectId?: string;
  readonly status?: IssueStatus;
  readonly parentId?: string | null;
  readonly cycleId?: string | null;
}

export interface CycleFilter {
  readonly projectId?: string;
  readonly status?: CycleStatus;
}

export interface InboxFilter {
  readonly projectId?: string;
  readonly unreadOnly?: boolean;
}

export interface CreateInboxItemInput {
  readonly projectId: string | null;
  readonly kind: InboxKind;
  readonly title: string;
  readonly body?: string;
  readonly entityType: InboxEntityType;
  readonly entityId: string;
}

export interface RolloverCycleResult {
  readonly cycle: Cycle;
  readonly nextCycle: Cycle;
  readonly movedIssueCount: number;
}

export interface DocumentFilter {
  readonly projectId?: string;
  readonly parentId?: string | null;
}

export interface PrFilter {
  readonly projectId?: string;
  readonly state?: PrState;
}

export interface DocumentWithLinks {
  readonly document: Document;
  readonly linkedIssueIds: string[];
}

export interface UpsertPullRequestInput {
  readonly projectId: string;
  readonly githubNumber: number;
  readonly title: string;
  readonly bodyMd: string;
  readonly state: PrState;
  readonly draft: boolean;
  readonly headRef: string;
  readonly headSha: string;
  readonly baseRef: string;
  readonly author: string;
  readonly ciStatus?: CiStatus;
  readonly reviewState?: ReviewState;
  readonly updatedAt?: string;
}

export interface TriRepoService {
  listProjects(): Effect.Effect<Project[], RepoError>;
  getProject(idOrKey: string): Effect.Effect<Project, RepoError>;
  createProject(
    input: CreateProjectInput,
    actor: string,
  ): Effect.Effect<MutationResult<Project>, RepoError>;
  updateProject(
    id: string,
    input: UpdateProjectInput,
    actor: string,
  ): Effect.Effect<MutationResult<Project>, RepoError>;
  deleteProject(id: string, actor: string): Effect.Effect<MutationResult<Project>, RepoError>;

  listIssues(filter: IssueFilter): Effect.Effect<Issue[], RepoError>;
  getIssue(idOrIdentifier: string): Effect.Effect<IssueDetailResponse, RepoError>;
  getIssueEntity(idOrIdentifier: string): Effect.Effect<Issue, RepoError>;
  createIssue(
    input: CreateIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<Issue>, RepoError>;
  updateIssue(
    id: string,
    input: UpdateIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<Issue>, RepoError>;
  deleteIssue(id: string, actor: string): Effect.Effect<MutationResult<Issue>, RepoError>;
  addComment(
    input: CreateCommentInput,
    actor: string,
    githubCommentId?: number | null,
  ): Effect.Effect<MutationResult<IssueComment>, RepoError>;

  listCycles(filter?: CycleFilter): Effect.Effect<Cycle[], RepoError>;
  getCycle(id: string): Effect.Effect<Cycle, RepoError>;
  createCycle(
    input: CreateCycleInput,
    actor: string,
  ): Effect.Effect<MutationResult<Cycle>, RepoError>;
  updateCycle(
    id: string,
    input: UpdateCycleInput,
    actor: string,
  ): Effect.Effect<MutationResult<Cycle>, RepoError>;
  deleteCycle(id: string, actor: string): Effect.Effect<MutationResult<Cycle>, RepoError>;
  rolloverCycle(
    cycleId: string,
    nextCycleId: string | undefined,
    actor: string,
  ): Effect.Effect<MutationResult<RolloverCycleResult>, RepoError>;

  listRelations(issueId: string): Effect.Effect<IssueRelation[], RepoError>;
  createRelation(
    input: CreateIssueRelationInput,
    actor: string,
  ): Effect.Effect<MutationResult<IssueRelation>, RepoError>;
  deleteRelation(
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<IssueRelation>, RepoError>;

  listInbox(filter?: InboxFilter): Effect.Effect<InboxItem[], RepoError>;
  createInboxItem(
    input: CreateInboxItemInput,
    actor: string,
  ): Effect.Effect<MutationResult<InboxItem>, RepoError>;
  markInboxRead(id: string, actor: string): Effect.Effect<MutationResult<InboxItem>, RepoError>;
  markAllInboxRead(
    projectId: string | undefined,
    actor: string,
  ): Effect.Effect<MutationResult<number>, RepoError>;
  deleteInboxItem(id: string, actor: string): Effect.Effect<MutationResult<InboxItem>, RepoError>;

  searchWorkspace(
    query: string,
    projectId?: string,
    limit?: number,
  ): Effect.Effect<SearchHit[], RepoError>;

  listDocuments(filter: DocumentFilter): Effect.Effect<Document[], RepoError>;
  listProjectDocumentBlobKeys(projectId: string): Effect.Effect<string[], RepoError>;
  getDocument(idOrSlug: string, projectId?: string): Effect.Effect<DocumentWithLinks, RepoError>;
  createDocument(
    input: CreateDocumentInput,
    actor: string,
  ): Effect.Effect<MutationResult<Document>, RepoError>;
  updateDocument(
    id: string,
    input: UpdateDocumentInput,
    actor: string,
  ): Effect.Effect<MutationResult<Document>, RepoError>;
  deleteDocument(id: string, actor: string): Effect.Effect<MutationResult<Document>, RepoError>;
  linkDocumentIssue(
    input: LinkDocumentIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<DocumentLink>, RepoError>;
  unlinkDocumentIssue(
    input: LinkDocumentIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<DocumentLink>, RepoError>;

  listPullRequests(filter: PrFilter): Effect.Effect<PullRequest[], RepoError>;
  getPullRequest(idOrNumber: string, projectId?: string): Effect.Effect<PullRequest, RepoError>;
  findPullRequestByGithubNumber(
    projectId: string,
    githubNumber: number,
  ): Effect.Effect<PullRequest | null, RepoError>;
  findProjectByGithubRepo(repoFullName: string): Effect.Effect<Project | null, RepoError>;
  findIssueByGithubNumber(
    projectId: string,
    githubIssueNumber: number,
  ): Effect.Effect<Issue | null, RepoError>;
  upsertPullRequest(
    input: UpsertPullRequestInput,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError>;
  updatePullRequestState(
    projectId: string,
    githubNumber: number,
    state: PrState,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError>;
  updatePullRequestReviewState(
    projectId: string,
    githubNumber: number,
    reviewState: ReviewState,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError>;
  updatePullRequestCiStatus(
    projectId: string,
    headSha: string,
    ciStatus: CiStatus,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest[]>, RepoError>;

  getSyncSince(sinceSeq: number, projectId?: string): Effect.Effect<SyncResponse, RepoError>;
  applyTriPush(
    request: TriPushRequest,
    actor: string,
    force: boolean,
  ): Effect.Effect<TriPushResponse, RepoError>;

  listTokens(): Effect.Effect<ApiTokenInfo[], RepoError>;
  createToken(name: string): Effect.Effect<CreateTokenResponse, RepoError>;
  revokeToken(id: string): Effect.Effect<MutationResult<ApiTokenInfo>, RepoError>;
  verifyHash(tokenHash: string): Effect.Effect<ApiTokenInfo | null, RepoError>;
}

export class TriRepo extends Context.Service<TriRepo, TriRepoService>()("TriRepo") {}

interface ProjectRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly github_repo: string | null;
  readonly github_installation_id: number | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface IssueRow {
  readonly id: string;
  readonly project_id: string;
  readonly parent_id: string | null;
  readonly cycle_id: string | null;
  readonly number: number;
  readonly identifier: string;
  readonly title: string;
  readonly body_md: string;
  readonly status: string;
  readonly priority: string;
  readonly labels: string;
  readonly github_issue_number: number | null;
  readonly github_sync_enabled: number;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface CycleRow {
  readonly id: string;
  readonly project_id: string;
  readonly number: number;
  readonly name: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly status: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface IssueRelationRow {
  readonly id: string;
  readonly source_issue_id: string;
  readonly target_issue_id: string;
  readonly kind: string;
  readonly created_at: string;
}

interface InboxItemRow {
  readonly id: string;
  readonly project_id: string | null;
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  readonly entity_type: string;
  readonly entity_id: string;
  readonly read_at: string | null;
  readonly created_at: string;
}

interface SearchRow {
  readonly entity_type: string;
  readonly entity_id: string;
  readonly project_id: string;
  readonly title: string;
  readonly snippet: string | null;
}

interface IssueCommentRow {
  readonly id: string;
  readonly issue_id: string;
  readonly author: string;
  readonly body_md: string;
  readonly github_comment_id: number | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface DocumentRow {
  readonly id: string;
  readonly project_id: string;
  readonly parent_id: string | null;
  readonly slug: string;
  readonly title: string;
  readonly body_md: string;
  readonly format: string;
  readonly blob_key: string | null;
  readonly content_type: string | null;
  readonly byte_size: number | null;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface DocumentLinkRow {
  readonly document_id: string;
  readonly issue_id: string;
}

interface PullRequestRow {
  readonly id: string;
  readonly project_id: string;
  readonly github_number: number;
  readonly title: string;
  readonly body_md: string;
  readonly state: string;
  readonly draft: number;
  readonly head_ref: string;
  readonly head_sha: string;
  readonly base_ref: string;
  readonly author: string;
  readonly ci_status: string;
  readonly review_state: string;
  readonly linked_issue_ids: string;
  readonly updated_at: string;
}

interface EventRow {
  readonly seq: number;
  readonly project_id: string | null;
  readonly entity_type: string;
  readonly entity_id: string;
  readonly action: string;
  readonly payload_json: string;
  readonly actor: string;
  readonly created_at: string;
}

interface ApiTokenRow {
  readonly id: string;
  readonly name: string;
  readonly token_hash: string;
  readonly last_used_at: string | null;
  readonly created_at: string;
  readonly revoked_at: string | null;
}

interface NewEvent {
  readonly projectId: string | null;
  readonly entityType: EntityType;
  readonly entityId: string;
  readonly action: string;
  readonly payloadJson: string;
  readonly actor: string;
  readonly createdAt: string;
}

const StringArraySchema = Schema.Array(Schema.String);

const parseStringArray = (raw: string): string[] => {
  try {
    return [...Schema.decodeUnknownSync(StringArraySchema)(JSON.parse(raw))];
  } catch {
    return [];
  }
};

const parseIssueStatus = (value: string): IssueStatus => {
  try {
    return Schema.decodeUnknownSync(IssueStatus)(value);
  } catch {
    return "backlog";
  }
};

const parseIssuePriority = (value: string): IssuePriority => {
  try {
    return Schema.decodeUnknownSync(IssuePriority)(value);
  } catch {
    return "none";
  }
};

const parseCycleStatus = (value: string): CycleStatus => {
  try {
    return Schema.decodeUnknownSync(CycleStatus)(value);
  } catch {
    return "active";
  }
};

const parseIssueRelationKind = (value: string): IssueRelationKind => {
  try {
    return Schema.decodeUnknownSync(IssueRelationKind)(value);
  } catch {
    return "relates_to";
  }
};

const parseInboxKind = (value: string): InboxKind => {
  try {
    return Schema.decodeUnknownSync(InboxKind)(value);
  } catch {
    return "comment";
  }
};

const parseInboxEntityType = (value: string): InboxEntityType => {
  try {
    return Schema.decodeUnknownSync(InboxEntityType)(value);
  } catch {
    return "issue";
  }
};

const parseSearchEntityType = (value: string): SearchEntityType => {
  if (value === "issue" || value === "comment" || value === "document" || value === "pr") {
    return value;
  }

  return "issue";
};

const parsePrState = (value: string): PrState => {
  try {
    return Schema.decodeUnknownSync(PrState)(value);
  } catch {
    return "open";
  }
};

const parseCiStatus = (value: string): CiStatus => {
  try {
    return Schema.decodeUnknownSync(CiStatus)(value);
  } catch {
    return "none";
  }
};

const parseReviewState = (value: string): ReviewState => {
  try {
    return Schema.decodeUnknownSync(ReviewState)(value);
  } catch {
    return "pending";
  }
};

const projectFromRow = (row: ProjectRow): Project => ({
  id: row.id,
  key: row.key,
  name: row.name,
  githubRepo: row.github_repo,
  githubInstallationId: row.github_installation_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const issueFromRow = (row: IssueRow): Issue => ({
  id: row.id,
  projectId: row.project_id,
  parentId: row.parent_id ?? null,
  cycleId: row.cycle_id ?? null,
  number: row.number,
  identifier: row.identifier,
  title: row.title,
  bodyMd: row.body_md,
  status: parseIssueStatus(row.status),
  priority: parseIssuePriority(row.priority),
  labels: parseStringArray(row.labels),
  githubIssueNumber: row.github_issue_number,
  githubSyncEnabled: row.github_sync_enabled === 1,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const cycleFromRow = (row: CycleRow): Cycle => ({
  id: row.id,
  projectId: row.project_id,
  number: row.number,
  name: row.name,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  status: parseCycleStatus(row.status),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const relationFromRow = (row: IssueRelationRow): IssueRelation => ({
  id: row.id,
  sourceIssueId: row.source_issue_id,
  targetIssueId: row.target_issue_id,
  kind: parseIssueRelationKind(row.kind),
  createdAt: row.created_at,
});

const inboxItemFromRow = (row: InboxItemRow): InboxItem => ({
  id: row.id,
  projectId: row.project_id,
  kind: parseInboxKind(row.kind),
  title: row.title,
  body: row.body,
  entityType: parseInboxEntityType(row.entity_type),
  entityId: row.entity_id,
  readAt: row.read_at,
  createdAt: row.created_at,
});

const commentFromRow = (row: IssueCommentRow): IssueComment => ({
  id: row.id,
  issueId: row.issue_id,
  author: row.author,
  bodyMd: row.body_md,
  githubCommentId: row.github_comment_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const parseDocumentFormat = (value: string): DocumentFormat => {
  try {
    return Schema.decodeUnknownSync(DocumentFormat)(value);
  } catch {
    return "markdown";
  }
};

const documentFromRow = (row: DocumentRow): Document => ({
  id: row.id,
  projectId: row.project_id,
  parentId: row.parent_id,
  slug: row.slug,
  title: row.title,
  bodyMd: row.body_md,
  format: parseDocumentFormat(row.format),
  blobKey: row.blob_key,
  contentType: row.content_type,
  byteSize: row.byte_size,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const pullRequestFromRow = (row: PullRequestRow): PullRequest => ({
  id: row.id,
  projectId: row.project_id,
  githubNumber: row.github_number,
  title: row.title,
  bodyMd: row.body_md,
  state: parsePrState(row.state),
  draft: row.draft === 1,
  headRef: row.head_ref,
  headSha: row.head_sha,
  baseRef: row.base_ref,
  author: row.author,
  ciStatus: parseCiStatus(row.ci_status),
  reviewState: parseReviewState(row.review_state),
  linkedIssueIds: parseStringArray(row.linked_issue_ids),
  updatedAt: row.updated_at,
});

const parseEntityType = (value: string): EntityType => {
  if (
    value === "project" ||
    value === "issue" ||
    value === "comment" ||
    value === "document" ||
    value === "pull_request" ||
    value === "cycle" ||
    value === "relation" ||
    value === "inbox"
  ) {
    return value;
  }

  return "issue";
};

const eventFromRow = (row: EventRow): TriEvent => ({
  seq: row.seq,
  projectId: row.project_id,
  entityType: parseEntityType(row.entity_type),
  entityId: row.entity_id,
  action: row.action,
  payloadJson: row.payload_json,
  actor: row.actor,
  createdAt: row.created_at,
});

const tokenInfoFromRow = (row: ApiTokenRow): ApiTokenInfo => ({
  id: row.id,
  name: row.name,
  lastUsedAt: row.last_used_at,
  createdAt: row.created_at,
});

const queryAll = <Row>(statement: D1PreparedStatement) =>
  Effect.map(
    Effect.tryPromise({
      try: () => statement.all<Row>(),
      catch: (cause) =>
        new StorageError({
          message: cause instanceof Error ? cause.message : "D1 query failed",
        }),
    }),
    (result) => result.results ?? [],
  );

const queryFirst = <Row>(statement: D1PreparedStatement) =>
  Effect.tryPromise({
    try: () => statement.first<Row>(),
    catch: (cause) =>
      new StorageError({
        message: cause instanceof Error ? cause.message : "D1 query failed",
      }),
  });

const executeStatement = (statement: D1PreparedStatement) =>
  Effect.tryPromise({
    try: () => statement.run(),
    catch: (cause) =>
      new StorageError({
        message: cause instanceof Error ? cause.message : "D1 statement failed",
      }),
  });

const runBatch = (db: D1Database, statements: D1PreparedStatement[]) =>
  Effect.tryPromise({
    try: () => db.batch(statements),
    catch: (cause) =>
      new StorageError({
        message: cause instanceof Error ? cause.message : "D1 batch failed",
      }),
  });

const insertEventStatement = (db: D1Database, event: NewEvent): D1PreparedStatement =>
  db
    .prepare(
      "INSERT INTO events (project_id, entity_type, entity_id, action, payload_json, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      event.projectId,
      event.entityType,
      event.entityId,
      event.action,
      event.payloadJson,
      event.actor,
      event.createdAt,
    );

const batchWithEvent = (
  db: D1Database,
  mutationStatements: D1PreparedStatement[],
  event: NewEvent,
) =>
  Effect.gen(function* () {
    const statements = mutationStatements.slice();
    statements.push(insertEventStatement(db, event));
    const results = yield* runBatch(db, statements);
    const lastResult = results[results.length - 1];

    return lastResult?.meta.last_row_id ?? 0;
  });

const slugify = (text: string): string => {
  const normalized = text
    .toLowerCase()
    .trim()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");

  return normalized.length > 0 ? normalized : "document";
};

const numberFromIdentifier = (identifier: string, projectKey: string): number | null => {
  const prefix = `${projectKey.toUpperCase()}-`;

  if (!identifier.toUpperCase().startsWith(prefix)) {
    return null;
  }

  const raw = identifier.slice(prefix.length);

  if (!/^\d+$/.test(raw)) {
    return null;
  }

  const value = Number(raw);

  return Number.isInteger(value) && value > 0 ? value : null;
};

export const triRepoForDb = (db: D1Database): TriRepoService => {
  const findProjectRow = (idOrKey: string) =>
    queryFirst<ProjectRow>(
      db
        .prepare("SELECT * FROM projects WHERE id = ? OR upper(key) = upper(?) LIMIT 1")
        .bind(idOrKey, idOrKey),
    );

  const resolveProjectId = (projectId?: string): Effect.Effect<string | undefined, RepoError> => {
    if (projectId === undefined) {
      return Effect.succeed(undefined);
    }

    return Effect.map(findProjectRow(projectId), (row) => (row === null ? projectId : row.id));
  };

  const findIssueRow = (idOrIdentifier: string) =>
    queryFirst<IssueRow>(
      db
        .prepare("SELECT * FROM issues WHERE id = ? OR upper(identifier) = upper(?) LIMIT 1")
        .bind(idOrIdentifier, idOrIdentifier),
    );

  const findIssueRowById = (id: string) =>
    queryFirst<IssueRow>(db.prepare("SELECT * FROM issues WHERE id = ? LIMIT 1").bind(id));

  const findDocumentRow = (idOrSlug: string, projectId?: string) => {
    if (projectId !== undefined) {
      return queryFirst<DocumentRow>(
        db
          .prepare("SELECT * FROM documents WHERE project_id = ? AND (id = ? OR slug = ?) LIMIT 1")
          .bind(projectId, idOrSlug, idOrSlug),
      );
    }

    return queryFirst<DocumentRow>(
      db
        .prepare("SELECT * FROM documents WHERE id = ? OR slug = ? LIMIT 1")
        .bind(idOrSlug, idOrSlug),
    );
  };

  const latestSeq = () =>
    Effect.map(
      queryFirst<{ readonly seq: number }>(
        db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events"),
      ),
      (row) => row?.seq ?? 0,
    );

  const upsertSearchIndex = (
    entityType: SearchEntityType,
    entityId: string,
    projectId: string,
    title: string,
    body: string,
  ): D1PreparedStatement[] => [
    db
      .prepare("DELETE FROM search_fts WHERE entity_type = ? AND entity_id = ?")
      .bind(entityType, entityId),
    db
      .prepare(
        "INSERT INTO search_fts (entity_type, entity_id, project_id, title, body) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(entityType, entityId, projectId, title, body),
  ];

  const deleteSearchIndex = (
    entityType: SearchEntityType,
    entityId: string,
  ): D1PreparedStatement[] => [
    db
      .prepare("DELETE FROM search_fts WHERE entity_type = ? AND entity_id = ?")
      .bind(entityType, entityId),
  ];

  const findCycleRow = (id: string) =>
    queryFirst<CycleRow>(db.prepare("SELECT * FROM cycles WHERE id = ? LIMIT 1").bind(id));

  const listProjects = (): Effect.Effect<Project[], RepoError> =>
    Effect.map(
      queryAll<ProjectRow>(db.prepare("SELECT * FROM projects ORDER BY name COLLATE NOCASE ASC")),
      (rows) => {
        const projects: Project[] = [];

        for (const row of rows) {
          projects.push(projectFromRow(row));
        }

        return projects;
      },
    );

  const getProject = (idOrKey: string): Effect.Effect<Project, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findProjectRow(idOrKey);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Project "${idOrKey}" was not found`,
          resource: "project",
          id: idOrKey,
        });
      }

      return projectFromRow(row);
    });

  const createProject = (
    input: CreateProjectInput,
    actor: string,
  ): Effect.Effect<MutationResult<Project>, RepoError> =>
    Effect.gen(function* () {
      const key = input.key.trim().toUpperCase();

      if (key.length === 0) {
        return yield* new ValidationError({ message: "Project key is required", field: "key" });
      }

      const name = input.name.trim();

      if (name.length === 0) {
        return yield* new ValidationError({ message: "Project name is required", field: "name" });
      }

      const existing = yield* queryFirst<{ readonly id: string }>(
        db.prepare("SELECT id FROM projects WHERE upper(key) = upper(?) LIMIT 1").bind(key),
      );

      if (existing !== null) {
        return yield* new ConflictError({
          message: `Project key "${key}" is already in use`,
          resource: "project",
        });
      }

      const now = new Date().toISOString();

      const project: Project = {
        id: crypto.randomUUID(),
        key,
        name,
        githubRepo: input.githubRepo ?? null,
        githubInstallationId: input.githubInstallationId ?? null,
        createdAt: now,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO projects (id, key, name, github_repo, github_installation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          project.id,
          project.key,
          project.name,
          project.githubRepo,
          project.githubInstallationId,
          project.createdAt,
          project.updatedAt,
        );

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: project.id,
        entityType: "project",
        entityId: project.id,
        action: "created",
        payloadJson: JSON.stringify(project),
        actor,
        createdAt: now,
      });

      return { value: project, seq, projectId: project.id };
    });

  const updateProject = (
    id: string,
    input: UpdateProjectInput,
    actor: string,
  ): Effect.Effect<MutationResult<Project>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findProjectRow(id);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Project "${id}" was not found`,
          resource: "project",
          id,
        });
      }

      const current = projectFromRow(row);
      const nextKey = input.key === undefined ? current.key : input.key.trim().toUpperCase();
      const nextName = input.name === undefined ? current.name : input.name.trim();

      if (nextKey.length === 0) {
        return yield* new ValidationError({ message: "Project key is required", field: "key" });
      }

      if (nextName.length === 0) {
        return yield* new ValidationError({ message: "Project name is required", field: "name" });
      }

      if (nextKey !== current.key) {
        const duplicate = yield* queryFirst<{ readonly id: string }>(
          db
            .prepare("SELECT id FROM projects WHERE upper(key) = upper(?) AND id <> ? LIMIT 1")
            .bind(nextKey, current.id),
        );

        if (duplicate !== null) {
          return yield* new ConflictError({
            message: `Project key "${nextKey}" is already in use`,
            resource: "project",
          });
        }
      }

      const now = new Date().toISOString();

      const next: Project = {
        ...current,
        key: nextKey,
        name: nextName,
        githubRepo: input.githubRepo === undefined ? current.githubRepo : input.githubRepo,
        githubInstallationId:
          input.githubInstallationId === undefined
            ? current.githubInstallationId
            : input.githubInstallationId,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "UPDATE projects SET key = ?, name = ?, github_repo = ?, github_installation_id = ?, updated_at = ? WHERE id = ?",
        )
        .bind(
          next.key,
          next.name,
          next.githubRepo,
          next.githubInstallationId,
          next.updatedAt,
          next.id,
        );

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: next.id,
        entityType: "project",
        entityId: next.id,
        action: "updated",
        payloadJson: JSON.stringify(next),
        actor,
        createdAt: now,
      });

      return { value: next, seq, projectId: next.id };
    });

  const deleteProject = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<Project>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findProjectRow(id);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Project "${id}" was not found`,
          resource: "project",
          id,
        });
      }

      const project = projectFromRow(row);
      const now = new Date().toISOString();

      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            "DELETE FROM document_links WHERE document_id IN (SELECT id FROM documents WHERE project_id = ?) OR issue_id IN (SELECT id FROM issues WHERE project_id = ?)",
          )
          .bind(project.id, project.id),
        db
          .prepare(
            "DELETE FROM issue_relations WHERE source_issue_id IN (SELECT id FROM issues WHERE project_id = ?) OR target_issue_id IN (SELECT id FROM issues WHERE project_id = ?)",
          )
          .bind(project.id, project.id),
        db.prepare("DELETE FROM inbox_items WHERE project_id = ?").bind(project.id),
        db.prepare("DELETE FROM cycles WHERE project_id = ?").bind(project.id),
        db.prepare("DELETE FROM search_fts WHERE project_id = ?").bind(project.id),
        db
          .prepare(
            "DELETE FROM issue_comments WHERE issue_id IN (SELECT id FROM issues WHERE project_id = ?)",
          )
          .bind(project.id),
        db.prepare("DELETE FROM documents WHERE project_id = ?").bind(project.id),
        db.prepare("DELETE FROM issues WHERE project_id = ?").bind(project.id),
        db.prepare("DELETE FROM pull_requests WHERE project_id = ?").bind(project.id),
        db.prepare("DELETE FROM projects WHERE id = ?").bind(project.id),
      ];

      const seq = yield* batchWithEvent(db, statements, {
        projectId: project.id,
        entityType: "project",
        entityId: project.id,
        action: "deleted",
        payloadJson: JSON.stringify(project),
        actor,
        createdAt: now,
      });

      return { value: project, seq, projectId: project.id };
    });

  const listIssues = (filter: IssueFilter): Effect.Effect<Issue[], RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(filter.projectId);
      const conditions: string[] = [];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("project_id = ?");
        bindings.push(projectId);
      }

      if (filter.status !== undefined) {
        conditions.push("status = ?");
        bindings.push(filter.status);
      }

      if (filter.parentId !== undefined) {
        if (filter.parentId === null) {
          conditions.push("parent_id IS NULL");
        } else {
          conditions.push("parent_id = ?");
          bindings.push(filter.parentId);
        }
      }

      if (filter.cycleId !== undefined) {
        if (filter.cycleId === null) {
          conditions.push("cycle_id IS NULL");
        } else {
          conditions.push("cycle_id = ?");
          bindings.push(filter.cycleId);
        }
      }

      const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

      const rows = yield* queryAll<IssueRow>(
        db
          .prepare(`SELECT * FROM issues${whereClause} ORDER BY updated_at DESC, number DESC`)
          .bind(...bindings),
      );

      const issues: Issue[] = [];

      for (const row of rows) {
        issues.push(issueFromRow(row));
      }

      return issues;
    });

  const getIssueEntity = (idOrIdentifier: string): Effect.Effect<Issue, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findIssueRow(idOrIdentifier);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Issue "${idOrIdentifier}" was not found`,
          resource: "issue",
          id: idOrIdentifier,
        });
      }

      return issueFromRow(row);
    });

  const getIssue = (idOrIdentifier: string): Effect.Effect<IssueDetailResponse, RepoError> =>
    Effect.gen(function* () {
      const issue = yield* getIssueEntity(idOrIdentifier);

      const commentRows = yield* queryAll<IssueCommentRow>(
        db
          .prepare("SELECT * FROM issue_comments WHERE issue_id = ? ORDER BY created_at ASC")
          .bind(issue.id),
      );

      const comments: IssueComment[] = [];

      for (const row of commentRows) {
        comments.push(commentFromRow(row));
      }

      const documentRows = yield* queryAll<DocumentRow>(
        db
          .prepare(
            "SELECT d.* FROM documents d INNER JOIN document_links dl ON dl.document_id = d.id WHERE dl.issue_id = ? ORDER BY d.title COLLATE NOCASE ASC",
          )
          .bind(issue.id),
      );

      const linkedDocuments: Document[] = [];

      for (const row of documentRows) {
        linkedDocuments.push(documentFromRow(row));
      }

      const prRows = yield* queryAll<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? ORDER BY updated_at DESC")
          .bind(issue.projectId),
      );

      const linkedPullRequests: PullRequest[] = [];

      for (const row of prRows) {
        const pr = pullRequestFromRow(row);

        if (pr.linkedIssueIds.includes(issue.id)) {
          linkedPullRequests.push(pr);
        }
      }

      return { issue, comments, linkedDocuments, linkedPullRequests };
    });

  const createIssue = (
    input: CreateIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<Issue>, RepoError> =>
    Effect.gen(function* () {
      const projectRow = yield* findProjectRow(input.projectId);

      if (projectRow === null) {
        return yield* new NotFoundError({
          message: `Project "${input.projectId}" was not found`,
          resource: "project",
          id: input.projectId,
        });
      }

      const project = projectFromRow(projectRow);
      const title = input.title.trim();

      if (title.length === 0) {
        return yield* new ValidationError({ message: "Issue title is required", field: "title" });
      }

      const numberRow = yield* queryFirst<{ readonly next: number }>(
        db
          .prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM issues WHERE project_id = ?")
          .bind(project.id),
      );

      const number = numberRow?.next ?? 1;
      const now = new Date().toISOString();

      const issue: Issue = {
        id: crypto.randomUUID(),
        projectId: project.id,
        parentId: input.parentId ?? null,
        cycleId: input.cycleId ?? null,
        number,
        identifier: `${project.key}-${number}`,
        title,
        bodyMd: input.bodyMd ?? "",
        status: input.status ?? "backlog",
        priority: input.priority ?? "none",
        labels: input.labels ?? [],
        githubIssueNumber: input.githubIssueNumber ?? null,
        githubSyncEnabled: input.githubSyncEnabled ?? false,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO issues (id, project_id, parent_id, cycle_id, number, identifier, title, body_md, status, priority, labels, github_issue_number, github_sync_enabled, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          issue.id,
          issue.projectId,
          issue.parentId,
          issue.cycleId,
          issue.number,
          issue.identifier,
          issue.title,
          issue.bodyMd,
          issue.status,
          issue.priority,
          JSON.stringify(issue.labels),
          issue.githubIssueNumber,
          issue.githubSyncEnabled ? 1 : 0,
          issue.revision,
          issue.createdAt,
          issue.updatedAt,
        );

      const seq = yield* batchWithEvent(
        db,
        [
          statement,
          ...upsertSearchIndex(
            "issue",
            issue.id,
            issue.projectId,
            issue.title,
            `${issue.identifier}\n${issue.bodyMd}`,
          ),
        ],
        {
          projectId: issue.projectId,
          entityType: "issue",
          entityId: issue.id,
          action: "created",
          payloadJson: JSON.stringify(issue),
          actor,
          createdAt: now,
        },
      );

      return { value: issue, seq, projectId: issue.projectId };
    });

  const updateIssue = (
    id: string,
    input: UpdateIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<Issue>, RepoError> =>
    Effect.gen(function* () {
      const current = yield* getIssueEntity(id);

      if (input.revision !== undefined && input.revision !== current.revision) {
        return yield* new ConflictError({
          message: `Issue "${current.identifier}" has revision ${current.revision}, received ${input.revision}`,
          resource: "issue",
          id: current.id,
        });
      }

      const title = input.title === undefined ? current.title : input.title.trim();

      if (title.length === 0) {
        return yield* new ValidationError({ message: "Issue title is required", field: "title" });
      }

      const now = new Date().toISOString();

      const next: Issue = {
        ...current,
        title,
        bodyMd: input.bodyMd === undefined ? current.bodyMd : input.bodyMd,
        status: input.status === undefined ? current.status : input.status,
        priority: input.priority === undefined ? current.priority : input.priority,
        labels: input.labels === undefined ? current.labels : input.labels,
        parentId: input.parentId === undefined ? current.parentId : input.parentId,
        cycleId: input.cycleId === undefined ? current.cycleId : input.cycleId,
        githubIssueNumber:
          input.githubIssueNumber === undefined
            ? current.githubIssueNumber
            : input.githubIssueNumber,
        githubSyncEnabled:
          input.githubSyncEnabled === undefined
            ? current.githubSyncEnabled
            : input.githubSyncEnabled,
        revision: current.revision + 1,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "UPDATE issues SET title = ?, body_md = ?, status = ?, priority = ?, labels = ?, parent_id = ?, cycle_id = ?, github_issue_number = ?, github_sync_enabled = ?, revision = ?, updated_at = ? WHERE id = ?",
        )
        .bind(
          next.title,
          next.bodyMd,
          next.status,
          next.priority,
          JSON.stringify(next.labels),
          next.parentId,
          next.cycleId,
          next.githubIssueNumber,
          next.githubSyncEnabled ? 1 : 0,
          next.revision,
          next.updatedAt,
          next.id,
        );

      const seq = yield* batchWithEvent(
        db,
        [
          statement,
          ...upsertSearchIndex(
            "issue",
            next.id,
            next.projectId,
            next.title,
            `${next.identifier}\n${next.bodyMd}`,
          ),
        ],
        {
          projectId: next.projectId,
          entityType: "issue",
          entityId: next.id,
          action: "updated",
          payloadJson: JSON.stringify(next),
          actor,
          createdAt: now,
        },
      );

      return { value: next, seq, projectId: next.projectId };
    });

  const deleteIssue = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<Issue>, RepoError> =>
    Effect.gen(function* () {
      const issue = yield* getIssueEntity(id);
      const now = new Date().toISOString();

      const statements: D1PreparedStatement[] = [
        db.prepare("DELETE FROM document_links WHERE issue_id = ?").bind(issue.id),
        db
          .prepare("DELETE FROM issue_relations WHERE source_issue_id = ? OR target_issue_id = ?")
          .bind(issue.id, issue.id),
        db
          .prepare(
            "DELETE FROM search_fts WHERE (entity_type = 'issue' AND entity_id = ?) OR (entity_type = 'comment' AND entity_id IN (SELECT id FROM issue_comments WHERE issue_id = ?))",
          )
          .bind(issue.id, issue.id),
        db.prepare("DELETE FROM issue_comments WHERE issue_id = ?").bind(issue.id),
        db.prepare("DELETE FROM issues WHERE id = ?").bind(issue.id),
      ];

      const seq = yield* batchWithEvent(db, statements, {
        projectId: issue.projectId,
        entityType: "issue",
        entityId: issue.id,
        action: "deleted",
        payloadJson: JSON.stringify(issue),
        actor,
        createdAt: now,
      });

      return { value: issue, seq, projectId: issue.projectId };
    });

  const addComment = (
    input: CreateCommentInput,
    actor: string,
    githubCommentId?: number | null,
  ): Effect.Effect<MutationResult<IssueComment>, RepoError> =>
    Effect.gen(function* () {
      const issue = yield* getIssueEntity(input.issueId);
      const resolvedGithubCommentId = githubCommentId ?? null;

      if (resolvedGithubCommentId !== null) {
        const existingRow = yield* queryFirst<IssueCommentRow>(
          db
            .prepare(
              "SELECT * FROM issue_comments WHERE issue_id = ? AND github_comment_id = ? LIMIT 1",
            )
            .bind(issue.id, resolvedGithubCommentId),
        );

        if (existingRow !== null) {
          const existing = commentFromRow(existingRow);
          const now = new Date().toISOString();

          const updateStatement = db
            .prepare("UPDATE issue_comments SET body_md = ?, updated_at = ? WHERE id = ?")
            .bind(input.bodyMd, now, existing.id);

          const seq = yield* batchWithEvent(
            db,
            [
              updateStatement,
              ...upsertSearchIndex(
                "comment",
                existing.id,
                issue.projectId,
                `Comment on ${issue.identifier}`,
                input.bodyMd,
              ),
            ],
            {
              projectId: issue.projectId,
              entityType: "comment",
              entityId: existing.id,
              action: "updated",
              payloadJson: JSON.stringify({ ...existing, bodyMd: input.bodyMd, updatedAt: now }),
              actor,
              createdAt: now,
            },
          );

          return {
            value: { ...existing, bodyMd: input.bodyMd, updatedAt: now },
            seq,
            projectId: issue.projectId,
          };
        }
      }

      const now = new Date().toISOString();

      const author =
        input.author === undefined || input.author.trim().length === 0
          ? actor
          : input.author.trim();

      const comment: IssueComment = {
        id: crypto.randomUUID(),
        issueId: issue.id,
        author,
        bodyMd: input.bodyMd,
        githubCommentId: resolvedGithubCommentId,
        createdAt: now,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO issue_comments (id, issue_id, author, body_md, github_comment_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          comment.id,
          comment.issueId,
          comment.author,
          comment.bodyMd,
          comment.githubCommentId,
          comment.createdAt,
          comment.updatedAt,
        );

      const seq = yield* batchWithEvent(
        db,
        [
          statement,
          ...upsertSearchIndex(
            "comment",
            comment.id,
            issue.projectId,
            `Comment on ${issue.identifier}`,
            comment.bodyMd,
          ),
        ],
        {
          projectId: issue.projectId,
          entityType: "comment",
          entityId: comment.id,
          action: "created",
          payloadJson: JSON.stringify(comment),
          actor,
          createdAt: now,
        },
      );

      return { value: comment, seq, projectId: issue.projectId };
    });

  const listCycles = (filter?: CycleFilter): Effect.Effect<Cycle[], RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(filter?.projectId);
      const conditions: string[] = [];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("project_id = ?");
        bindings.push(projectId);
      }

      if (filter?.status !== undefined) {
        conditions.push("status = ?");
        bindings.push(filter.status);
      }

      const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

      const rows = yield* queryAll<CycleRow>(
        db
          .prepare(`SELECT * FROM cycles${whereClause} ORDER BY number DESC, created_at DESC`)
          .bind(...bindings),
      );

      const cycles: Cycle[] = [];

      for (const row of rows) {
        cycles.push(cycleFromRow(row));
      }

      return cycles;
    });

  const getCycle = (id: string): Effect.Effect<Cycle, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findCycleRow(id);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Cycle "${id}" was not found`,
          resource: "cycle",
          id,
        });
      }

      return cycleFromRow(row);
    });

  const createCycle = (
    input: CreateCycleInput,
    actor: string,
  ): Effect.Effect<MutationResult<Cycle>, RepoError> =>
    Effect.gen(function* () {
      const projectRow = yield* findProjectRow(input.projectId);

      if (projectRow === null) {
        return yield* new NotFoundError({
          message: `Project "${input.projectId}" was not found`,
          resource: "project",
          id: input.projectId,
        });
      }

      const project = projectFromRow(projectRow);
      const name = input.name.trim();
      const startsAt = input.startsAt.trim();
      const endsAt = input.endsAt.trim();

      if (name.length === 0) {
        return yield* new ValidationError({ message: "Cycle name is required", field: "name" });
      }

      if (startsAt.length === 0 || endsAt.length === 0) {
        return yield* new ValidationError({
          message: "Cycle start and end dates are required",
          field: "startsAt",
        });
      }

      const numberRow = yield* queryFirst<{ readonly next: number }>(
        db
          .prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM cycles WHERE project_id = ?")
          .bind(project.id),
      );

      const number = numberRow?.next ?? 1;
      const now = new Date().toISOString();

      const cycle: Cycle = {
        id: crypto.randomUUID(),
        projectId: project.id,
        number,
        name,
        startsAt,
        endsAt,
        status: input.status ?? "active",
        createdAt: now,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO cycles (id, project_id, number, name, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          cycle.id,
          cycle.projectId,
          cycle.number,
          cycle.name,
          cycle.startsAt,
          cycle.endsAt,
          cycle.status,
          cycle.createdAt,
          cycle.updatedAt,
        );

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: cycle.projectId,
        entityType: "cycle",
        entityId: cycle.id,
        action: "created",
        payloadJson: JSON.stringify(cycle),
        actor,
        createdAt: now,
      });

      return { value: cycle, seq, projectId: cycle.projectId };
    });

  const updateCycle = (
    id: string,
    input: UpdateCycleInput,
    actor: string,
  ): Effect.Effect<MutationResult<Cycle>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findCycleRow(id);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Cycle "${id}" was not found`,
          resource: "cycle",
          id,
        });
      }

      const current = cycleFromRow(row);
      const name = input.name === undefined ? current.name : input.name.trim();

      if (name.length === 0) {
        return yield* new ValidationError({ message: "Cycle name is required", field: "name" });
      }

      const startsAt = input.startsAt === undefined ? current.startsAt : input.startsAt.trim();
      const endsAt = input.endsAt === undefined ? current.endsAt : input.endsAt.trim();

      if (startsAt.length === 0 || endsAt.length === 0) {
        return yield* new ValidationError({
          message: "Cycle start and end dates are required",
          field: "startsAt",
        });
      }

      const now = new Date().toISOString();

      const next: Cycle = {
        ...current,
        name,
        startsAt,
        endsAt,
        status: input.status === undefined ? current.status : input.status,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "UPDATE cycles SET name = ?, starts_at = ?, ends_at = ?, status = ?, updated_at = ? WHERE id = ?",
        )
        .bind(next.name, next.startsAt, next.endsAt, next.status, next.updatedAt, next.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: next.projectId,
        entityType: "cycle",
        entityId: next.id,
        action: "updated",
        payloadJson: JSON.stringify(next),
        actor,
        createdAt: now,
      });

      return { value: next, seq, projectId: next.projectId };
    });

  const deleteCycle = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<Cycle>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* findCycleRow(id);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Cycle "${id}" was not found`,
          resource: "cycle",
          id,
        });
      }

      const cycle = cycleFromRow(row);
      const now = new Date().toISOString();

      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            "UPDATE issues SET cycle_id = NULL, revision = revision + 1, updated_at = ? WHERE cycle_id = ?",
          )
          .bind(now, cycle.id),
        db.prepare("DELETE FROM cycles WHERE id = ?").bind(cycle.id),
      ];

      const seq = yield* batchWithEvent(db, statements, {
        projectId: cycle.projectId,
        entityType: "cycle",
        entityId: cycle.id,
        action: "deleted",
        payloadJson: JSON.stringify(cycle),
        actor,
        createdAt: now,
      });

      return { value: cycle, seq, projectId: cycle.projectId };
    });

  const rolloverCycle = (
    cycleId: string,
    nextCycleId: string | undefined,
    actor: string,
  ): Effect.Effect<MutationResult<RolloverCycleResult>, RepoError> =>
    Effect.gen(function* () {
      const currentRow = yield* findCycleRow(cycleId);

      if (currentRow === null) {
        return yield* new NotFoundError({
          message: `Cycle "${cycleId}" was not found`,
          resource: "cycle",
          id: cycleId,
        });
      }

      const current = cycleFromRow(currentRow);
      const now = new Date().toISOString();
      const statements: D1PreparedStatement[] = [];
      let nextCycle: Cycle;

      if (nextCycleId !== undefined && nextCycleId.trim().length > 0) {
        const nextRow = yield* findCycleRow(nextCycleId.trim());

        if (nextRow === null) {
          return yield* new NotFoundError({
            message: `Cycle "${nextCycleId}" was not found`,
            resource: "cycle",
            id: nextCycleId,
          });
        }

        if (nextRow.project_id !== current.projectId) {
          return yield* new ValidationError({
            message: "Target cycle must belong to the same project",
            field: "nextCycleId",
          });
        }

        nextCycle = cycleFromRow(nextRow);
      } else {
        const numberRow = yield* queryFirst<{ readonly next: number }>(
          db
            .prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM cycles WHERE project_id = ?")
            .bind(current.projectId),
        );

        const number = numberRow?.next ?? 1;
        const startMs = Date.parse(current.startsAt);
        const endMs = Date.parse(current.endsAt);

        const duration =
          Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
            ? endMs - startMs
            : 14 * 24 * 60 * 60 * 1000;

        const nextStart = Number.isFinite(endMs) ? new Date(endMs).toISOString() : now;

        const nextEnd = new Date(
          (Number.isFinite(endMs) ? endMs : Date.parse(now)) + duration,
        ).toISOString();

        nextCycle = {
          id: crypto.randomUUID(),
          projectId: current.projectId,
          number,
          name: `${current.name} (next)`,
          startsAt: nextStart,
          endsAt: nextEnd,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };

        statements.push(
          db
            .prepare(
              "INSERT INTO cycles (id, project_id, number, name, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              nextCycle.id,
              nextCycle.projectId,
              nextCycle.number,
              nextCycle.name,
              nextCycle.startsAt,
              nextCycle.endsAt,
              nextCycle.status,
              nextCycle.createdAt,
              nextCycle.updatedAt,
            ),
        );
      }

      const countRow = yield* queryFirst<{ readonly count: number }>(
        db
          .prepare(
            "SELECT COUNT(*) AS count FROM issues WHERE cycle_id = ? AND status NOT IN ('done', 'canceled')",
          )
          .bind(current.id),
      );

      const movedIssueCount = countRow?.count ?? 0;

      statements.push(
        db
          .prepare(
            "UPDATE issues SET cycle_id = ?, revision = revision + 1, updated_at = ? WHERE cycle_id = ? AND status NOT IN ('done', 'canceled')",
          )
          .bind(nextCycle.id, now, current.id),
        db
          .prepare("UPDATE cycles SET status = 'completed', updated_at = ? WHERE id = ?")
          .bind(now, current.id),
      );

      const completedCycle: Cycle = { ...current, status: "completed", updatedAt: now };

      const result: RolloverCycleResult = {
        cycle: completedCycle,
        nextCycle,
        movedIssueCount,
      };

      const seq = yield* batchWithEvent(db, statements, {
        projectId: current.projectId,
        entityType: "cycle",
        entityId: current.id,
        action: "rolled_over",
        payloadJson: JSON.stringify(result),
        actor,
        createdAt: now,
      });

      return { value: result, seq, projectId: current.projectId };
    });

  const listRelations = (issueId: string): Effect.Effect<IssueRelation[], RepoError> =>
    Effect.gen(function* () {
      const issueRow = yield* findIssueRow(issueId);

      if (issueRow === null) {
        return yield* new NotFoundError({
          message: `Issue "${issueId}" was not found`,
          resource: "issue",
          id: issueId,
        });
      }

      const rows = yield* queryAll<IssueRelationRow>(
        db
          .prepare(
            "SELECT * FROM issue_relations WHERE source_issue_id = ? OR target_issue_id = ? ORDER BY created_at ASC",
          )
          .bind(issueRow.id, issueRow.id),
      );

      const relations: IssueRelation[] = [];

      for (const row of rows) {
        relations.push(relationFromRow(row));
      }

      return relations;
    });

  const createRelation = (
    input: CreateIssueRelationInput,
    actor: string,
  ): Effect.Effect<MutationResult<IssueRelation>, RepoError> =>
    Effect.gen(function* () {
      const sourceRef = input.sourceIssueId?.trim() ?? "";
      const targetRef = input.targetIssueId.trim();

      if (sourceRef.length === 0 || targetRef.length === 0) {
        return yield* new ValidationError({
          message: "Both source and target issues are required",
          field: "targetIssueId",
        });
      }

      const sourceRow = yield* findIssueRow(sourceRef);
      const targetRow = yield* findIssueRow(targetRef);

      if (sourceRow === null) {
        return yield* new NotFoundError({
          message: `Issue "${sourceRef}" was not found`,
          resource: "issue",
          id: sourceRef,
        });
      }

      if (targetRow === null) {
        return yield* new NotFoundError({
          message: `Issue "${targetRef}" was not found`,
          resource: "issue",
          id: targetRef,
        });
      }

      if (sourceRow.id === targetRow.id) {
        return yield* new ValidationError({
          message: "An issue cannot be related to itself",
          field: "targetIssueId",
        });
      }

      if (sourceRow.project_id !== targetRow.project_id) {
        return yield* new ValidationError({
          message: "Related issues must belong to the same project",
          field: "targetIssueId",
        });
      }

      const kind = input.kind ?? "relates_to";

      const existing = yield* queryFirst<IssueRelationRow>(
        db
          .prepare(
            "SELECT * FROM issue_relations WHERE source_issue_id = ? AND target_issue_id = ? AND kind = ? LIMIT 1",
          )
          .bind(sourceRow.id, targetRow.id, kind),
      );

      if (existing !== null) {
        return yield* new ConflictError({
          message: "Issue relation already exists",
          resource: "issue_relation",
          id: existing.id,
        });
      }

      const now = new Date().toISOString();

      const relation: IssueRelation = {
        id: crypto.randomUUID(),
        sourceIssueId: sourceRow.id,
        targetIssueId: targetRow.id,
        kind,
        createdAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO issue_relations (id, source_issue_id, target_issue_id, kind, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(
          relation.id,
          relation.sourceIssueId,
          relation.targetIssueId,
          relation.kind,
          relation.createdAt,
        );

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: sourceRow.project_id,
        entityType: "relation",
        entityId: relation.id,
        action: "created",
        payloadJson: JSON.stringify(relation),
        actor,
        createdAt: now,
      });

      return { value: relation, seq, projectId: sourceRow.project_id };
    });

  const deleteRelation = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<IssueRelation>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<IssueRelationRow>(
        db.prepare("SELECT * FROM issue_relations WHERE id = ? LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Issue relation "${id}" was not found`,
          resource: "issue_relation",
          id,
        });
      }

      const relation = relationFromRow(row);
      const sourceRow = yield* findIssueRowById(relation.sourceIssueId);
      const projectId = sourceRow?.project_id ?? null;
      const now = new Date().toISOString();
      const statement = db.prepare("DELETE FROM issue_relations WHERE id = ?").bind(relation.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId,
        entityType: "relation",
        entityId: relation.id,
        action: "deleted",
        payloadJson: JSON.stringify(relation),
        actor,
        createdAt: now,
      });

      return { value: relation, seq, projectId };
    });

  const listInbox = (filter?: InboxFilter): Effect.Effect<InboxItem[], RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(filter?.projectId);
      const conditions: string[] = [];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("(project_id = ? OR project_id IS NULL)");
        bindings.push(projectId);
      }

      if (filter?.unreadOnly === true) {
        conditions.push("read_at IS NULL");
      }

      const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

      const rows = yield* queryAll<InboxItemRow>(
        db
          .prepare(`SELECT * FROM inbox_items${whereClause} ORDER BY created_at DESC, rowid DESC`)
          .bind(...bindings),
      );

      const items: InboxItem[] = [];

      for (const row of rows) {
        items.push(inboxItemFromRow(row));
      }

      return items;
    });

  const createInboxItem = (
    input: CreateInboxItemInput,
    actor: string,
  ): Effect.Effect<MutationResult<InboxItem>, RepoError> =>
    Effect.gen(function* () {
      const title = input.title.trim();

      if (title.length === 0) {
        return yield* new ValidationError({ message: "Inbox title is required", field: "title" });
      }

      const now = new Date().toISOString();

      const item: InboxItem = {
        id: crypto.randomUUID(),
        projectId: input.projectId,
        kind: input.kind,
        title,
        body: input.body ?? "",
        entityType: input.entityType,
        entityId: input.entityId,
        readAt: null,
        createdAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO inbox_items (id, project_id, kind, title, body, entity_type, entity_id, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          item.id,
          item.projectId,
          item.kind,
          item.title,
          item.body,
          item.entityType,
          item.entityId,
          item.readAt,
          item.createdAt,
        );

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: item.projectId,
        entityType: "inbox",
        entityId: item.id,
        action: "created",
        payloadJson: JSON.stringify(item),
        actor,
        createdAt: now,
      });

      return { value: item, seq, projectId: item.projectId };
    });

  const markInboxRead = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<InboxItem>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<InboxItemRow>(
        db.prepare("SELECT * FROM inbox_items WHERE id = ? LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Inbox item "${id}" was not found`,
          resource: "inbox_item",
          id,
        });
      }

      const current = inboxItemFromRow(row);

      if (current.readAt !== null) {
        return { value: current, seq: 0, projectId: current.projectId };
      }

      const now = new Date().toISOString();
      const next: InboxItem = { ...current, readAt: now };

      const statement = db
        .prepare("UPDATE inbox_items SET read_at = ? WHERE id = ?")
        .bind(now, next.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: next.projectId,
        entityType: "inbox",
        entityId: next.id,
        action: "read",
        payloadJson: JSON.stringify(next),
        actor,
        createdAt: now,
      });

      return { value: next, seq, projectId: next.projectId };
    });

  const markAllInboxRead = (
    projectIdInput: string | undefined,
    actor: string,
  ): Effect.Effect<MutationResult<number>, RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(projectIdInput);
      const conditions = ["read_at IS NULL"];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("(project_id = ? OR project_id IS NULL)");
        bindings.push(projectId);
      }

      const whereClause = ` WHERE ${conditions.join(" AND ")}`;

      const countRow = yield* queryFirst<{ readonly count: number }>(
        db.prepare(`SELECT COUNT(*) AS count FROM inbox_items${whereClause}`).bind(...bindings),
      );

      const count = countRow?.count ?? 0;

      if (count === 0) {
        return { value: 0, seq: 0, projectId: projectId ?? null };
      }

      const now = new Date().toISOString();

      const statement = db
        .prepare(`UPDATE inbox_items SET read_at = ?${whereClause}`)
        .bind(now, ...bindings);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: projectId ?? null,
        entityType: "inbox",
        entityId: "all",
        action: "read_all",
        payloadJson: JSON.stringify({ updated: count, readAt: now }),
        actor,
        createdAt: now,
      });

      return { value: count, seq, projectId: projectId ?? null };
    });

  const deleteInboxItem = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<InboxItem>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<InboxItemRow>(
        db.prepare("SELECT * FROM inbox_items WHERE id = ? LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Inbox item "${id}" was not found`,
          resource: "inbox_item",
          id,
        });
      }

      const item = inboxItemFromRow(row);
      const now = new Date().toISOString();
      const statement = db.prepare("DELETE FROM inbox_items WHERE id = ?").bind(item.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: item.projectId,
        entityType: "inbox",
        entityId: item.id,
        action: "deleted",
        payloadJson: JSON.stringify(item),
        actor,
        createdAt: now,
      });

      return { value: item, seq, projectId: item.projectId };
    });

  const buildFtsMatchQuery = (query: string): string => {
    const tokens = query.match(/[A-Za-z0-9_]+/gu) ?? [];
    const terms: string[] = [];

    for (const token of tokens.slice(0, 12)) {
      const escaped = token.replaceAll('"', '""');

      if (escaped.length > 0) {
        terms.push(`"${escaped}"*`);
      }
    }

    return terms.join(" AND ");
  };

  const truncateSnippet = (text: string, query: string): string => {
    const trimmed = text.trim();

    if (trimmed.length <= 240) {
      return trimmed;
    }

    const lower = trimmed.toLowerCase();
    const index = lower.indexOf(query.toLowerCase());

    if (index < 0) {
      return `${trimmed.slice(0, 237)}...`;
    }

    const start = Math.max(0, index - 80);
    const end = Math.min(trimmed.length, index + query.length + 140);
    const prefix = start > 0 ? "..." : "";
    const suffix = end < trimmed.length ? "..." : "";

    return `${prefix}${trimmed.slice(start, end)}${suffix}`;
  };

  const snippetForBody = (title: string, bodyMd: string, query: string): string => {
    if (bodyMd.toLowerCase().includes(query.toLowerCase())) {
      return truncateSnippet(bodyMd, query);
    }

    return title;
  };

  const enrichFtsHits = (rows: SearchRow[]): Effect.Effect<SearchHit[], RepoError> =>
    Effect.gen(function* () {
      const hits: SearchHit[] = [];

      for (const row of rows) {
        let identifier: string | null = null;

        if (row.entity_type === "issue") {
          const issue = yield* queryFirst<{ readonly identifier: string }>(
            db.prepare("SELECT identifier FROM issues WHERE id = ? LIMIT 1").bind(row.entity_id),
          );

          identifier = issue?.identifier ?? null;
        } else if (row.entity_type === "comment") {
          const comment = yield* queryFirst<{ readonly identifier: string }>(
            db
              .prepare(
                "SELECT i.identifier AS identifier FROM issue_comments c INNER JOIN issues i ON i.id = c.issue_id WHERE c.id = ? LIMIT 1",
              )
              .bind(row.entity_id),
          );

          identifier = comment?.identifier ?? null;
        }

        hits.push({
          entityType: parseSearchEntityType(row.entity_type),
          entityId: row.entity_id,
          projectId: row.project_id,
          title: row.title,
          snippet: row.snippet ?? "",
          identifier,
        });
      }

      return hits;
    });

  const searchWorkspace = (
    rawQuery: string,
    projectIdInput?: string,
    limit?: number,
  ): Effect.Effect<SearchHit[], RepoError> =>
    Effect.gen(function* () {
      const query = rawQuery.trim();
      const projectId = yield* resolveProjectId(projectIdInput);

      const maxResults =
        limit !== undefined && Number.isFinite(limit) && limit > 0
          ? Math.min(Math.floor(limit), 100)
          : 25;

      if (query.length === 0) {
        return [];
      }

      const matchQuery = buildFtsMatchQuery(query);

      if (matchQuery.length > 0) {
        const conditions = ["search_fts MATCH ?"];
        const bindings: Array<string | number | null> = [matchQuery];

        if (projectId !== undefined) {
          conditions.push("project_id = ?");
          bindings.push(projectId);
        }

        bindings.push(maxResults);

        const ftsRows = yield* queryAll<SearchRow>(
          db
            .prepare(
              `SELECT entity_type, entity_id, project_id, title, snippet(search_fts, 4, '', '', '...', 16) AS snippet FROM search_fts WHERE ${conditions.join(" AND ")} ORDER BY bm25(search_fts) LIMIT ?`,
            )
            .bind(...bindings),
        ).pipe(Effect.catch(() => Effect.succeed([])));

        if (ftsRows.length > 0) {
          return yield* enrichFtsHits(ftsRows);
        }
      }

      const hits: SearchHit[] = [];
      const lowerQuery = query.toLowerCase();

      const issueConditions = [
        "(instr(lower(title), ?) > 0 OR instr(lower(body_md), ?) > 0 OR instr(lower(identifier), ?) > 0)",
      ];

      const issueBindings: Array<string | number | null> = [lowerQuery, lowerQuery, lowerQuery];

      if (projectId !== undefined) {
        issueConditions.push("project_id = ?");
        issueBindings.push(projectId);
      }

      issueBindings.push(maxResults);

      const issueRows = yield* queryAll<{
        readonly id: string;
        readonly project_id: string;
        readonly identifier: string;
        readonly title: string;
        readonly body_md: string;
      }>(
        db
          .prepare(
            `SELECT id, project_id, identifier, title, body_md FROM issues WHERE ${issueConditions.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`,
          )
          .bind(...issueBindings),
      );

      for (const row of issueRows) {
        hits.push({
          entityType: "issue",
          entityId: row.id,
          projectId: row.project_id,
          title: row.title,
          snippet: snippetForBody(row.title, row.body_md, query),
          identifier: row.identifier,
        });
      }

      const commentConditions = [
        "(instr(lower(c.body_md), ?) > 0 OR instr(lower(i.title), ?) > 0 OR instr(lower(i.identifier), ?) > 0)",
      ];

      const commentBindings: Array<string | number | null> = [lowerQuery, lowerQuery, lowerQuery];

      if (projectId !== undefined) {
        commentConditions.push("i.project_id = ?");
        commentBindings.push(projectId);
      }

      commentBindings.push(maxResults);

      const commentRows = yield* queryAll<{
        readonly id: string;
        readonly project_id: string;
        readonly identifier: string;
        readonly body_md: string;
      }>(
        db
          .prepare(
            `SELECT c.id AS id, i.project_id AS project_id, i.identifier AS identifier, c.body_md AS body_md FROM issue_comments c INNER JOIN issues i ON i.id = c.issue_id WHERE ${commentConditions.join(" AND ")} ORDER BY c.created_at DESC LIMIT ?`,
          )
          .bind(...commentBindings),
      );

      for (const row of commentRows) {
        hits.push({
          entityType: "comment",
          entityId: row.id,
          projectId: row.project_id,
          title: `Comment on ${row.identifier}`,
          snippet: truncateSnippet(row.body_md, query),
          identifier: row.identifier,
        });
      }

      const documentConditions = ["(instr(lower(title), ?) > 0 OR instr(lower(body_md), ?) > 0)"];
      const documentBindings: Array<string | number | null> = [lowerQuery, lowerQuery];

      if (projectId !== undefined) {
        documentConditions.push("project_id = ?");
        documentBindings.push(projectId);
      }

      documentBindings.push(maxResults);

      const documentRows = yield* queryAll<{
        readonly id: string;
        readonly project_id: string;
        readonly title: string;
        readonly body_md: string;
      }>(
        db
          .prepare(
            `SELECT id, project_id, title, body_md FROM documents WHERE ${documentConditions.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`,
          )
          .bind(...documentBindings),
      );

      for (const row of documentRows) {
        hits.push({
          entityType: "document",
          entityId: row.id,
          projectId: row.project_id,
          title: row.title,
          snippet: snippetForBody(row.title, row.body_md, query),
          identifier: null,
        });
      }

      const prConditions = ["(instr(lower(title), ?) > 0 OR instr(lower(body_md), ?) > 0)"];
      const prBindings: Array<string | number | null> = [lowerQuery, lowerQuery];

      if (projectId !== undefined) {
        prConditions.push("project_id = ?");
        prBindings.push(projectId);
      }

      prBindings.push(maxResults);

      const prRows = yield* queryAll<{
        readonly id: string;
        readonly project_id: string;
        readonly title: string;
        readonly body_md: string;
      }>(
        db
          .prepare(
            `SELECT id, project_id, title, body_md FROM pull_requests WHERE ${prConditions.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`,
          )
          .bind(...prBindings),
      );

      for (const row of prRows) {
        hits.push({
          entityType: "pr",
          entityId: row.id,
          projectId: row.project_id,
          title: row.title,
          snippet: snippetForBody(row.title, row.body_md, query),
          identifier: null,
        });
      }

      return hits.slice(0, maxResults);
    });

  const listDocuments = (filter: DocumentFilter): Effect.Effect<Document[], RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(filter.projectId);
      const conditions: string[] = [];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("project_id = ?");
        bindings.push(projectId);
      }

      if (filter.parentId !== undefined) {
        if (filter.parentId === null) {
          conditions.push("parent_id IS NULL");
        } else {
          conditions.push("parent_id = ?");
          bindings.push(filter.parentId);
        }
      }

      const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

      const rows = yield* queryAll<DocumentRow>(
        db
          .prepare(`SELECT * FROM documents${whereClause} ORDER BY updated_at DESC`)
          .bind(...bindings),
      );

      const documents: Document[] = [];

      for (const row of rows) {
        documents.push(documentFromRow(row));
      }

      return documents;
    });

  const getDocument = (
    idOrSlug: string,
    projectId?: string,
  ): Effect.Effect<DocumentWithLinks, RepoError> =>
    Effect.gen(function* () {
      const projectFilter = yield* resolveProjectId(projectId);
      const row = yield* findDocumentRow(idOrSlug, projectFilter);

      if (row === null) {
        return yield* new NotFoundError({
          message: `Document "${idOrSlug}" was not found`,
          resource: "document",
          id: idOrSlug,
        });
      }

      const linkRows = yield* queryAll<{ readonly issue_id: string }>(
        db
          .prepare("SELECT issue_id FROM document_links WHERE document_id = ? ORDER BY issue_id")
          .bind(row.id),
      );

      const linkedIssueIds: string[] = [];

      for (const linkRow of linkRows) {
        linkedIssueIds.push(linkRow.issue_id);
      }

      return { document: documentFromRow(row), linkedIssueIds };
    });

  const createDocument = (
    input: CreateDocumentInput,
    actor: string,
  ): Effect.Effect<MutationResult<Document>, RepoError> =>
    Effect.gen(function* () {
      const projectRow = yield* findProjectRow(input.projectId);

      if (projectRow === null) {
        return yield* new NotFoundError({
          message: `Project "${input.projectId}" was not found`,
          resource: "project",
          id: input.projectId,
        });
      }

      const project = projectFromRow(projectRow);
      const title = input.title.trim();

      if (title.length === 0) {
        return yield* new ValidationError({
          message: "Document title is required",
          field: "title",
        });
      }

      let slug =
        input.slug === undefined || input.slug.trim().length === 0
          ? slugify(title)
          : slugify(input.slug);

      let existingSlug = yield* queryFirst<{ readonly id: string }>(
        db
          .prepare("SELECT id FROM documents WHERE project_id = ? AND slug = ? LIMIT 1")
          .bind(project.id, slug),
      );

      let suffix = 2;

      while (existingSlug !== null) {
        slug = `${slugify(input.slug ?? title)}-${suffix}`;
        suffix += 1;
        existingSlug = yield* queryFirst<{ readonly id: string }>(
          db
            .prepare("SELECT id FROM documents WHERE project_id = ? AND slug = ? LIMIT 1")
            .bind(project.id, slug),
        );
      }

      const now = new Date().toISOString();

      const document: Document = {
        id: crypto.randomUUID(),
        projectId: project.id,
        parentId: input.parentId ?? null,
        slug,
        title,
        bodyMd: input.bodyMd ?? "",
        format: input.format ?? "markdown",
        blobKey: input.blobKey ?? null,
        contentType: input.contentType ?? null,
        byteSize: input.byteSize ?? null,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO documents (id, project_id, parent_id, slug, title, body_md, format, blob_key, content_type, byte_size, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          document.id,
          document.projectId,
          document.parentId,
          document.slug,
          document.title,
          document.bodyMd,
          document.format,
          document.blobKey,
          document.contentType,
          document.byteSize,
          document.revision,
          document.createdAt,
          document.updatedAt,
        );

      const seq = yield* batchWithEvent(
        db,
        [
          statement,
          ...upsertSearchIndex(
            "document",
            document.id,
            document.projectId,
            document.title,
            document.bodyMd,
          ),
        ],
        {
          projectId: document.projectId,
          entityType: "document",
          entityId: document.id,
          action: "created",
          payloadJson: JSON.stringify(document),
          actor,
          createdAt: now,
        },
      );

      return { value: document, seq, projectId: document.projectId };
    });

  const updateDocument = (
    id: string,
    input: UpdateDocumentInput,
    actor: string,
  ): Effect.Effect<MutationResult<Document>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<DocumentRow>(
        db.prepare("SELECT * FROM documents WHERE id = ? LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Document "${id}" was not found`,
          resource: "document",
          id,
        });
      }

      const current = documentFromRow(row);

      if (input.revision !== undefined && input.revision !== current.revision) {
        return yield* new ConflictError({
          message: `Document "${current.slug}" has revision ${current.revision}, received ${input.revision}`,
          resource: "document",
          id: current.id,
        });
      }

      const title = input.title === undefined ? current.title : input.title.trim();

      if (title.length === 0) {
        return yield* new ValidationError({
          message: "Document title is required",
          field: "title",
        });
      }

      const nextSlug =
        input.slug === undefined || input.slug.trim().length === 0
          ? current.slug
          : slugify(input.slug);

      if (nextSlug !== current.slug) {
        const duplicate = yield* queryFirst<{ readonly id: string }>(
          db
            .prepare(
              "SELECT id FROM documents WHERE project_id = ? AND slug = ? AND id <> ? LIMIT 1",
            )
            .bind(current.projectId, nextSlug, current.id),
        );

        if (duplicate !== null) {
          return yield* new ConflictError({
            message: `Document slug "${nextSlug}" is already in use`,
            resource: "document",
          });
        }
      }

      const now = new Date().toISOString();

      const next: Document = {
        ...current,
        parentId: input.parentId === undefined ? current.parentId : input.parentId,
        slug: nextSlug,
        title,
        bodyMd: input.bodyMd === undefined ? current.bodyMd : input.bodyMd,
        format: input.format === undefined ? current.format : input.format,
        blobKey: input.blobKey === undefined ? current.blobKey : input.blobKey,
        contentType: input.contentType === undefined ? current.contentType : input.contentType,
        byteSize: input.byteSize === undefined ? current.byteSize : input.byteSize,
        revision: current.revision + 1,
        updatedAt: now,
      };

      const statement = db
        .prepare(
          "UPDATE documents SET parent_id = ?, slug = ?, title = ?, body_md = ?, format = ?, blob_key = ?, content_type = ?, byte_size = ?, revision = ?, updated_at = ? WHERE id = ?",
        )
        .bind(
          next.parentId,
          next.slug,
          next.title,
          next.bodyMd,
          next.format,
          next.blobKey,
          next.contentType,
          next.byteSize,
          next.revision,
          next.updatedAt,
          next.id,
        );

      const seq = yield* batchWithEvent(
        db,
        [
          statement,
          ...upsertSearchIndex("document", next.id, next.projectId, next.title, next.bodyMd),
        ],
        {
          projectId: next.projectId,
          entityType: "document",
          entityId: next.id,
          action: "updated",
          payloadJson: JSON.stringify(next),
          actor,
          createdAt: now,
        },
      );

      return { value: next, seq, projectId: next.projectId };
    });

  const listProjectDocumentBlobKeys = (projectId: string): Effect.Effect<string[], RepoError> =>
    Effect.gen(function* () {
      const resolved = yield* resolveProjectId(projectId);

      if (resolved === undefined) {
        return [];
      }

      const rows = yield* queryAll<{ readonly blob_key: string | null }>(
        db
          .prepare("SELECT blob_key FROM documents WHERE project_id = ? AND blob_key IS NOT NULL")
          .bind(resolved),
      );

      const keys: string[] = [];

      for (const row of rows) {
        if (row.blob_key !== null && row.blob_key.length > 0) {
          keys.push(row.blob_key);
        }
      }

      return keys;
    });

  const deleteDocument = (
    id: string,
    actor: string,
  ): Effect.Effect<MutationResult<Document>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<DocumentRow>(
        db.prepare("SELECT * FROM documents WHERE id = ? LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Document "${id}" was not found`,
          resource: "document",
          id,
        });
      }

      const document = documentFromRow(row);
      const now = new Date().toISOString();

      const statements: D1PreparedStatement[] = [
        db.prepare("DELETE FROM document_links WHERE document_id = ?").bind(document.id),
        db.prepare("UPDATE documents SET parent_id = NULL WHERE parent_id = ?").bind(document.id),
        ...deleteSearchIndex("document", document.id),
        db.prepare("DELETE FROM documents WHERE id = ?").bind(document.id),
      ];

      const seq = yield* batchWithEvent(db, statements, {
        projectId: document.projectId,
        entityType: "document",
        entityId: document.id,
        action: "deleted",
        payloadJson: JSON.stringify(document),
        actor,
        createdAt: now,
      });

      return { value: document, seq, projectId: document.projectId };
    });

  const linkDocumentIssue = (
    input: LinkDocumentIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<DocumentLink>, RepoError> =>
    Effect.gen(function* () {
      const documentRow = yield* queryFirst<DocumentRow>(
        db.prepare("SELECT * FROM documents WHERE id = ? LIMIT 1").bind(input.documentId),
      );

      if (documentRow === null) {
        return yield* new NotFoundError({
          message: `Document "${input.documentId}" was not found`,
          resource: "document",
          id: input.documentId,
        });
      }

      const issueRow = yield* findIssueRowById(input.issueId);

      if (issueRow === null) {
        return yield* new NotFoundError({
          message: `Issue "${input.issueId}" was not found`,
          resource: "issue",
          id: input.issueId,
        });
      }

      if (documentRow.project_id !== issueRow.project_id) {
        return yield* new ValidationError({
          message: "Document and issue must belong to the same project",
          field: "issueId",
        });
      }

      const existing = yield* queryFirst<DocumentLinkRow>(
        db
          .prepare("SELECT * FROM document_links WHERE document_id = ? AND issue_id = ? LIMIT 1")
          .bind(input.documentId, input.issueId),
      );

      const link: DocumentLink = {
        documentId: input.documentId,
        issueId: input.issueId,
      };

      if (existing !== null) {
        return { value: link, seq: 0, projectId: documentRow.project_id };
      }

      const now = new Date().toISOString();

      const statement = db
        .prepare("INSERT INTO document_links (document_id, issue_id) VALUES (?, ?)")
        .bind(link.documentId, link.issueId);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: documentRow.project_id,
        entityType: "document",
        entityId: link.documentId,
        action: "linked",
        payloadJson: JSON.stringify(link),
        actor,
        createdAt: now,
      });

      return { value: link, seq, projectId: documentRow.project_id };
    });

  const unlinkDocumentIssue = (
    input: LinkDocumentIssueInput,
    actor: string,
  ): Effect.Effect<MutationResult<DocumentLink>, RepoError> =>
    Effect.gen(function* () {
      const documentRow = yield* queryFirst<DocumentRow>(
        db.prepare("SELECT * FROM documents WHERE id = ? LIMIT 1").bind(input.documentId),
      );

      if (documentRow === null) {
        return yield* new NotFoundError({
          message: `Document "${input.documentId}" was not found`,
          resource: "document",
          id: input.documentId,
        });
      }

      const existing = yield* queryFirst<DocumentLinkRow>(
        db
          .prepare("SELECT * FROM document_links WHERE document_id = ? AND issue_id = ? LIMIT 1")
          .bind(input.documentId, input.issueId),
      );

      if (existing === null) {
        return yield* new NotFoundError({
          message: "Document link was not found",
          resource: "document_link",
          id: `${input.documentId}:${input.issueId}`,
        });
      }

      const now = new Date().toISOString();

      const link: DocumentLink = {
        documentId: input.documentId,
        issueId: input.issueId,
      };

      const statement = db
        .prepare("DELETE FROM document_links WHERE document_id = ? AND issue_id = ?")
        .bind(link.documentId, link.issueId);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: documentRow.project_id,
        entityType: "document",
        entityId: link.documentId,
        action: "unlinked",
        payloadJson: JSON.stringify(link),
        actor,
        createdAt: now,
      });

      return { value: link, seq, projectId: documentRow.project_id };
    });

  const listPullRequests = (filter: PrFilter): Effect.Effect<PullRequest[], RepoError> =>
    Effect.gen(function* () {
      const projectId = yield* resolveProjectId(filter.projectId);
      const conditions: string[] = [];
      const bindings: Array<string | number | null> = [];

      if (projectId !== undefined) {
        conditions.push("project_id = ?");
        bindings.push(projectId);
      }

      if (filter.state !== undefined) {
        conditions.push("state = ?");
        bindings.push(filter.state);
      }

      const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

      const rows = yield* queryAll<PullRequestRow>(
        db
          .prepare(`SELECT * FROM pull_requests${whereClause} ORDER BY updated_at DESC`)
          .bind(...bindings),
      );

      const pullRequests: PullRequest[] = [];

      for (const row of rows) {
        pullRequests.push(pullRequestFromRow(row));
      }

      return pullRequests;
    });

  const getPullRequest = (
    idOrNumber: string,
    projectId?: string,
  ): Effect.Effect<PullRequest, RepoError> =>
    Effect.gen(function* () {
      const projectFilter = yield* resolveProjectId(projectId);
      const numeric = Number(idOrNumber);
      const isNumeric = idOrNumber.trim().length > 0 && Number.isFinite(numeric);
      const bindings: Array<string | number | null> = [];
      let query = "SELECT * FROM pull_requests WHERE ";

      if (isNumeric) {
        query += "(id = ? OR github_number = ?)";
        bindings.push(idOrNumber, Math.trunc(numeric));
      } else {
        query += "id = ?";
        bindings.push(idOrNumber);
      }

      if (projectFilter !== undefined) {
        query += " AND project_id = ?";
        bindings.push(projectFilter);
      }

      query += " LIMIT 1";
      const row = yield* queryFirst<PullRequestRow>(db.prepare(query).bind(...bindings));

      if (row === null) {
        return yield* new NotFoundError({
          message: `Pull request "${idOrNumber}" was not found`,
          resource: "pull_request",
          id: idOrNumber,
        });
      }

      return pullRequestFromRow(row);
    });

  const findPullRequestByGithubNumber = (
    projectId: string,
    githubNumber: number,
  ): Effect.Effect<PullRequest | null, RepoError> =>
    Effect.map(
      queryFirst<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? AND github_number = ? LIMIT 1")
          .bind(projectId, githubNumber),
      ),
      (row) => (row === null ? null : pullRequestFromRow(row)),
    );

  const findProjectByGithubRepo = (
    repoFullName: string,
  ): Effect.Effect<Project | null, RepoError> =>
    Effect.map(
      queryFirst<ProjectRow>(
        db
          .prepare("SELECT * FROM projects WHERE lower(github_repo) = lower(?) LIMIT 1")
          .bind(repoFullName),
      ),
      (row) => (row === null ? null : projectFromRow(row)),
    );

  const findIssueByGithubNumber = (
    projectId: string,
    githubIssueNumber: number,
  ): Effect.Effect<Issue | null, RepoError> =>
    Effect.map(
      queryFirst<IssueRow>(
        db
          .prepare("SELECT * FROM issues WHERE project_id = ? AND github_issue_number = ? LIMIT 1")
          .bind(projectId, githubIssueNumber),
      ),
      (row) => (row === null ? null : issueFromRow(row)),
    );

  const linkedIssueIdsForPr = (
    projectId: string,
    projectKey: string,
    input: UpsertPullRequestInput,
  ): Effect.Effect<string[], RepoError> =>
    Effect.gen(function* () {
      const references = extractPrIssueReferences({
        text: `${input.headRef}\n${input.title}\n${input.bodyMd}`,
        projectKey,
      });

      const identifierSet = new Set(references.identifiers);
      const numberSet = new Set(references.numbers);

      const rows = yield* queryAll<IssueRow>(
        db.prepare("SELECT * FROM issues WHERE project_id = ?").bind(projectId),
      );

      const linkedIssueIds: string[] = [];

      for (const row of rows) {
        const matchesIdentifier = identifierSet.has(row.identifier.toUpperCase());
        const matchesNumber = numberSet.has(row.number);

        if (matchesIdentifier || matchesNumber) {
          linkedIssueIds.push(row.id);
        }
      }

      return linkedIssueIds;
    });

  const upsertPullRequest = (
    input: UpsertPullRequestInput,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError> =>
    Effect.gen(function* () {
      const projectRow = yield* findProjectRow(input.projectId);

      if (projectRow === null) {
        return yield* new NotFoundError({
          message: `Project "${input.projectId}" was not found`,
          resource: "project",
          id: input.projectId,
        });
      }

      const project = projectFromRow(projectRow);

      const existingRow = yield* queryFirst<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? AND github_number = ? LIMIT 1")
          .bind(project.id, input.githubNumber),
      );

      const existing = existingRow === null ? null : pullRequestFromRow(existingRow);
      const linkedIssueIds = yield* linkedIssueIdsForPr(project.id, project.key, input);
      const now = input.updatedAt ?? new Date().toISOString();

      const pr: PullRequest = {
        id: existing?.id ?? crypto.randomUUID(),
        projectId: project.id,
        githubNumber: input.githubNumber,
        title: input.title,
        bodyMd: input.bodyMd,
        state: input.state,
        draft: input.draft,
        headRef: input.headRef,
        headSha: input.headSha,
        baseRef: input.baseRef,
        author: input.author,
        ciStatus: input.ciStatus ?? existing?.ciStatus ?? "none",
        reviewState: input.reviewState ?? existing?.reviewState ?? "pending",
        linkedIssueIds,
        updatedAt: now,
      };

      const statements: D1PreparedStatement[] = [];

      if (existing === null) {
        statements.push(
          db
            .prepare(
              "INSERT INTO pull_requests (id, project_id, github_number, title, body_md, state, draft, head_ref, head_sha, base_ref, author, ci_status, review_state, linked_issue_ids, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              pr.id,
              pr.projectId,
              pr.githubNumber,
              pr.title,
              pr.bodyMd,
              pr.state,
              pr.draft ? 1 : 0,
              pr.headRef,
              pr.headSha,
              pr.baseRef,
              pr.author,
              pr.ciStatus,
              pr.reviewState,
              JSON.stringify(pr.linkedIssueIds),
              pr.updatedAt,
            ),
        );
      } else {
        statements.push(
          db
            .prepare(
              "UPDATE pull_requests SET title = ?, body_md = ?, state = ?, draft = ?, head_ref = ?, head_sha = ?, base_ref = ?, author = ?, ci_status = ?, review_state = ?, linked_issue_ids = ?, updated_at = ? WHERE id = ?",
            )
            .bind(
              pr.title,
              pr.bodyMd,
              pr.state,
              pr.draft ? 1 : 0,
              pr.headRef,
              pr.headSha,
              pr.baseRef,
              pr.author,
              pr.ciStatus,
              pr.reviewState,
              JSON.stringify(pr.linkedIssueIds),
              pr.updatedAt,
              pr.id,
            ),
        );
      }

      statements.push(...upsertSearchIndex("pr", pr.id, pr.projectId, pr.title, pr.bodyMd));

      const seq = yield* batchWithEvent(db, statements, {
        projectId: pr.projectId,
        entityType: "pull_request",
        entityId: pr.id,
        action: existing === null ? "created" : "updated",
        payloadJson: JSON.stringify(pr),
        actor,
        createdAt: now,
      });

      return { value: pr, seq, projectId: pr.projectId };
    });

  const updatePullRequestState = (
    projectId: string,
    githubNumber: number,
    state: PrState,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? AND github_number = ? LIMIT 1")
          .bind(projectId, githubNumber),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Pull request #${githubNumber} was not found`,
          resource: "pull_request",
          id: String(githubNumber),
        });
      }

      const current = pullRequestFromRow(row);
      const now = new Date().toISOString();
      const next: PullRequest = { ...current, state, updatedAt: now };

      const statement = db
        .prepare("UPDATE pull_requests SET state = ?, updated_at = ? WHERE id = ?")
        .bind(next.state, next.updatedAt, next.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: next.projectId,
        entityType: "pull_request",
        entityId: next.id,
        action: state === "merged" ? "merged" : "updated",
        payloadJson: JSON.stringify(next),
        actor,
        createdAt: now,
      });

      return { value: next, seq, projectId: next.projectId };
    });

  const updatePullRequestReviewState = (
    projectId: string,
    githubNumber: number,
    reviewState: ReviewState,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? AND github_number = ? LIMIT 1")
          .bind(projectId, githubNumber),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `Pull request #${githubNumber} was not found`,
          resource: "pull_request",
          id: String(githubNumber),
        });
      }

      const current = pullRequestFromRow(row);
      const now = new Date().toISOString();
      const next: PullRequest = { ...current, reviewState, updatedAt: now };

      const statement = db
        .prepare("UPDATE pull_requests SET review_state = ?, updated_at = ? WHERE id = ?")
        .bind(next.reviewState, next.updatedAt, next.id);

      const seq = yield* batchWithEvent(db, [statement], {
        projectId: next.projectId,
        entityType: "pull_request",
        entityId: next.id,
        action: "reviewed",
        payloadJson: JSON.stringify(next),
        actor,
        createdAt: now,
      });

      return { value: next, seq, projectId: next.projectId };
    });

  const updatePullRequestCiStatus = (
    projectId: string,
    headSha: string,
    ciStatus: CiStatus,
    actor: string,
  ): Effect.Effect<MutationResult<PullRequest[]>, RepoError> =>
    Effect.gen(function* () {
      const rows = yield* queryAll<PullRequestRow>(
        db
          .prepare("SELECT * FROM pull_requests WHERE project_id = ? AND head_sha = ?")
          .bind(projectId, headSha),
      );

      const updated: PullRequest[] = [];
      let lastSeq = 0;

      for (const row of rows) {
        const current = pullRequestFromRow(row);
        const now = new Date().toISOString();
        const next: PullRequest = { ...current, ciStatus, updatedAt: now };

        const statement = db
          .prepare("UPDATE pull_requests SET ci_status = ?, updated_at = ? WHERE id = ?")
          .bind(next.ciStatus, next.updatedAt, next.id);

        const seq = yield* batchWithEvent(db, [statement], {
          projectId: next.projectId,
          entityType: "pull_request",
          entityId: next.id,
          action: "ci_updated",
          payloadJson: JSON.stringify(next),
          actor,
          createdAt: now,
        });

        updated.push(next);

        if (seq > lastSeq) {
          lastSeq = seq;
        }
      }

      return { value: updated, seq: lastSeq, projectId };
    });

  const getSyncSince = (
    sinceSeq: number,
    projectId?: string,
  ): Effect.Effect<SyncResponse, RepoError> =>
    Effect.gen(function* () {
      const seq = yield* latestSeq();
      const projectFilter = yield* resolveProjectId(projectId);
      let projectRows: ProjectRow[] = [];

      if (projectFilter === undefined) {
        projectRows = yield* queryAll<ProjectRow>(
          db.prepare("SELECT * FROM projects ORDER BY name COLLATE NOCASE ASC"),
        );
      } else {
        projectRows = yield* queryAll<ProjectRow>(
          db.prepare("SELECT * FROM projects WHERE id = ?").bind(projectFilter),
        );
      }

      const projects: Project[] = [];

      for (const row of projectRows) {
        projects.push(projectFromRow(row));
      }

      let issueRows: IssueRow[] = [];

      if (projectFilter === undefined) {
        issueRows = yield* queryAll<IssueRow>(
          db.prepare("SELECT * FROM issues ORDER BY updated_at DESC, number DESC"),
        );
      } else {
        issueRows = yield* queryAll<IssueRow>(
          db
            .prepare("SELECT * FROM issues WHERE project_id = ? ORDER BY updated_at DESC")
            .bind(projectFilter),
        );
      }

      const issues: Issue[] = [];

      for (const row of issueRows) {
        issues.push(issueFromRow(row));
      }

      let documentRows: DocumentRow[] = [];

      if (projectFilter === undefined) {
        documentRows = yield* queryAll<DocumentRow>(
          db.prepare("SELECT * FROM documents ORDER BY updated_at DESC"),
        );
      } else {
        documentRows = yield* queryAll<DocumentRow>(
          db
            .prepare("SELECT * FROM documents WHERE project_id = ? ORDER BY updated_at DESC")
            .bind(projectFilter),
        );
      }

      const documents: Document[] = [];

      for (const row of documentRows) {
        documents.push(documentFromRow(row));
      }

      let linkRows: DocumentLinkRow[] = [];

      if (projectFilter === undefined) {
        linkRows = yield* queryAll<DocumentLinkRow>(db.prepare("SELECT * FROM document_links"));
      } else {
        linkRows = yield* queryAll<DocumentLinkRow>(
          db
            .prepare(
              "SELECT dl.document_id, dl.issue_id FROM document_links dl INNER JOIN documents d ON d.id = dl.document_id WHERE d.project_id = ?",
            )
            .bind(projectFilter),
        );
      }

      const documentLinks: DocumentLink[] = [];

      for (const row of linkRows) {
        documentLinks.push({ documentId: row.document_id, issueId: row.issue_id });
      }

      let prRows: PullRequestRow[] = [];

      if (projectFilter === undefined) {
        prRows = yield* queryAll<PullRequestRow>(
          db.prepare("SELECT * FROM pull_requests ORDER BY updated_at DESC"),
        );
      } else {
        prRows = yield* queryAll<PullRequestRow>(
          db
            .prepare("SELECT * FROM pull_requests WHERE project_id = ? ORDER BY updated_at DESC")
            .bind(projectFilter),
        );
      }

      const pullRequests: PullRequest[] = [];

      for (const row of prRows) {
        pullRequests.push(pullRequestFromRow(row));
      }

      let eventRows: EventRow[] = [];

      if (projectFilter === undefined) {
        eventRows = yield* queryAll<EventRow>(
          db.prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq ASC").bind(sinceSeq),
        );
      } else {
        eventRows = yield* queryAll<EventRow>(
          db
            .prepare("SELECT * FROM events WHERE seq > ? AND project_id = ? ORDER BY seq ASC")
            .bind(sinceSeq, projectFilter),
        );
      }

      const events: TriEvent[] = [];

      for (const row of eventRows) {
        events.push(eventFromRow(row));
      }

      let cycleRows: CycleRow[] = [];

      if (projectFilter === undefined) {
        cycleRows = yield* queryAll<CycleRow>(
          db.prepare("SELECT * FROM cycles ORDER BY number DESC"),
        );
      } else {
        cycleRows = yield* queryAll<CycleRow>(
          db
            .prepare("SELECT * FROM cycles WHERE project_id = ? ORDER BY number DESC")
            .bind(projectFilter),
        );
      }

      const cycles: Cycle[] = [];

      for (const row of cycleRows) {
        cycles.push(cycleFromRow(row));
      }

      let relationRows: IssueRelationRow[] = [];

      if (projectFilter === undefined) {
        relationRows = yield* queryAll<IssueRelationRow>(
          db.prepare("SELECT * FROM issue_relations ORDER BY created_at ASC"),
        );
      } else {
        relationRows = yield* queryAll<IssueRelationRow>(
          db
            .prepare(
              "SELECT ir.* FROM issue_relations ir INNER JOIN issues i ON i.id = ir.source_issue_id WHERE i.project_id = ? ORDER BY ir.created_at ASC",
            )
            .bind(projectFilter),
        );
      }

      const relations: IssueRelation[] = [];

      for (const row of relationRows) {
        relations.push(relationFromRow(row));
      }

      let inboxRows: InboxItemRow[] = [];

      if (projectFilter === undefined) {
        inboxRows = yield* queryAll<InboxItemRow>(
          db.prepare("SELECT * FROM inbox_items ORDER BY created_at DESC"),
        );
      } else {
        inboxRows = yield* queryAll<InboxItemRow>(
          db
            .prepare(
              "SELECT * FROM inbox_items WHERE project_id = ? OR project_id IS NULL ORDER BY created_at DESC",
            )
            .bind(projectFilter),
        );
      }

      const inbox: InboxItem[] = [];

      for (const row of inboxRows) {
        inbox.push(inboxItemFromRow(row));
      }

      return {
        seq,
        projects,
        issues,
        documents,
        documentLinks,
        pullRequests,
        events,
        cycles,
        relations,
        inbox,
      };
    });

  const applyTriPush = (
    request: TriPushRequest,
    actor: string,
    force: boolean,
  ): Effect.Effect<TriPushResponse, RepoError> =>
    Effect.gen(function* () {
      const projectRow = yield* findProjectRow(request.projectId);

      if (projectRow === null) {
        return yield* new NotFoundError({
          message: `Project "${request.projectId}" was not found`,
          resource: "project",
          id: request.projectId,
        });
      }

      const project = projectFromRow(projectRow);
      const resultIssues: Issue[] = [];
      const resultDocuments: Document[] = [];
      const conflicts: TriPushConflict[] = [];
      let lastSeq = 0;

      for (const item of request.issues) {
        const existingRow = yield* queryFirst<IssueRow>(
          db
            .prepare(
              "SELECT * FROM issues WHERE project_id = ? AND (identifier = ? OR id = ?) LIMIT 1",
            )
            .bind(project.id, item.identifier, item.id ?? ""),
        );

        if (existingRow !== null) {
          const remote = issueFromRow(existingRow);

          if (!force && item.revision !== remote.revision) {
            conflicts.push({
              entityType: "issue",
              entityId: remote.id,
              identifier: remote.identifier,
              localRevision: item.revision,
              remoteRevision: remote.revision,
              message: `Issue ${remote.identifier} was updated remotely`,
            });
            resultIssues.push(remote);

            continue;
          }

          const now = new Date().toISOString();

          const next: Issue = {
            ...remote,
            title: item.title,
            bodyMd: item.bodyMd,
            status: item.status,
            priority: item.priority,
            labels: item.labels,
            githubIssueNumber:
              item.githubIssueNumber === undefined
                ? remote.githubIssueNumber
                : item.githubIssueNumber,
            githubSyncEnabled:
              item.githubSyncEnabled === undefined
                ? remote.githubSyncEnabled
                : item.githubSyncEnabled,
            revision: remote.revision + 1,
            updatedAt: now,
          };

          const statement = db
            .prepare(
              "UPDATE issues SET title = ?, body_md = ?, status = ?, priority = ?, labels = ?, github_issue_number = ?, github_sync_enabled = ?, revision = ?, updated_at = ? WHERE id = ?",
            )
            .bind(
              next.title,
              next.bodyMd,
              next.status,
              next.priority,
              JSON.stringify(next.labels),
              next.githubIssueNumber,
              next.githubSyncEnabled ? 1 : 0,
              next.revision,
              next.updatedAt,
              next.id,
            );

          const seq = yield* batchWithEvent(
            db,
            [
              statement,
              ...upsertSearchIndex(
                "issue",
                next.id,
                next.projectId,
                next.title,
                `${next.identifier}\n${next.bodyMd}`,
              ),
            ],
            {
              projectId: next.projectId,
              entityType: "issue",
              entityId: next.id,
              action: "updated",
              payloadJson: JSON.stringify(next),
              actor,
              createdAt: now,
            },
          );

          resultIssues.push(next);

          if (seq > lastSeq) {
            lastSeq = seq;
          }

          continue;
        }

        let number = numberFromIdentifier(item.identifier, project.key);
        let identifier = item.identifier.trim();

        if (number !== null) {
          const taken = yield* queryFirst<{ readonly id: string }>(
            db
              .prepare("SELECT id FROM issues WHERE project_id = ? AND number = ? LIMIT 1")
              .bind(project.id, number),
          );

          if (taken !== null) {
            number = null;
          }
        }

        if (number === null) {
          const numberRow = yield* queryFirst<{ readonly next: number }>(
            db
              .prepare(
                "SELECT COALESCE(MAX(number), 0) + 1 AS next FROM issues WHERE project_id = ?",
              )
              .bind(project.id),
          );

          number = numberRow?.next ?? 1;
        }

        if (identifier.length === 0) {
          identifier = `${project.key}-${number}`;
        }

        const now = new Date().toISOString();

        const created: Issue = {
          id: item.id ?? crypto.randomUUID(),
          projectId: project.id,
          parentId: null,
          cycleId: null,
          number,
          identifier,
          title: item.title,
          bodyMd: item.bodyMd,
          status: item.status,
          priority: item.priority,
          labels: item.labels,
          githubIssueNumber: item.githubIssueNumber ?? null,
          githubSyncEnabled: item.githubSyncEnabled ?? false,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        };

        const statement = db
          .prepare(
            "INSERT INTO issues (id, project_id, number, identifier, title, body_md, status, priority, labels, github_issue_number, github_sync_enabled, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(
            created.id,
            created.projectId,
            created.number,
            created.identifier,
            created.title,
            created.bodyMd,
            created.status,
            created.priority,
            JSON.stringify(created.labels),
            created.githubIssueNumber,
            created.githubSyncEnabled ? 1 : 0,
            created.revision,
            created.createdAt,
            created.updatedAt,
          );

        const seq = yield* batchWithEvent(
          db,
          [
            statement,
            ...upsertSearchIndex(
              "issue",
              created.id,
              created.projectId,
              created.title,
              `${created.identifier}\n${created.bodyMd}`,
            ),
          ],
          {
            projectId: created.projectId,
            entityType: "issue",
            entityId: created.id,
            action: "created",
            payloadJson: JSON.stringify(created),
            actor,
            createdAt: now,
          },
        );

        resultIssues.push(created);

        if (seq > lastSeq) {
          lastSeq = seq;
        }
      }

      for (const item of request.documents) {
        const existingRow = yield* queryFirst<DocumentRow>(
          db
            .prepare(
              "SELECT * FROM documents WHERE project_id = ? AND (slug = ? OR id = ?) LIMIT 1",
            )
            .bind(project.id, item.slug, item.id ?? ""),
        );

        if (existingRow !== null) {
          const remote = documentFromRow(existingRow);

          if (!force && item.revision !== remote.revision) {
            conflicts.push({
              entityType: "document",
              entityId: remote.id,
              localRevision: item.revision,
              remoteRevision: remote.revision,
              message: `Document ${remote.slug} was updated remotely`,
            });
            resultDocuments.push(remote);

            continue;
          }

          const now = new Date().toISOString();

          const next: Document = {
            ...remote,
            parentId: item.parentId === undefined ? remote.parentId : item.parentId,
            slug: item.slug,
            title: item.title,
            bodyMd: item.bodyMd,
            revision: remote.revision + 1,
            updatedAt: now,
          };

          const statement = db
            .prepare(
              "UPDATE documents SET parent_id = ?, slug = ?, title = ?, body_md = ?, revision = ?, updated_at = ? WHERE id = ?",
            )
            .bind(
              next.parentId,
              next.slug,
              next.title,
              next.bodyMd,
              next.revision,
              next.updatedAt,
              next.id,
            );

          const seq = yield* batchWithEvent(
            db,
            [
              statement,
              ...upsertSearchIndex("document", next.id, next.projectId, next.title, next.bodyMd),
            ],
            {
              projectId: next.projectId,
              entityType: "document",
              entityId: next.id,
              action: "updated",
              payloadJson: JSON.stringify(next),
              actor,
              createdAt: now,
            },
          );

          resultDocuments.push(next);

          if (seq > lastSeq) {
            lastSeq = seq;
          }

          continue;
        }

        const now = new Date().toISOString();

        const created: Document = {
          id: item.id ?? crypto.randomUUID(),
          projectId: project.id,
          parentId: item.parentId ?? null,
          slug: item.slug,
          title: item.title,
          bodyMd: item.bodyMd,
          format: "markdown",
          blobKey: null,
          contentType: null,
          byteSize: null,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        };

        const statement = db
          .prepare(
            "INSERT INTO documents (id, project_id, parent_id, slug, title, body_md, format, blob_key, content_type, byte_size, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(
            created.id,
            created.projectId,
            created.parentId,
            created.slug,
            created.title,
            created.bodyMd,
            created.format,
            created.blobKey,
            created.contentType,
            created.byteSize,
            created.revision,
            created.createdAt,
            created.updatedAt,
          );

        const seq = yield* batchWithEvent(
          db,
          [
            statement,
            ...upsertSearchIndex(
              "document",
              created.id,
              created.projectId,
              created.title,
              created.bodyMd,
            ),
          ],
          {
            projectId: created.projectId,
            entityType: "document",
            entityId: created.id,
            action: "created",
            payloadJson: JSON.stringify(created),
            actor,
            createdAt: now,
          },
        );

        resultDocuments.push(created);

        if (seq > lastSeq) {
          lastSeq = seq;
        }
      }

      const latest = yield* latestSeq();
      const seq = lastSeq > 0 ? Math.max(lastSeq, latest) : latest;

      return {
        seq,
        issues: resultIssues,
        documents: resultDocuments,
        conflicts,
      };
    });

  const listTokens = (): Effect.Effect<ApiTokenInfo[], RepoError> =>
    Effect.map(
      queryAll<ApiTokenRow>(
        db.prepare("SELECT * FROM api_tokens WHERE revoked_at IS NULL ORDER BY created_at DESC"),
      ),
      (rows) => {
        const tokens: ApiTokenInfo[] = [];

        for (const row of rows) {
          tokens.push(tokenInfoFromRow(row));
        }

        return tokens;
      },
    );

  const createToken = (name: string): Effect.Effect<CreateTokenResponse, RepoError> =>
    Effect.gen(function* () {
      const trimmedName = name.trim();

      if (trimmedName.length === 0) {
        return yield* new ValidationError({ message: "Token name is required", field: "name" });
      }

      const token = yield* Effect.promise(() => generateRawToken());
      const tokenHash = yield* Effect.promise(() => hashToken(token));
      const now = new Date().toISOString();

      const info: ApiTokenInfo = {
        id: crypto.randomUUID(),
        name: trimmedName,
        lastUsedAt: null,
        createdAt: now,
      };

      const statement = db
        .prepare(
          "INSERT INTO api_tokens (id, name, token_hash, last_used_at, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(info.id, info.name, tokenHash, null, info.createdAt, null);

      yield* executeStatement(statement);

      return { token, info };
    });

  const revokeToken = (id: string): Effect.Effect<MutationResult<ApiTokenInfo>, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<ApiTokenRow>(
        db.prepare("SELECT * FROM api_tokens WHERE id = ? AND revoked_at IS NULL LIMIT 1").bind(id),
      );

      if (row === null) {
        return yield* new NotFoundError({
          message: `API token "${id}" was not found`,
          resource: "api_token",
          id,
        });
      }

      const now = new Date().toISOString();

      yield* executeStatement(
        db.prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ?").bind(now, id),
      );

      return { value: tokenInfoFromRow(row), seq: 0, projectId: null };
    });

  const verifyHash = (tokenHash: string): Effect.Effect<ApiTokenInfo | null, RepoError> =>
    Effect.gen(function* () {
      const row = yield* queryFirst<ApiTokenRow>(
        db
          .prepare("SELECT * FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1")
          .bind(tokenHash),
      );

      if (row === null) {
        return null;
      }

      const now = new Date().toISOString();

      yield* executeStatement(
        db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").bind(now, row.id),
      );

      return {
        id: row.id,
        name: row.name,
        lastUsedAt: now,
        createdAt: row.created_at,
      };
    });

  return {
    listProjects,
    getProject,
    createProject,
    updateProject,
    deleteProject,
    listIssues,
    getIssue,
    getIssueEntity,
    createIssue,
    updateIssue,
    deleteIssue,
    addComment,
    listCycles,
    getCycle,
    createCycle,
    updateCycle,
    deleteCycle,
    rolloverCycle,
    listRelations,
    createRelation,
    deleteRelation,
    listInbox,
    createInboxItem,
    markInboxRead,
    markAllInboxRead,
    deleteInboxItem,
    searchWorkspace,
    listDocuments,
    listProjectDocumentBlobKeys,
    getDocument,
    createDocument,
    updateDocument,
    deleteDocument,
    linkDocumentIssue,
    unlinkDocumentIssue,
    listPullRequests,
    getPullRequest,
    findPullRequestByGithubNumber,
    findProjectByGithubRepo,
    findIssueByGithubNumber,
    upsertPullRequest,
    updatePullRequestState,
    updatePullRequestReviewState,
    updatePullRequestCiStatus,
    getSyncSince,
    applyTriPush,
    listTokens,
    createToken,
    revokeToken,
    verifyHash,
  };
};
