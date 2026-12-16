import { Schema } from "effect";

export const IssueStatus = Schema.Literals([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "canceled",
]);

export type IssueStatus = Schema.Schema.Type<typeof IssueStatus>;

export const IssuePriority = Schema.Literals(["urgent", "high", "medium", "low", "none"]);

export type IssuePriority = Schema.Schema.Type<typeof IssuePriority>;

export const PrState = Schema.Literals(["open", "closed", "merged"]);

export type PrState = Schema.Schema.Type<typeof PrState>;

export const CiStatus = Schema.Literals(["pending", "success", "failure", "neutral", "none"]);

export type CiStatus = Schema.Schema.Type<typeof CiStatus>;

export const ReviewState = Schema.Literals([
  "pending",
  "approved",
  "changes_requested",
  "commented",
]);

export type ReviewState = Schema.Schema.Type<typeof ReviewState>;

export const Project = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  name: Schema.String,
  githubRepo: Schema.NullOr(Schema.String),
  githubInstallationId: Schema.NullOr(Schema.Number),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export type Project = Schema.Schema.Type<typeof Project>;

export const Issue = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  number: Schema.Number,
  identifier: Schema.String,
  title: Schema.String,
  bodyMd: Schema.String,
  status: IssueStatus,
  priority: IssuePriority,
  labels: Schema.Array(Schema.String),
  githubIssueNumber: Schema.NullOr(Schema.Number),
  githubSyncEnabled: Schema.Boolean,
  revision: Schema.Number,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export type Issue = Schema.Schema.Type<typeof Issue>;

export const IssueComment = Schema.Struct({
  id: Schema.String,
  issueId: Schema.String,
  author: Schema.String,
  bodyMd: Schema.String,
  githubCommentId: Schema.NullOr(Schema.Number),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export type IssueComment = Schema.Schema.Type<typeof IssueComment>;

export const DocumentFormat = Schema.Literals(["markdown", "html", "mhtml"]);

export type DocumentFormat = Schema.Schema.Type<typeof DocumentFormat>;

export const Document = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  slug: Schema.String,
  title: Schema.String,
  bodyMd: Schema.String,
  format: DocumentFormat,
  blobKey: Schema.NullOr(Schema.String),
  contentType: Schema.NullOr(Schema.String),
  byteSize: Schema.NullOr(Schema.Number),
  revision: Schema.Number,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

export type Document = Schema.Schema.Type<typeof Document>;

export const DocumentLink = Schema.Struct({
  documentId: Schema.String,
  issueId: Schema.String,
});

export type DocumentLink = Schema.Schema.Type<typeof DocumentLink>;

export const PullRequest = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  githubNumber: Schema.Number,
  title: Schema.String,
  bodyMd: Schema.String,
  state: PrState,
  draft: Schema.Boolean,
  headRef: Schema.String,
  headSha: Schema.String,
  baseRef: Schema.String,
  author: Schema.String,
  ciStatus: CiStatus,
  reviewState: ReviewState,
  linkedIssueIds: Schema.Array(Schema.String),
  updatedAt: Schema.String,
});

export type PullRequest = Schema.Schema.Type<typeof PullRequest>;

export const PrDiffFile = Schema.Struct({
  filename: Schema.String,
  status: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
  patch: Schema.NullOr(Schema.String),
  previousFilename: Schema.NullOr(Schema.String),
});

export type PrDiffFile = Schema.Schema.Type<typeof PrDiffFile>;

export const PrReviewComment = Schema.Struct({
  id: Schema.Number,
  path: Schema.String,
  line: Schema.NullOr(Schema.Number),
  side: Schema.Literals(["LEFT", "RIGHT"]),
  body: Schema.String,
  author: Schema.String,
  createdAt: Schema.String,
  inReplyToId: Schema.NullOr(Schema.Number),
});

export type PrReviewComment = Schema.Schema.Type<typeof PrReviewComment>;

export const PrCheckRun = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  htmlUrl: Schema.NullOr(Schema.String),
});

export type PrCheckRun = Schema.Schema.Type<typeof PrCheckRun>;

export const EntityType = Schema.Literals([
  "project",
  "issue",
  "comment",
  "document",
  "pull_request",
]);

export type EntityType = Schema.Schema.Type<typeof EntityType>;

export const TriEvent = Schema.Struct({
  seq: Schema.Number,
  projectId: Schema.NullOr(Schema.String),
  entityType: EntityType,
  entityId: Schema.String,
  action: Schema.String,
  payloadJson: Schema.String,
  actor: Schema.String,
  createdAt: Schema.String,
});

export type TriEvent = Schema.Schema.Type<typeof TriEvent>;

export const ApiTokenInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});

export type ApiTokenInfo = Schema.Schema.Type<typeof ApiTokenInfo>;
