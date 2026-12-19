import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { Effect, Schema } from "effect";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import {
  IssuePriority,
  IssueStatus,
  TriEvent,
  type Document,
  type Issue,
  type PushDocumentItem,
  type PushIssueItem,
  type SyncResponse,
  type TriPushConflict,
  type TriPushRequest,
  type TriPushResponse,
} from "@triathlon/protocol";

import { loadTriClient } from "./client.js";
import type { TriApiError } from "./client.js";
import { ConfigError, localDirPath, readLocalConfig, writeLocalConfig } from "./config.js";
import type { LocalConfig } from "./config.js";

export class MirrorError extends Schema.TaggedError<MirrorError>()("MirrorError", {
  message: Schema.String,
}) {}

const IssueFrontmatterSchema = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  title: Schema.String,
  status: IssueStatus,
  priority: IssuePriority,
  labels: Schema.Array(Schema.String),
  githubIssueNumber: Schema.NullOr(Schema.Number),
  githubSyncEnabled: Schema.Boolean,
  revision: Schema.Number,
  cycleId: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const DocumentFrontmatterSchema = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  title: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  revision: Schema.Number,
});

const TriEventJsonSchema = Schema.fromJsonString(TriEvent);

export interface LocalIssue {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly status: IssueStatus;
  readonly priority: IssuePriority;
  readonly labels: ReadonlyArray<string>;
  readonly githubIssueNumber: number | null;
  readonly githubSyncEnabled: boolean;
  readonly revision: number;
  readonly bodyMd: string;
  readonly cycleId?: string | null;
}

export interface LocalDocument {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly parentId: string | null;
  readonly revision: number;
  readonly bodyMd: string;
}

export interface PullResult {
  readonly projectId: string;
  readonly projectKey: string;
  readonly seq: number;
  readonly issuesWritten: number;
  readonly documentsWritten: number;
  readonly eventsAppended: number;
}

export interface PushResult {
  readonly projectId: string;
  readonly projectKey: string;
  readonly seq: number;
  readonly issues: ReadonlyArray<Issue>;
  readonly documents: ReadonlyArray<Document>;
  readonly conflicts: ReadonlyArray<TriPushConflict>;
}

interface MarkdownSections {
  readonly frontmatterText: string;
  readonly body: string;
}

function splitMarkdown(text: string): MarkdownSections {
  const normalized = text.replaceAll("\r\n", "\n");
  const lines = normalized.split("\n");

  if (lines[0] !== "---") {
    throw new Error("Markdown file must start with a YAML frontmatter delimiter");
  }

  let closingIndex = -1;

  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === "---") {
      closingIndex = index;
      break;
    }
  }

  if (closingIndex === -1) {
    throw new Error("Markdown frontmatter is missing its closing delimiter");
  }

  const frontmatterText = lines.slice(1, closingIndex).join("\n");
  const bodyLines = lines.slice(closingIndex + 1);

  if (bodyLines[0] === "") {
    bodyLines.shift();
  }

  const body = bodyLines.join("\n").replace(/\s+$/u, "");

  return { frontmatterText, body };
}

function composeMarkdown<Frontmatter>(frontmatter: Frontmatter, bodyMd: string): string {
  const yamlText = stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd();
  const normalizedBody = bodyMd.replaceAll("\r\n", "\n").replace(/\s+$/u, "");

  if (normalizedBody.length === 0) {
    return `---\n${yamlText}\n---\n`;
  }

  return `---\n${yamlText}\n---\n\n${normalizedBody}\n`;
}

interface IssueFrontmatterFields {
  id: string;
  identifier: string;
  title: string;
  status: IssueStatus;
  priority: IssuePriority;
  labels: string[];
  githubIssueNumber: number | null;
  githubSyncEnabled: boolean;
  revision: number;
  cycleId?: string | null;
}

export function serializeIssueMarkdown(issue: LocalIssue): string {
  const frontmatter: IssueFrontmatterFields = {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    labels: [...issue.labels],
    githubIssueNumber: issue.githubIssueNumber,
    githubSyncEnabled: issue.githubSyncEnabled,
    revision: issue.revision,
  };

  if (issue.cycleId !== undefined) {
    frontmatter.cycleId = issue.cycleId;
  }

  return composeMarkdown(frontmatter, issue.bodyMd);
}

export function parseIssueMarkdown(text: string): LocalIssue {
  const sections = splitMarkdown(text);
  const parsed = parseYaml(sections.frontmatterText);
  const frontmatter = Schema.decodeUnknownSync(IssueFrontmatterSchema)(parsed);

  const issue: IssueFrontmatterFields & { bodyMd: string } = {
    id: frontmatter.id,
    identifier: frontmatter.identifier,
    title: frontmatter.title,
    status: frontmatter.status,
    priority: frontmatter.priority,
    labels: [...frontmatter.labels],
    githubIssueNumber: frontmatter.githubIssueNumber,
    githubSyncEnabled: frontmatter.githubSyncEnabled,
    revision: frontmatter.revision,
    bodyMd: sections.body,
  };

  if (frontmatter.cycleId !== undefined) {
    issue.cycleId = frontmatter.cycleId;
  }

  return issue;
}

export function serializeDocumentMarkdown(document: LocalDocument): string {
  const frontmatter = {
    id: document.id,
    slug: document.slug,
    title: document.title,
    parentId: document.parentId,
    revision: document.revision,
  };

  return composeMarkdown(frontmatter, document.bodyMd);
}

export function parseDocumentMarkdown(text: string): LocalDocument {
  const sections = splitMarkdown(text);
  const parsed = parseYaml(sections.frontmatterText);
  const frontmatter = Schema.decodeUnknownSync(DocumentFrontmatterSchema)(parsed);

  return {
    id: frontmatter.id,
    slug: frontmatter.slug,
    title: frontmatter.title,
    parentId: frontmatter.parentId,
    revision: frontmatter.revision,
    bodyMd: sections.body,
  };
}

export function issuesDirPath(cwd = process.cwd()): string {
  return join(localDirPath(cwd), "issues");
}

export function docsDirPath(cwd = process.cwd()): string {
  return join(localDirPath(cwd), "docs");
}

export function eventsFilePath(cwd = process.cwd()): string {
  return join(localDirPath(cwd), "events.jsonl");
}

export function issueFilePath(identifier: string, cwd = process.cwd()): string {
  return join(issuesDirPath(cwd), `${identifier}.md`);
}

export function documentFilePath(slug: string, cwd = process.cwd()): string {
  return join(docsDirPath(cwd), `${slug}.md`);
}

export function readIssueFile(path: string): LocalIssue {
  return parseIssueMarkdown(readFileSync(path, "utf8"));
}

export function writeIssueFile(cwd: string, issue: LocalIssue): void {
  const path = issueFilePath(issue.identifier, cwd);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeIssueMarkdown(issue), "utf8");
}

export function writeDocumentFile(cwd: string, document: LocalDocument): void {
  const path = documentFilePath(document.slug, cwd);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, serializeDocumentMarkdown(document), "utf8");
}

export function listLocalIssues(cwd = process.cwd()): LocalIssue[] {
  const dir = issuesDirPath(cwd);

  if (!existsSync(dir)) {
    return [];
  }

  const issues: LocalIssue[] = [];

  for (const entry of readdirSync(dir)) {
    if (!entry.endsWith(".md")) {
      continue;
    }

    issues.push(readIssueFile(join(dir, entry)));
  }

  issues.sort((left, right) => left.identifier.localeCompare(right.identifier));

  return issues;
}

export function listLocalDocuments(cwd = process.cwd()): LocalDocument[] {
  const dir = docsDirPath(cwd);

  if (!existsSync(dir)) {
    return [];
  }

  const documents: LocalDocument[] = [];

  for (const entry of readdirSync(dir)) {
    if (!entry.endsWith(".md")) {
      continue;
    }

    documents.push(readDocumentFile(join(dir, entry)));
  }

  documents.sort((left, right) => left.slug.localeCompare(right.slug));

  return documents;
}

function readDocumentFile(path: string): LocalDocument {
  return parseDocumentMarkdown(readFileSync(path, "utf8"));
}

export function readEvents(cwd = process.cwd()): TriEvent[] {
  const path = eventsFilePath(cwd);

  if (!existsSync(path)) {
    return [];
  }

  const text = readFileSync(path, "utf8");
  const events: TriEvent[] = [];

  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      continue;
    }

    events.push(Schema.decodeUnknownSync(TriEventJsonSchema)(trimmed));
  }

  return events;
}

export function appendEvents(cwd: string, incoming: ReadonlyArray<TriEvent>): number {
  const existing = readEvents(cwd);
  const seen = new Set<number>();

  for (const event of existing) {
    seen.add(event.seq);
  }

  const fresh: TriEvent[] = [];

  for (const event of incoming) {
    if (seen.has(event.seq)) {
      continue;
    }

    seen.add(event.seq);
    fresh.push(event);
  }

  if (fresh.length === 0) {
    return 0;
  }

  fresh.sort((left, right) => left.seq - right.seq);

  const path = eventsFilePath(cwd);

  mkdirSync(dirname(path), { recursive: true });

  const existingText = existsSync(path) ? readFileSync(path, "utf8") : "";
  const prefix = existingText.length > 0 && !existingText.endsWith("\n") ? "\n" : "";
  const lines: string[] = [];

  for (const event of fresh) {
    lines.push(JSON.stringify(event));
  }

  appendFileSync(path, `${prefix}${lines.join("\n")}\n`, "utf8");

  return fresh.length;
}

function toLocalIssue(issue: Issue): LocalIssue {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    labels: [...issue.labels],
    githubIssueNumber: issue.githubIssueNumber,
    githubSyncEnabled: issue.githubSyncEnabled,
    revision: issue.revision,
    bodyMd: issue.bodyMd,
    cycleId: issue.cycleId,
  };
}

function toLocalDocument(document: Document): LocalDocument {
  return {
    id: document.id,
    slug: document.slug,
    title: document.title,
    parentId: document.parentId,
    revision: document.revision,
    bodyMd: document.bodyMd,
  };
}

function toPushIssue(issue: LocalIssue): PushIssueItem {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    bodyMd: issue.bodyMd,
    status: issue.status,
    priority: issue.priority,
    labels: [...issue.labels],
    githubIssueNumber: issue.githubIssueNumber,
    githubSyncEnabled: issue.githubSyncEnabled,
    revision: issue.revision,
  };
}

function toPushDocument(document: LocalDocument): PushDocumentItem {
  return {
    id: document.id,
    parentId: document.parentId,
    slug: document.slug,
    title: document.title,
    bodyMd: document.bodyMd,
    revision: document.revision,
  };
}

export function applySyncResponse(
  cwd: string,
  config: LocalConfig,
  response: SyncResponse,
): PullResult {
  let issuesWritten = 0;

  for (const issue of response.issues) {
    if (issue.projectId !== config.projectId) {
      continue;
    }

    writeIssueFile(cwd, toLocalIssue(issue));
    issuesWritten += 1;
  }

  let documentsWritten = 0;

  for (const document of response.documents) {
    if (document.projectId !== config.projectId) {
      continue;
    }

    if (document.format !== "markdown") {
      continue;
    }

    writeDocumentFile(cwd, toLocalDocument(document));
    documentsWritten += 1;
  }

  const eventsAppended = appendEvents(cwd, response.events);
  let nextSeq = Math.max(config.lastSeq, response.seq);

  for (const event of response.events) {
    if (event.seq > nextSeq) {
      nextSeq = event.seq;
    }
  }

  const nextConfig: LocalConfig =
    config.serverUrl === undefined
      ? {
          projectId: config.projectId,
          projectKey: config.projectKey,
          lastSeq: nextSeq,
        }
      : {
          projectId: config.projectId,
          projectKey: config.projectKey,
          serverUrl: config.serverUrl,
          lastSeq: nextSeq,
        };

  writeLocalConfig(nextConfig, cwd);

  return {
    projectId: config.projectId,
    projectKey: config.projectKey,
    seq: nextSeq,
    issuesWritten,
    documentsWritten,
    eventsAppended,
  };
}

function hasIssueConflict(conflicts: ReadonlyArray<TriPushConflict>, issue: Issue): boolean {
  for (const conflict of conflicts) {
    if (conflict.entityType !== "issue") {
      continue;
    }

    if (conflict.entityId === issue.id) {
      return true;
    }

    if (conflict.identifier !== undefined && conflict.identifier === issue.identifier) {
      return true;
    }
  }

  return false;
}

function hasDocumentConflict(
  conflicts: ReadonlyArray<TriPushConflict>,
  document: Document,
): boolean {
  for (const conflict of conflicts) {
    if (conflict.entityType !== "document") {
      continue;
    }

    if (conflict.entityId === document.id) {
      return true;
    }

    if (conflict.identifier !== undefined && conflict.identifier === document.slug) {
      return true;
    }
  }

  return false;
}

export function applyPushResponse(
  cwd: string,
  config: LocalConfig,
  response: TriPushResponse,
): PushResult {
  const updatedIssues: Issue[] = [];

  for (const issue of response.issues) {
    if (issue.projectId !== config.projectId) {
      continue;
    }

    if (hasIssueConflict(response.conflicts, issue)) {
      continue;
    }

    writeIssueFile(cwd, toLocalIssue(issue));
    updatedIssues.push(issue);
  }

  const updatedDocuments: Document[] = [];

  for (const document of response.documents) {
    if (document.projectId !== config.projectId) {
      continue;
    }

    if (hasDocumentConflict(response.conflicts, document)) {
      continue;
    }

    writeDocumentFile(cwd, toLocalDocument(document));
    updatedDocuments.push(document);
  }

  return {
    projectId: config.projectId,
    projectKey: config.projectKey,
    seq: response.seq,
    issues: updatedIssues,
    documents: updatedDocuments,
    conflicts: response.conflicts,
  };
}

export function formatPushConflicts(conflicts: ReadonlyArray<TriPushConflict>): string {
  if (conflicts.length === 0) {
    return "";
  }

  const lines = [`Push conflicts (${conflicts.length}):`];

  for (const conflict of conflicts) {
    const label =
      conflict.entityType === "issue"
        ? `issue ${conflict.identifier ?? conflict.entityId}`
        : `document ${conflict.identifier ?? conflict.entityId}`;

    const detail = conflict.message === undefined ? "" : ` - ${conflict.message}`;

    lines.push(
      `  - ${label}: local revision ${conflict.localRevision}, remote revision ${conflict.remoteRevision}${detail}`,
    );
  }

  return lines.join("\n");
}

function tryMirror<A>(label: string, run: () => A): Effect.Effect<A, MirrorError> {
  return Effect.try({
    try: run,
    catch: (cause) =>
      new MirrorError({
        message: `${label}: ${String(cause)}`,
      }),
  });
}

function requireLocalConfig(cwd: string): Effect.Effect<LocalConfig, ConfigError> {
  return Effect.gen(function* () {
    const config = yield* Effect.try({
      try: () => readLocalConfig(cwd),
      catch: (cause) =>
        new ConfigError({
          message: `Cannot read local config: ${String(cause)}`,
        }),
    });

    if (config === null) {
      return yield* new ConfigError({
        message: "No .tri/config.yaml found. Run `tri init --key <KEY> --name <Name>` first.",
      });
    }

    return config;
  });
}

export function pullProject(
  cwd = process.cwd(),
): Effect.Effect<PullResult, ConfigError | TriApiError | MirrorError> {
  return Effect.gen(function* () {
    const config = yield* requireLocalConfig(cwd);
    const client = yield* loadTriClient(cwd);
    const response = yield* client.sync(config.lastSeq, config.projectId);

    const baseResult = yield* tryMirror("Apply pull response", () =>
      applySyncResponse(cwd, config, response),
    );

    let binaryWritten = 0;

    for (const document of response.documents) {
      if (document.projectId !== config.projectId || document.format === "markdown") {
        continue;
      }

      const bytes = yield* client.getDocumentContent(document.id);
      const ext = document.format === "mhtml" ? "mhtml" : "html";
      const targetPath = join(docsDirPath(cwd), `${document.slug}.${ext}`);

      yield* tryMirror(`Write ${document.slug}.${ext}`, () => {
        mkdirSync(dirname(targetPath), { recursive: true });
        writeFileSync(targetPath, bytes);
      });
      binaryWritten += 1;
    }

    return {
      ...baseResult,
      documentsWritten: baseResult.documentsWritten + binaryWritten,
    };
  });
}

export function pushProject(
  force = false,
  cwd = process.cwd(),
): Effect.Effect<PushResult, ConfigError | TriApiError | MirrorError> {
  return Effect.gen(function* () {
    const config = yield* requireLocalConfig(cwd);
    const client = yield* loadTriClient(cwd);
    const localIssues = yield* tryMirror("Read local issues", () => listLocalIssues(cwd));

    const localDocuments = yield* tryMirror("Read local documents", () => listLocalDocuments(cwd));

    const issues: PushIssueItem[] = [];

    for (const issue of localIssues) {
      issues.push(toPushIssue(issue));
    }

    const documents: PushDocumentItem[] = [];

    for (const document of localDocuments) {
      documents.push(toPushDocument(document));
    }

    const request: TriPushRequest = {
      projectId: config.projectId,
      issues,
      documents,
    };

    const response = yield* client.push(request, force);

    return yield* tryMirror("Apply push response", () => applyPushResponse(cwd, config, response));
  });
}
