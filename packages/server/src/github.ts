import { Context, Effect, Schema } from "effect";

import { GitHubApiError, ValidationError } from "@triathlon/protocol";

import type {
  CiStatus,
  GitHubAppInfoResponse,
  GitHubInstalledRepo,
  GitHubSyncBackfillResponse,
  InboxItem,
  Issue,
  IssueStatus,
  MergePrInput,
  PrCheckRun,
  PrDetailResponse,
  PrDiffFile,
  PrReviewComment,
  PrState,
  Project,
  PullRequest,
  ReviewState,
  SubmitPrReviewInput,
  UpdateIssueInput,
} from "@triathlon/protocol";
import type { Env } from "./env.ts";
import type { RepoError, TriRepoService, UpsertPullRequestInput } from "./repo.ts";

import { toBase64Url, toHex } from "./auth.ts";

const encoder = new TextEncoder();

export interface PrReferenceInput {
  readonly text: string;
  readonly projectKey?: string;
}

export interface PrIssueReferences {
  readonly identifiers: string[];
  readonly numbers: number[];
}

export interface WebhookResult {
  readonly handled: boolean;
  readonly event: string;
}

export const extractPrIssueReferences = (input: PrReferenceInput): PrIssueReferences => {
  const identifierPattern = /\b([A-Za-z][A-Za-z0-9_]*)-(\d+)\b/g;
  const numberPattern = /(?:^|[^\w&])#(\d+)\b/g;
  const identifiers: string[] = [];
  const identifierSet = new Set<string>();
  const numbers: number[] = [];
  const numberSet = new Set<number>();
  const projectKey = input.projectKey?.toUpperCase();
  let identifierMatch = identifierPattern.exec(input.text);

  while (identifierMatch !== null) {
    const rawKey = identifierMatch[1];
    const rawDigits = identifierMatch[2];

    if (rawKey !== undefined && rawDigits !== undefined) {
      const key = rawKey.toUpperCase();

      if (projectKey === undefined || key === projectKey) {
        const identifier = `${key}-${rawDigits}`;

        if (!identifierSet.has(identifier)) {
          identifierSet.add(identifier);
          identifiers.push(identifier);
        }
      }
    }

    identifierMatch = identifierPattern.exec(input.text);
  }

  let numberMatch = numberPattern.exec(input.text);

  while (numberMatch !== null) {
    const rawNumber = numberMatch[1];

    if (rawNumber !== undefined) {
      const value = Number(rawNumber);

      if (Number.isFinite(value) && !numberSet.has(value)) {
        numberSet.add(value);
        numbers.push(value);
      }
    }

    numberMatch = numberPattern.exec(input.text);
  }

  return { identifiers, numbers };
};

const hmacKeyFor = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export const signWebhookPayload = async (payload: string, secret: string): Promise<string> => {
  const key = await hmacKeyFor(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));

  return `sha256=${toHex(new Uint8Array(signature))}`;
};

export const verifyWebhookSignature = async (
  payload: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> => {
  if (signatureHeader === null || secret.length === 0) {
    return false;
  }

  const prefix = "sha256=";

  if (!signatureHeader.startsWith(prefix)) {
    return false;
  }

  const providedHex = signatureHeader.slice(prefix.length).trim().toLowerCase();

  if (providedHex.length !== 64 || !/^[0-9a-f]+$/.test(providedHex)) {
    return false;
  }

  const expected = await signWebhookPayload(payload, secret);
  const expectedHex = expected.slice(prefix.length);
  let difference = 0;

  for (let index = 0; index < expectedHex.length; index += 1) {
    difference |= expectedHex.charCodeAt(index) ^ providedHex.charCodeAt(index);
  }

  return difference === 0;
};

const derLengthBytes = (length: number): number[] => {
  if (length < 128) {
    return [length];
  }

  const bytes: number[] = [];
  let remaining = length;

  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  }

  return [0x80 + bytes.length, ...bytes];
};

const pemToDer = (pem: string): Uint8Array => {
  const stripped = pem
    .replaceAll("-----BEGIN PRIVATE KEY-----", "")
    .replaceAll("-----END PRIVATE KEY-----", "")
    .replaceAll("-----BEGIN RSA PRIVATE KEY-----", "")
    .replaceAll("-----END RSA PRIVATE KEY-----", "")
    .replaceAll(/\s+/g, "");

  const binary = atob(stripped);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
};

const pkcs1ToPkcs8 = (pkcs1: Uint8Array): Uint8Array => {
  const version = [0x02, 0x01, 0x00];

  const algorithmIdentifier = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ];

  const octetString = [0x04, ...derLengthBytes(pkcs1.length), ...pkcs1];

  const inner = new Uint8Array(version.length + algorithmIdentifier.length + octetString.length);

  let offset = 0;

  inner.set(version, offset);
  offset += version.length;
  inner.set(algorithmIdentifier, offset);
  offset += algorithmIdentifier.length;
  inner.set(octetString, offset);

  const outer = new Uint8Array(1 + derLengthBytes(inner.length).length + inner.length);
  outer[0] = 0x30;
  outer.set(derLengthBytes(inner.length), 1);
  outer.set(inner, 1 + derLengthBytes(inner.length).length);

  return outer;
};

const privateKeyPkcs8Bytes = (pem: string): Uint8Array => {
  const der = pemToDer(pem);

  if (pem.includes("BEGIN RSA PRIVATE KEY")) {
    return pkcs1ToPkcs8(der);
  }

  return der;
};

export const createGitHubAppJwt = async (appId: string, privateKeyPem: string): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = { iat: now - 60, exp: now + 540, iss: appId };
  const encodedHeader = toBase64Url(encoder.encode(JSON.stringify(header)));
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyPkcs8Bytes(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    encoder.encode(signingInput),
  );

  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
};

const InstallationTokenSchema = Schema.Struct({
  token: Schema.String,
  expires_at: Schema.String,
});

const GitHubIssueResponseSchema = Schema.Struct({
  number: Schema.Number,
});

const GitHubCommentResponseSchema = Schema.Struct({
  id: Schema.Number,
});

const GitHubMergeResponseSchema = Schema.Struct({
  merged: Schema.Boolean,
  message: Schema.optionalKey(Schema.String),
});

const GitHubPrFileSchema = Schema.Struct({
  filename: Schema.String,
  status: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
  patch: Schema.optionalKey(Schema.NullOr(Schema.String)),
  previous_filename: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const GitHubPrFilesSchema = Schema.Array(GitHubPrFileSchema);

const GitHubPrCommentSchema = Schema.Struct({
  id: Schema.Number,
  path: Schema.String,
  line: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  side: Schema.optionalKey(Schema.String),
  body: Schema.String,
  user: Schema.Struct({ login: Schema.String }),
  created_at: Schema.String,
  in_reply_to_id: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});

const GitHubPrCommentsSchema = Schema.Array(GitHubPrCommentSchema);

const GitHubCheckRunSchema = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  status: Schema.String,
  conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
  html_url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  check_suite: Schema.optionalKey(Schema.Struct({ id: Schema.Number })),
});

const GitHubCheckRunsSchema = Schema.Struct({
  check_runs: Schema.Array(GitHubCheckRunSchema),
});

const GitHubWorkflowRunsSchema = Schema.Struct({
  workflow_runs: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

const GitHubAppMetadataSchema = Schema.Struct({
  slug: Schema.String,
});

const GitHubInstallationsListSchema = Schema.Array(
  Schema.Struct({
    id: Schema.Number,
  }),
);

const GitHubInstallationReposSchema = Schema.Struct({
  repositories: Schema.Array(
    Schema.Struct({
      full_name: Schema.String,
      private: Schema.Boolean,
    }),
  ),
});

const GitHubPullListSchema = Schema.Array(
  Schema.Struct({
    number: Schema.Number,
    title: Schema.String,
    body: Schema.optionalKey(Schema.NullOr(Schema.String)),
    state: Schema.String,
    draft: Schema.optionalKey(Schema.Boolean),
    head: Schema.Struct({
      ref: Schema.String,
      sha: Schema.String,
    }),
    base: Schema.Struct({
      ref: Schema.String,
    }),
    user: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          login: Schema.String,
        }),
      ),
    ),
  }),
);

const GitHubIssueListSchema = Schema.Array(
  Schema.Struct({
    number: Schema.Number,
    title: Schema.String,
    body: Schema.optionalKey(Schema.NullOr(Schema.String)),
    state: Schema.String,
    labels: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          name: Schema.String,
        }),
      ),
    ),
    pull_request: Schema.optionalKey(Schema.Struct({})),
  }),
);

type GitHubResponseSchema =
  | typeof InstallationTokenSchema
  | typeof GitHubIssueResponseSchema
  | typeof GitHubCommentResponseSchema
  | typeof GitHubMergeResponseSchema
  | typeof GitHubPrFilesSchema
  | typeof GitHubPrCommentsSchema
  | typeof GitHubCheckRunsSchema
  | typeof GitHubWorkflowRunsSchema
  | typeof GitHubAppMetadataSchema
  | typeof GitHubInstallationsListSchema
  | typeof GitHubInstallationReposSchema
  | typeof GitHubPullListSchema
  | typeof GitHubIssueListSchema;

export interface GitHubIssueCreateInput {
  readonly title: string;
  readonly body: string;
  readonly labels: ReadonlyArray<string>;
}

export interface GitHubRequestOptions {
  readonly method: string;
  readonly token: string;
  readonly body?: string | null;
  readonly accept?: string;
}

export interface GitHubAppService {
  createInstallationToken(installationId: number | null): Effect.Effect<string, GitHubApiError>;
  createIssue(
    project: Project,
    input: GitHubIssueCreateInput,
  ): Effect.Effect<{ readonly number: number }, GitHubApiError>;
  updateIssue(
    project: Project,
    issueNumber: number,
    issue: Issue,
  ): Effect.Effect<void, GitHubApiError>;
  createComment(
    project: Project,
    issueNumber: number,
    body: string,
  ): Effect.Effect<{ readonly id: number }, GitHubApiError>;
  getPrDetail(project: Project, pr: PullRequest): Effect.Effect<PrDetailResponse, GitHubApiError>;
  submitPrReview(
    project: Project,
    pr: PullRequest,
    input: SubmitPrReviewInput,
  ): Effect.Effect<void, GitHubApiError>;
  mergePr(
    project: Project,
    pr: PullRequest,
    method: MergePrInput["method"],
  ): Effect.Effect<void, GitHubApiError>;
  updatePrBranch(project: Project, pr: PullRequest): Effect.Effect<void, GitHubApiError>;
  rerunFailedChecks(project: Project, pr: PullRequest): Effect.Effect<number[], GitHubApiError>;
  getAppInfo(): Effect.Effect<GitHubAppInfoResponse, GitHubApiError>;
  syncProject(
    repo: TriRepoService,
    project: Project,
  ): Effect.Effect<GitHubSyncBackfillResponse, GitHubApiError | RepoError>;
}

export class GitHubApp extends Context.Service<GitHubApp, GitHubAppService>()("GitHubApp") {}

interface InstallationTokenCacheEntry {
  readonly token: string;
  readonly expiresAtMs: number;
}

interface RepoCoordinates {
  readonly owner: string;
  readonly name: string;
}

const repoCoordinates = (project: Project): RepoCoordinates | null => {
  if (project.githubRepo === null) {
    return null;
  }

  const parts = project.githubRepo.split("/");

  if (parts.length !== 2) {
    return null;
  }

  const owner = parts[0];
  const name = parts[1];

  if (owner === undefined || name === undefined || owner.length === 0 || name.length === 0) {
    return null;
  }

  return { owner, name };
};

export const gitHubAppForEnv = (env: Env): GitHubAppService => {
  const tokenCache = new Map<number, InstallationTokenCacheEntry>();

  const githubFetch = (
    path: string,
    options: GitHubRequestOptions,
  ): Effect.Effect<Response, GitHubApiError> =>
    Effect.tryPromise({
      try: async () => {
        const headers = new Headers({
          Authorization: `Bearer ${options.token}`,
          Accept: options.accept ?? "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "triathlon-server",
        });

        const requestInit: RequestInit = { method: options.method, headers };

        if (options.body !== undefined && options.body !== null) {
          headers.set("Content-Type", "application/json");
          requestInit.body = options.body;
        }

        const response = await fetch(`https://api.github.com${path}`, requestInit);

        if (!response.ok) {
          const text = await response.text();

          throw new GitHubApiError({
            message: `GitHub API ${response.status}: ${text.slice(0, 300)}`,
            status: response.status,
          });
        }

        return response;
      },
      catch: (cause) =>
        cause instanceof GitHubApiError
          ? cause
          : new GitHubApiError({
              message: cause instanceof Error ? cause.message : "GitHub request failed",
            }),
    });

  const githubJson = <S extends GitHubResponseSchema>(
    schema: S,
    path: string,
    options: GitHubRequestOptions,
  ): Effect.Effect<S["Type"], GitHubApiError> =>
    Effect.gen(function* () {
      const response = yield* githubFetch(path, options);

      return yield* Effect.tryPromise({
        try: async () => Schema.decodeUnknownSync(schema)(await response.json()),
        catch: (cause) =>
          new GitHubApiError({
            message: cause instanceof Error ? cause.message : "Invalid GitHub response",
          }),
      });
    });

  const githubText = (
    path: string,
    options: GitHubRequestOptions,
  ): Effect.Effect<string, GitHubApiError> =>
    Effect.gen(function* () {
      const response = yield* githubFetch(path, options);

      return yield* Effect.tryPromise({
        try: () => response.text(),
        catch: (cause) =>
          new GitHubApiError({
            message: cause instanceof Error ? cause.message : "Unable to read GitHub response",
          }),
      });
    });

  const githubVoid = (
    path: string,
    options: GitHubRequestOptions,
  ): Effect.Effect<void, GitHubApiError> => Effect.map(githubFetch(path, options), () => undefined);

  const requireRepo = (project: Project): Effect.Effect<RepoCoordinates, GitHubApiError> => {
    const coordinates = repoCoordinates(project);

    if (coordinates === null) {
      return Effect.fail(
        new GitHubApiError({
          message: `Project "${project.key}" has no valid githubRepo configured`,
          status: 400,
        }),
      );
    }

    return Effect.succeed(coordinates);
  };

  const createAppJwt = (): Effect.Effect<string, GitHubApiError> => {
    const appId = env.GITHUB_APP_ID;
    const privateKey = env.GITHUB_APP_PRIVATE_KEY;

    if (appId === undefined || privateKey === undefined) {
      return Effect.fail(
        new GitHubApiError({
          message: "GitHub App credentials are not configured",
          status: 500,
        }),
      );
    }

    return Effect.tryPromise({
      try: () => createGitHubAppJwt(appId, privateKey),
      catch: (cause) =>
        new GitHubApiError({
          message: cause instanceof Error ? cause.message : "Failed to sign GitHub App JWT",
        }),
    });
  };

  const createInstallationToken = (
    installationId: number | null,
  ): Effect.Effect<string, GitHubApiError> => {
    if (installationId === null) {
      return Effect.fail(
        new GitHubApiError({
          message: "Project has no GitHub installation ID",
          status: 400,
        }),
      );
    }

    const cached = tokenCache.get(installationId);

    if (cached !== undefined && cached.expiresAtMs > Date.now() + 60_000) {
      return Effect.succeed(cached.token);
    }

    return Effect.gen(function* () {
      const jwt = yield* createAppJwt();

      const response = yield* githubJson(
        InstallationTokenSchema,
        `/app/installations/${installationId}/access_tokens`,
        { method: "POST", token: jwt },
      );

      const parsedExpiry = Date.parse(response.expires_at);

      const expiresAtMs = Number.isFinite(parsedExpiry)
        ? parsedExpiry
        : Date.now() + 50 * 60 * 1000;

      tokenCache.set(installationId, { token: response.token, expiresAtMs });

      return response.token;
    });
  };

  const repoPath = (coordinates: RepoCoordinates): string =>
    `/repos/${coordinates.owner}/${coordinates.name}`;

  const createIssue = (
    project: Project,
    input: GitHubIssueCreateInput,
  ): Effect.Effect<{ readonly number: number }, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);

      const response = yield* githubJson(
        GitHubIssueResponseSchema,
        `${repoPath(coordinates)}/issues`,
        {
          method: "POST",
          token,
          body: JSON.stringify({
            title: input.title,
            body: input.body,
            labels: input.labels,
          }),
        },
      );

      return { number: response.number };
    });

  const updateIssue = (
    project: Project,
    issueNumber: number,
    issue: Issue,
  ): Effect.Effect<void, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);
      const state = issue.status === "done" || issue.status === "canceled" ? "closed" : "open";

      yield* githubVoid(`${repoPath(coordinates)}/issues/${issueNumber}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({
          title: issue.title,
          body: issue.bodyMd,
          state,
          labels: issue.labels,
        }),
      });
    });

  const createComment = (
    project: Project,
    issueNumber: number,
    body: string,
  ): Effect.Effect<{ readonly id: number }, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);

      return yield* githubJson(
        GitHubCommentResponseSchema,
        `${repoPath(coordinates)}/issues/${issueNumber}/comments`,
        { method: "POST", token, body: JSON.stringify({ body }) },
      );
    });

  const getPrDetail = (
    project: Project,
    pr: PullRequest,
  ): Effect.Effect<PrDetailResponse, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);
      const base = repoPath(coordinates);

      const filesRaw = yield* githubJson(
        GitHubPrFilesSchema,
        `${base}/pulls/${pr.githubNumber}/files?per_page=100`,
        { method: "GET", token },
      );

      const commentsRaw = yield* githubJson(
        GitHubPrCommentsSchema,
        `${base}/pulls/${pr.githubNumber}/comments?per_page=100`,
        { method: "GET", token },
      );

      const checksRaw = yield* githubJson(
        GitHubCheckRunsSchema,
        `${base}/commits/${encodeURIComponent(pr.headSha)}/check-runs?per_page=100`,
        { method: "GET", token },
      );

      const diffText = yield* githubText(`${base}/pulls/${pr.githubNumber}`, {
        method: "GET",
        token,
        accept: "application/vnd.github.v3.diff",
      });

      const files: PrDiffFile[] = [];

      for (const file of filesRaw) {
        files.push({
          filename: file.filename,
          status: file.status,
          additions: file.additions,
          deletions: file.deletions,
          patch: file.patch ?? null,
          previousFilename: file.previous_filename ?? null,
        });
      }

      const comments: PrReviewComment[] = [];

      for (const comment of commentsRaw) {
        comments.push({
          id: comment.id,
          path: comment.path,
          line: comment.line ?? null,
          side: comment.side === "LEFT" ? "LEFT" : "RIGHT",
          body: comment.body,
          author: comment.user.login,
          createdAt: comment.created_at,
          inReplyToId: comment.in_reply_to_id ?? null,
        });
      }

      const checks: PrCheckRun[] = [];

      for (const check of checksRaw.check_runs) {
        checks.push({
          id: check.id,
          name: check.name,
          status: check.status,
          conclusion: check.conclusion ?? null,
          htmlUrl: check.html_url ?? null,
        });
      }

      return { pr, files, comments, checks, diffText };
    });

  const submitPrReview = (
    project: Project,
    pr: PullRequest,
    input: SubmitPrReviewInput,
  ): Effect.Effect<void, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);

      yield* githubVoid(`${repoPath(coordinates)}/pulls/${pr.githubNumber}/reviews`, {
        method: "POST",
        token,
        body: JSON.stringify({
          event: input.event,
          body: input.body,
          comments: input.comments ?? [],
        }),
      });
    });

  const mergePr = (
    project: Project,
    pr: PullRequest,
    method: MergePrInput["method"],
  ): Effect.Effect<void, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);

      const response = yield* githubJson(
        GitHubMergeResponseSchema,
        `${repoPath(coordinates)}/pulls/${pr.githubNumber}/merge`,
        { method: "PUT", token, body: JSON.stringify({ merge_method: method }) },
      );

      if (!response.merged) {
        return yield* new GitHubApiError({
          message: response.message ?? "GitHub refused to merge the pull request",
          status: 409,
        });
      }
    });

  const updatePrBranch = (project: Project, pr: PullRequest): Effect.Effect<void, GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);

      yield* githubVoid(`${repoPath(coordinates)}/pulls/${pr.githubNumber}/update-branch`, {
        method: "PUT",
        token,
        body: JSON.stringify({ expected_head_sha: pr.headSha }),
      });
    });

  const rerunFailedChecks = (
    project: Project,
    pr: PullRequest,
  ): Effect.Effect<number[], GitHubApiError> =>
    Effect.gen(function* () {
      const coordinates = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);
      const base = repoPath(coordinates);

      const runs = yield* githubJson(
        GitHubWorkflowRunsSchema,
        `${base}/actions/runs?head_sha=${encodeURIComponent(pr.headSha)}&per_page=20`,
        { method: "GET", token },
      );

      const rerunIds: number[] = [];

      const failedConclusions = new Set([
        "failure",
        "timed_out",
        "cancelled",
        "startup_failure",
        "action_required",
      ]);

      for (const run of runs.workflow_runs) {
        if (run.conclusion !== null && run.conclusion !== undefined) {
          if (failedConclusions.has(run.conclusion.toLowerCase())) {
            yield* githubVoid(`${base}/actions/runs/${run.id}/rerun-failed-jobs`, {
              method: "POST",
              token,
            });
            rerunIds.push(run.id);
          }
        }
      }

      if (rerunIds.length > 0) {
        return rerunIds;
      }

      const checksRaw = yield* githubJson(
        GitHubCheckRunsSchema,
        `${base}/commits/${encodeURIComponent(pr.headSha)}/check-runs?per_page=100`,
        { method: "GET", token },
      );

      const suiteIds = new Set<number>();

      for (const check of checksRaw.check_runs) {
        if (check.conclusion !== null && check.conclusion !== undefined) {
          if (failedConclusions.has(check.conclusion.toLowerCase())) {
            if (check.check_suite !== undefined) {
              suiteIds.add(check.check_suite.id);
            }
          }
        }
      }

      for (const suiteId of suiteIds) {
        yield* githubVoid(`${base}/check-suites/${suiteId}/rerequest`, {
          method: "POST",
          token,
        });
        rerunIds.push(suiteId);
      }

      return rerunIds;
    });

  const getAppInfo = (): Effect.Effect<GitHubAppInfoResponse, GitHubApiError> => {
    if (env.GITHUB_APP_ID === undefined || env.GITHUB_APP_PRIVATE_KEY === undefined) {
      return Effect.succeed({
        configured: false,
        slug: null,
        installUrl: null,
        repos: [],
      });
    }

    return Effect.gen(function* () {
      const jwt = yield* createAppJwt();

      const appMeta = yield* githubJson(GitHubAppMetadataSchema, "/app", {
        method: "GET",
        token: jwt,
      });

      const installations = yield* githubJson(GitHubInstallationsListSchema, "/app/installations", {
        method: "GET",
        token: jwt,
      });

      const repos: GitHubInstalledRepo[] = [];

      for (const installation of installations) {
        const instToken = yield* createInstallationToken(installation.id);

        const list = yield* githubJson(
          GitHubInstallationReposSchema,
          "/installation/repositories?per_page=100",
          { method: "GET", token: instToken },
        );

        for (const item of list.repositories) {
          repos.push({
            fullName: item.full_name,
            installationId: installation.id,
            isPrivate: item.private,
          });
        }
      }

      repos.sort((left, right) => left.fullName.localeCompare(right.fullName));

      return {
        configured: true,
        slug: appMeta.slug,
        installUrl: `https://github.com/apps/${appMeta.slug}/installations/new`,
        repos,
      };
    });
  };

  const syncProject = (
    repo: TriRepoService,
    project: Project,
  ): Effect.Effect<GitHubSyncBackfillResponse, GitHubApiError | RepoError> =>
    Effect.gen(function* () {
      const coords = yield* requireRepo(project);
      const token = yield* createInstallationToken(project.githubInstallationId);
      const base = `/repos/${encodeURIComponent(coords.owner)}/${encodeURIComponent(coords.name)}`;

      const pulls = yield* githubJson(
        GitHubPullListSchema,
        `${base}/pulls?state=open&per_page=50`,
        {
          method: "GET",
          token,
        },
      );

      let syncedPrs = 0;

      for (const pr of pulls) {
        yield* repo.upsertPullRequest(
          prUpsertInput(project.id, { ...pr, user: pr.user ?? { login: "unknown" } }),
          "github-sync",
        );

        syncedPrs += 1;
      }

      const ghIssues = yield* githubJson(
        GitHubIssueListSchema,
        `${base}/issues?state=open&per_page=50`,
        { method: "GET", token },
      );

      let syncedIssues = 0;

      for (const ghIssue of ghIssues) {
        if (ghIssue.pull_request !== undefined) {
          continue;
        }

        const existing = yield* repo.findIssueByGithubNumber(project.id, ghIssue.number);
        const labels = (ghIssue.labels ?? []).map((item) => item.name);

        if (existing === null) {
          yield* repo.createIssue(
            {
              projectId: project.id,
              title: ghIssue.title,
              bodyMd: ghIssue.body ?? "",
              status: "todo",
              priority: "none",
              labels,
              githubIssueNumber: ghIssue.number,
              githubSyncEnabled: true,
            },
            "github-sync",
          );
          syncedIssues += 1;
        }
      }

      return { syncedPrs, syncedIssues };
    });

  return {
    createInstallationToken,
    createIssue,
    updateIssue,
    createComment,
    getPrDetail,
    submitPrReview,
    mergePr,
    updatePrBranch,
    rerunFailedChecks,
    getAppInfo,
    syncProject,
  };
};

const GitHubRepositorySchema = Schema.Struct({
  full_name: Schema.String,
});

const GitHubUserSchema = Schema.Struct({
  login: Schema.String,
});

const GitHubLabelSchema = Schema.Struct({
  name: Schema.String,
});

const GitHubIssueSchema = Schema.Struct({
  number: Schema.Number,
  title: Schema.optionalKey(Schema.String),
  body: Schema.optionalKey(Schema.NullOr(Schema.String)),
  state: Schema.optionalKey(Schema.String),
  labels: Schema.optionalKey(Schema.Array(GitHubLabelSchema)),
});

const GitHubPullRequestSchema = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  body: Schema.optionalKey(Schema.NullOr(Schema.String)),
  state: Schema.optionalKey(Schema.String),
  draft: Schema.optionalKey(Schema.Boolean),
  merged: Schema.optionalKey(Schema.Boolean),
  head: Schema.Struct({ ref: Schema.String, sha: Schema.String }),
  base: Schema.Struct({ ref: Schema.String }),
  user: GitHubUserSchema,
  updated_at: Schema.optionalKey(Schema.String),
});

const IssuesWebhookSchema = Schema.Struct({
  action: Schema.String,
  issue: GitHubIssueSchema,
  repository: GitHubRepositorySchema,
});

const IssueCommentWebhookSchema = Schema.Struct({
  action: Schema.String,
  issue: GitHubIssueSchema,
  comment: Schema.Struct({
    id: Schema.Number,
    body: Schema.String,
    user: GitHubUserSchema,
  }),
  repository: GitHubRepositorySchema,
});

const PullRequestWebhookSchema = Schema.Struct({
  action: Schema.String,
  pull_request: GitHubPullRequestSchema,
  repository: GitHubRepositorySchema,
});

const PullRequestReviewWebhookSchema = Schema.Struct({
  action: Schema.String,
  review: Schema.Struct({
    state: Schema.String,
    body: Schema.optionalKey(Schema.NullOr(Schema.String)),
    user: GitHubUserSchema,
  }),
  pull_request: GitHubPullRequestSchema,
  repository: GitHubRepositorySchema,
});

const CheckRunWebhookSchema = Schema.Struct({
  action: Schema.String,
  check_run: Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    status: Schema.optionalKey(Schema.String),
    conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
    head_sha: Schema.String,
  }),
  repository: GitHubRepositorySchema,
});

const PullRequestReviewCommentWebhookSchema = Schema.Struct({
  action: Schema.String,
  comment: Schema.Struct({
    id: Schema.Number,
    body: Schema.String,
    user: GitHubUserSchema,
  }),
  pull_request: GitHubPullRequestSchema,
  repository: GitHubRepositorySchema,
});

const CheckSuiteWebhookSchema = Schema.Struct({
  action: Schema.String,
  check_suite: Schema.Struct({
    status: Schema.optionalKey(Schema.String),
    conclusion: Schema.optionalKey(Schema.NullOr(Schema.String)),
    head_sha: Schema.String,
  }),
  repository: GitHubRepositorySchema,
});

type GitHubWebhookSchema =
  | typeof IssuesWebhookSchema
  | typeof IssueCommentWebhookSchema
  | typeof PullRequestWebhookSchema
  | typeof PullRequestReviewWebhookSchema
  | typeof PullRequestReviewCommentWebhookSchema
  | typeof CheckRunWebhookSchema
  | typeof CheckSuiteWebhookSchema;

const decodeWebhookPayload = <S extends GitHubWebhookSchema>(
  schema: S,
  payloadText: string,
): Effect.Effect<S["Type"], ValidationError> =>
  Effect.try({
    try: () => Schema.decodeUnknownSync(schema)(JSON.parse(payloadText)),
    catch: (cause) =>
      new ValidationError({
        message: cause instanceof Error ? cause.message : "Invalid webhook payload",
      }),
  });

const prStateFromWebhook = (
  payload: Schema.Schema.Type<typeof GitHubPullRequestSchema>,
): PrState => {
  if (payload.merged === true) {
    return "merged";
  }

  if (payload.state === "closed") {
    return "closed";
  }

  return "open";
};

const prUpsertInput = (
  projectId: string,
  payload: Schema.Schema.Type<typeof GitHubPullRequestSchema>,
): UpsertPullRequestInput => ({
  projectId,
  githubNumber: payload.number,
  title: payload.title,
  bodyMd: payload.body ?? "",
  state: prStateFromWebhook(payload),
  draft: payload.draft ?? false,
  headRef: payload.head.ref,
  headSha: payload.head.sha,
  baseRef: payload.base.ref,
  author: payload.user.login,
  updatedAt: payload.updated_at ?? new Date().toISOString(),
});

const reviewStateFromGitHub = (state: string): ReviewState => {
  const normalized = state.toLowerCase();

  if (normalized === "approved") {
    return "approved";
  }

  if (normalized === "changes_requested") {
    return "changes_requested";
  }

  if (normalized === "commented") {
    return "commented";
  }

  return "pending";
};

const ciStatusFromGitHub = (
  status: string | undefined,
  conclusion: string | null | undefined,
): CiStatus => {
  if (status !== undefined) {
    const normalizedStatus = status.toLowerCase();

    if (normalizedStatus !== "completed" && normalizedStatus !== "success") {
      return "pending";
    }
  }

  if (conclusion === null || conclusion === undefined) {
    return "none";
  }

  const normalizedConclusion = conclusion.toLowerCase();

  if (
    normalizedConclusion === "success" ||
    normalizedConclusion === "neutral" ||
    normalizedConclusion === "skipped"
  ) {
    return "success";
  }

  if (
    normalizedConclusion === "failure" ||
    normalizedConclusion === "timed_out" ||
    normalizedConclusion === "cancelled" ||
    normalizedConclusion === "action_required" ||
    normalizedConclusion === "startup_failure" ||
    normalizedConclusion === "stale"
  ) {
    return "failure";
  }

  return "neutral";
};

const labelsFromGitHub = (
  labels: ReadonlyArray<{ readonly name: string }> | undefined,
): string[] => {
  if (labels === undefined) {
    return [];
  }

  const names: string[] = [];

  for (const label of labels) {
    names.push(label.name);
  }

  return names;
};

const issueStatusForAction = (action: string): IssueStatus | undefined => {
  if (action === "closed") {
    return "done";
  }

  if (action === "reopened") {
    return "todo";
  }

  return undefined;
};

const handleIssuesWebhook = (
  repo: TriRepoService,
  payloadText: string,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(IssuesWebhookSchema, payloadText);
    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const existing = yield* repo.findIssueByGithubNumber(project.id, payload.issue.number);
    const labels = labelsFromGitHub(payload.issue.labels);
    const statusFromAction = issueStatusForAction(payload.action);

    if (existing !== null) {
      const patch: UpdateIssueInput = {
        title: payload.issue.title,
        bodyMd: payload.issue.body === undefined ? undefined : (payload.issue.body ?? ""),
        status: statusFromAction,
        labels: payload.issue.labels === undefined ? undefined : labels,
      };

      yield* repo.updateIssue(existing.id, patch, "github");

      return true;
    }

    if (payload.action === "opened") {
      const status: IssueStatus = payload.issue.state === "closed" ? "done" : "todo";

      yield* repo.createIssue(
        {
          projectId: project.id,
          title: payload.issue.title ?? `GitHub issue #${payload.issue.number}`,
          bodyMd: payload.issue.body ?? "",
          status,
          priority: "none",
          labels,
          githubIssueNumber: payload.issue.number,
          githubSyncEnabled: true,
        },
        "github",
      );

      return true;
    }

    return false;
  });

const handleIssueCommentWebhook = (
  repo: TriRepoService,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(IssueCommentWebhookSchema, payloadText);

    if (payload.action !== "created" && payload.action !== "edited") {
      return false;
    }

    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const issue = yield* repo.findIssueByGithubNumber(project.id, payload.issue.number);

    if (issue === null) {
      return false;
    }

    yield* repo.addComment(
      {
        issueId: issue.id,
        author: payload.comment.user.login,
        bodyMd: payload.comment.body,
      },
      payload.comment.user.login,
      payload.comment.id,
    );

    if (payload.action === "created") {
      const created = yield* repo.createInboxItem(
        {
          projectId: project.id,
          kind: "comment",
          title: `New comment on ${issue.identifier}: ${issue.title}`,
          body: payload.comment.body,
          entityType: "issue",
          entityId: issue.id,
        },
        "github",
      );

      onInboxItem?.(created.value);
    }

    return true;
  });

const handlePullRequestWebhook = (
  repo: TriRepoService,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(PullRequestWebhookSchema, payloadText);
    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const upserted = yield* repo.upsertPullRequest(
      prUpsertInput(project.id, payload.pull_request),
      "github",
    );

    if (payload.action === "review_requested") {
      const created = yield* repo.createInboxItem(
        {
          projectId: project.id,
          kind: "pr_review_requested",
          title: `Review requested on PR #${payload.pull_request.number}: ${payload.pull_request.title}`,
          body: "",
          entityType: "pr",
          entityId: upserted.value.id,
        },
        "github",
      );

      onInboxItem?.(created.value);
    }

    return true;
  });

const handlePullRequestReviewWebhook = (
  repo: TriRepoService,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(PullRequestReviewWebhookSchema, payloadText);
    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const existing = yield* repo.findPullRequestByGithubNumber(
      project.id,
      payload.pull_request.number,
    );

    let prId: string;

    if (existing === null) {
      const upserted = yield* repo.upsertPullRequest(
        prUpsertInput(project.id, payload.pull_request),
        "github",
      );

      prId = upserted.value.id;
    } else {
      prId = existing.id;
    }

    yield* repo.updatePullRequestReviewState(
      project.id,
      payload.pull_request.number,
      reviewStateFromGitHub(payload.review.state),
      "github",
    );

    if (payload.action === "submitted") {
      const created = yield* repo.createInboxItem(
        {
          projectId: project.id,
          kind: "comment",
          title: `Review submitted on PR #${payload.pull_request.number}: ${payload.pull_request.title}`,
          body: payload.review.body ?? "",
          entityType: "pr",
          entityId: prId,
        },
        "github",
      );

      onInboxItem?.(created.value);
    }

    return true;
  });

const handlePullRequestReviewCommentWebhook = (
  repo: TriRepoService,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(PullRequestReviewCommentWebhookSchema, payloadText);

    if (payload.action !== "created") {
      return false;
    }

    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const existing = yield* repo.findPullRequestByGithubNumber(
      project.id,
      payload.pull_request.number,
    );

    let prId: string;

    if (existing === null) {
      const upserted = yield* repo.upsertPullRequest(
        prUpsertInput(project.id, payload.pull_request),
        "github",
      );

      prId = upserted.value.id;
    } else {
      prId = existing.id;
    }

    const created = yield* repo.createInboxItem(
      {
        projectId: project.id,
        kind: "comment",
        title: `New review comment on PR #${payload.pull_request.number}: ${payload.pull_request.title}`,
        body: payload.comment.body,
        entityType: "pr",
        entityId: prId,
      },
      "github",
    );

    onInboxItem?.(created.value);

    return true;
  });

const handleCheckRunWebhook = (
  repo: TriRepoService,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(CheckRunWebhookSchema, payloadText);
    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const ciStatus = ciStatusFromGitHub(payload.check_run.status, payload.check_run.conclusion);

    const updated = yield* repo.updatePullRequestCiStatus(
      project.id,
      payload.check_run.head_sha,
      ciStatus,
      "github",
    );

    if (ciStatus === "failure") {
      const firstPr = updated.value[0];
      const entityId = firstPr !== undefined ? firstPr.id : payload.check_run.head_sha;
      const checkName = payload.check_run.name ?? "CI check";

      const created = yield* repo.createInboxItem(
        {
          projectId: project.id,
          kind: "ci_failed",
          title: `CI failed: ${checkName}`,
          body: `Checks failed for commit ${payload.check_run.head_sha}`,
          entityType: "pr",
          entityId,
        },
        "github",
      );

      onInboxItem?.(created.value);
    }

    return true;
  });

const handleCheckSuiteWebhook = (
  repo: TriRepoService,
  payloadText: string,
): Effect.Effect<boolean, RepoError> =>
  Effect.gen(function* () {
    const payload = yield* decodeWebhookPayload(CheckSuiteWebhookSchema, payloadText);
    const project = yield* repo.findProjectByGithubRepo(payload.repository.full_name);

    if (project === null) {
      return false;
    }

    const ciStatus = ciStatusFromGitHub(payload.check_suite.status, payload.check_suite.conclusion);

    yield* repo.updatePullRequestCiStatus(
      project.id,
      payload.check_suite.head_sha,
      ciStatus,
      "github",
    );

    return true;
  });

export const processGitHubWebhook = (
  repo: TriRepoService,
  eventName: string,
  payloadText: string,
  onInboxItem?: (item: InboxItem) => void,
): Effect.Effect<WebhookResult, RepoError> =>
  Effect.gen(function* () {
    switch (eventName) {
      case "issues": {
        const handled = yield* handleIssuesWebhook(repo, payloadText);

        return { handled, event: eventName };
      }

      case "issue_comment": {
        const handled = yield* handleIssueCommentWebhook(repo, payloadText, onInboxItem);

        return { handled, event: eventName };
      }

      case "pull_request": {
        const handled = yield* handlePullRequestWebhook(repo, payloadText, onInboxItem);

        return { handled, event: eventName };
      }

      case "pull_request_review": {
        const handled = yield* handlePullRequestReviewWebhook(repo, payloadText, onInboxItem);

        return { handled, event: eventName };
      }

      case "pull_request_review_comment": {
        const handled = yield* handlePullRequestReviewCommentWebhook(
          repo,
          payloadText,
          onInboxItem,
        );

        return { handled, event: eventName };
      }

      case "check_run": {
        const handled = yield* handleCheckRunWebhook(repo, payloadText, onInboxItem);

        return { handled, event: eventName };
      }

      case "check_suite": {
        const handled = yield* handleCheckSuiteWebhook(repo, payloadText);

        return { handled, event: eventName };
      }

      default:
        return { handled: false, event: eventName };
    }
  });
