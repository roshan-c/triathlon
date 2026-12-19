import { Schema } from "effect";

import {
  ApiTokenInfo,
  Cycle,
  CycleStatus,
  Document,
  DocumentFormat,
  DocumentLink,
  EntityType,
  InboxItem,
  Issue,
  IssueComment,
  IssuePriority,
  IssueRelation,
  IssueRelationKind,
  IssueStatus,
  PrCheckRun,
  PrDiffFile,
  PrReviewComment,
  Project,
  PullRequest,
  TriEvent,
} from "./entities.ts";

export const CreateProjectInput = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  githubRepo: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubInstallationId: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

export type CreateProjectInput = Schema.Schema.Type<typeof CreateProjectInput>;

export const UpdateProjectInput = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  githubRepo: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubInstallationId: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

export type UpdateProjectInput = Schema.Schema.Type<typeof UpdateProjectInput>;

export const CreateIssueInput = Schema.Struct({
  projectId: Schema.String,
  title: Schema.String,
  bodyMd: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(IssueStatus),
  priority: Schema.optionalKey(IssuePriority),
  labels: Schema.optionalKey(Schema.Array(Schema.String)),
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  cycleId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubIssueNumber: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  githubSyncEnabled: Schema.optionalKey(Schema.Boolean),
});

export type CreateIssueInput = Schema.Schema.Type<typeof CreateIssueInput>;

export const UpdateIssueInput = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  bodyMd: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(IssueStatus),
  priority: Schema.optionalKey(IssuePriority),
  labels: Schema.optionalKey(Schema.Array(Schema.String)),
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  cycleId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubIssueNumber: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  githubSyncEnabled: Schema.optionalKey(Schema.Boolean),
  revision: Schema.optionalKey(Schema.Number),
});

export type UpdateIssueInput = Schema.Schema.Type<typeof UpdateIssueInput>;

export const CreateCycleInput = Schema.Struct({
  projectId: Schema.String,
  name: Schema.String,
  startsAt: Schema.String,
  endsAt: Schema.String,
  status: Schema.optionalKey(CycleStatus),
});

export type CreateCycleInput = Schema.Schema.Type<typeof CreateCycleInput>;

export const UpdateCycleInput = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  startsAt: Schema.optionalKey(Schema.String),
  endsAt: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(CycleStatus),
});

export type UpdateCycleInput = Schema.Schema.Type<typeof UpdateCycleInput>;

export const RolloverCycleInput = Schema.Struct({
  nextCycleId: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

export type RolloverCycleInput = Schema.Schema.Type<typeof RolloverCycleInput>;

export const CreateIssueRelationInput = Schema.Struct({
  sourceIssueId: Schema.optionalKey(Schema.String),
  targetIssueId: Schema.String,
  kind: Schema.optionalKey(IssueRelationKind),
});

export type CreateIssueRelationInput = Schema.Schema.Type<typeof CreateIssueRelationInput>;

export const CreateCommentInput = Schema.Struct({
  issueId: Schema.String,
  author: Schema.optionalKey(Schema.String),
  bodyMd: Schema.String,
});

export type CreateCommentInput = Schema.Schema.Type<typeof CreateCommentInput>;

export const IssueDetailResponse = Schema.Struct({
  issue: Issue,
  comments: Schema.Array(IssueComment),
  linkedDocuments: Schema.Array(Document),
  linkedPullRequests: Schema.Array(PullRequest),
});

export type IssueDetailResponse = Schema.Schema.Type<typeof IssueDetailResponse>;

export const CreateDocumentInput = Schema.Struct({
  projectId: Schema.String,
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  slug: Schema.optionalKey(Schema.String),
  title: Schema.String,
  bodyMd: Schema.optionalKey(Schema.String),
  format: Schema.optionalKey(DocumentFormat),
  blobKey: Schema.optionalKey(Schema.NullOr(Schema.String)),
  contentType: Schema.optionalKey(Schema.NullOr(Schema.String)),
  byteSize: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

export type CreateDocumentInput = Schema.Schema.Type<typeof CreateDocumentInput>;

export const UpdateDocumentInput = Schema.Struct({
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  slug: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  bodyMd: Schema.optionalKey(Schema.String),
  format: Schema.optionalKey(DocumentFormat),
  blobKey: Schema.optionalKey(Schema.NullOr(Schema.String)),
  contentType: Schema.optionalKey(Schema.NullOr(Schema.String)),
  byteSize: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  revision: Schema.optionalKey(Schema.Number),
});

export type UpdateDocumentInput = Schema.Schema.Type<typeof UpdateDocumentInput>;

export const LinkDocumentIssueInput = Schema.Struct({
  documentId: Schema.String,
  issueId: Schema.String,
});

export type LinkDocumentIssueInput = Schema.Schema.Type<typeof LinkDocumentIssueInput>;

export const PrDetailResponse = Schema.Struct({
  pr: PullRequest,
  files: Schema.Array(PrDiffFile),
  comments: Schema.Array(PrReviewComment),
  checks: Schema.Array(PrCheckRun),
  diffText: Schema.String,
});

export type PrDetailResponse = Schema.Schema.Type<typeof PrDetailResponse>;

export const SubmitPrReviewInput = Schema.Struct({
  event: Schema.Literals(["APPROVE", "REQUEST_CHANGES", "COMMENT"]),
  body: Schema.String,
  comments: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        path: Schema.String,
        line: Schema.Number,
        side: Schema.Literals(["LEFT", "RIGHT"]),
        body: Schema.String,
      }),
    ),
  ),
});

export type SubmitPrReviewInput = Schema.Schema.Type<typeof SubmitPrReviewInput>;

export const MergePrInput = Schema.Struct({
  method: Schema.Literals(["squash", "merge", "rebase"]),
});

export type MergePrInput = Schema.Schema.Type<typeof MergePrInput>;

export const SyncResponse = Schema.Struct({
  seq: Schema.Number,
  projects: Schema.Array(Project),
  issues: Schema.Array(Issue),
  documents: Schema.Array(Document),
  documentLinks: Schema.Array(DocumentLink),
  pullRequests: Schema.Array(PullRequest),
  events: Schema.Array(TriEvent),
  cycles: Schema.Array(Cycle),
  relations: Schema.Array(IssueRelation),
  inbox: Schema.Array(InboxItem),
});

export type SyncResponse = Schema.Schema.Type<typeof SyncResponse>;

export const WsDeltaMessage = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("delta"),
    seq: Schema.Number,
    projectId: Schema.NullOr(Schema.String),
    entityType: EntityType,
    entityId: Schema.String,
    action: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("ping"),
  }),
  Schema.Struct({
    type: Schema.Literal("pong"),
  }),
]);

export type WsDeltaMessage = Schema.Schema.Type<typeof WsDeltaMessage>;

export const PushIssueItem = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  identifier: Schema.String,
  title: Schema.String,
  bodyMd: Schema.String,
  status: IssueStatus,
  priority: IssuePriority,
  labels: Schema.Array(Schema.String),
  githubIssueNumber: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  githubSyncEnabled: Schema.optionalKey(Schema.Boolean),
  revision: Schema.Number,
});

export type PushIssueItem = Schema.Schema.Type<typeof PushIssueItem>;

export const PushDocumentItem = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  slug: Schema.String,
  title: Schema.String,
  bodyMd: Schema.String,
  revision: Schema.Number,
});

export type PushDocumentItem = Schema.Schema.Type<typeof PushDocumentItem>;

export const TriPushRequest = Schema.Struct({
  projectId: Schema.String,
  issues: Schema.Array(PushIssueItem),
  documents: Schema.Array(PushDocumentItem),
});

export type TriPushRequest = Schema.Schema.Type<typeof TriPushRequest>;

export const TriPushConflict = Schema.Struct({
  entityType: Schema.Literals(["issue", "document"]),
  entityId: Schema.String,
  identifier: Schema.optionalKey(Schema.String),
  localRevision: Schema.Number,
  remoteRevision: Schema.Number,
  message: Schema.optionalKey(Schema.String),
});

export type TriPushConflict = Schema.Schema.Type<typeof TriPushConflict>;

export const TriPushResponse = Schema.Struct({
  seq: Schema.Number,
  issues: Schema.Array(Issue),
  documents: Schema.Array(Document),
  conflicts: Schema.Array(TriPushConflict),
});

export type TriPushResponse = Schema.Schema.Type<typeof TriPushResponse>;

export const CreateTokenInput = Schema.Struct({
  name: Schema.String,
});

export type CreateTokenInput = Schema.Schema.Type<typeof CreateTokenInput>;

export const CreateTokenResponse = Schema.Struct({
  token: Schema.String,
  info: ApiTokenInfo,
});

export type CreateTokenResponse = Schema.Schema.Type<typeof CreateTokenResponse>;

export const AuthMeResponse = Schema.Struct({
  authenticated: Schema.Boolean,
  login: Schema.NullOr(Schema.String),
});

export type AuthMeResponse = Schema.Schema.Type<typeof AuthMeResponse>;

export const GitHubInstalledRepo = Schema.Struct({
  fullName: Schema.String,
  installationId: Schema.Number,
  isPrivate: Schema.Boolean,
});

export type GitHubInstalledRepo = Schema.Schema.Type<typeof GitHubInstalledRepo>;

export const GitHubAppInfoResponse = Schema.Struct({
  configured: Schema.Boolean,
  slug: Schema.NullOr(Schema.String),
  installUrl: Schema.NullOr(Schema.String),
  repos: Schema.Array(GitHubInstalledRepo),
});

export type GitHubAppInfoResponse = Schema.Schema.Type<typeof GitHubAppInfoResponse>;

export const GitHubSyncBackfillResponse = Schema.Struct({
  syncedPrs: Schema.Number,
  syncedIssues: Schema.Number,
});

export type GitHubSyncBackfillResponse = Schema.Schema.Type<typeof GitHubSyncBackfillResponse>;

export const Attachment = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  filename: Schema.String,
  contentType: Schema.String,
  byteSize: Schema.Number,
});

export type Attachment = Schema.Schema.Type<typeof Attachment>;

export const AttachmentUploadResponse = Attachment;

export type AttachmentUploadResponse = Schema.Schema.Type<typeof AttachmentUploadResponse>;

export const PushConfigResponse = Schema.Struct({
  enabled: Schema.Boolean,
  publicKey: Schema.NullOr(Schema.String),
});

export type PushConfigResponse = Schema.Schema.Type<typeof PushConfigResponse>;

export const PushSubscriptionKeys = Schema.Struct({
  p256dh: Schema.String,
  auth: Schema.String,
});

export type PushSubscriptionKeys = Schema.Schema.Type<typeof PushSubscriptionKeys>;

export const PushSubscribeInput = Schema.Struct({
  endpoint: Schema.String,
  keys: PushSubscriptionKeys,
});

export type PushSubscribeInput = Schema.Schema.Type<typeof PushSubscribeInput>;

export const PushSubscriptionInput = PushSubscribeInput;

export type PushSubscriptionInput = Schema.Schema.Type<typeof PushSubscriptionInput>;

export const PushUnsubscribeInput = Schema.Struct({
  endpoint: Schema.String,
});

export type PushUnsubscribeInput = Schema.Schema.Type<typeof PushUnsubscribeInput>;

export const PushSubscribeResponse = Schema.Struct({
  ok: Schema.Boolean,
});

export type PushSubscribeResponse = Schema.Schema.Type<typeof PushSubscribeResponse>;

export const PushTestResponse = Schema.Struct({
  ok: Schema.Boolean,
  sent: Schema.Number,
  failed: Schema.Number,
  removed: Schema.Number,
});

export type PushTestResponse = Schema.Schema.Type<typeof PushTestResponse>;
