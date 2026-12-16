#!/usr/bin/env node

import { readFileSync, realpathSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

import { Effect, Option, Schema } from "effect";

import {
  IssuePriority,
  IssueStatus,
  PrState,
  type CreateIssueInput,
  type CreateProjectInput,
  type Document,
  type Issue,
  type IssueDetailResponse,
  type Project,
  type PullRequest,
  type UpdateIssueInput,
} from "@triathlon/protocol";

import { loadTriClient, loadUserClient } from "./client.js";
import type { TriApiError, TriClient } from "./client.js";
import {
  ConfigError,
  localConfigPath,
  readLocalConfig,
  writeLocalConfig,
  writeUserConfig,
  type LocalConfig,
} from "./config.js";
import { runMcpProxy } from "./mcp-proxy.js";
import type { McpProxyError } from "./mcp-proxy.js";
import { formatMetrics, loadLocalMetrics } from "./metrics.js";
import type { MetricsFormat } from "./metrics.js";
import { MirrorError, formatPushConflicts, pullProject, pushProject } from "./mirror.js";
import type { PullResult, PushResult } from "./mirror.js";

const VALUE_FLAGS = new Set([
  "--url",
  "--token",
  "--key",
  "--name",
  "--repo",
  "--project",
  "-p",
  "--priority",
  "-s",
  "--status",
  "--state",
  "--format",
  "--title",
  "--slug",
]);

const BOOLEAN_FLAGS = new Set(["--json", "--help", "-h", "--force", "--gh-sync"]);

const USAGE = `tri - Triathlon CLI

Usage:
  tri login --url <url> --token <token>
  tri init --key <KEY> --name <Name> [--repo <owner/repo>]
  tri pull
  tri push [--force]
  tri sync [--force]
  tri projects
  tri ls [--status <status>] [--project <key>]
  tri new "<title>" [-p <priority>] [-s <status>] [--gh-sync]
  tri show <identifier>
  tri mv <identifier> <status>
  tri comment <identifier> "<bodyMd>"
  tri docs ls
  tri docs show <slug>
  tri docs new "<title>"
  tri docs upload <file> [--title "<title>"] [--slug <slug>] [--project <key>]
  tri prs [--state open]
  tri metrics [--format table|json|csv|md]
  tri mcp

Global options:
  --json    Print machine-readable JSON output
  -h, --help`;

class CliUsageError extends Schema.TaggedError<CliUsageError>()("CliUsageError", {
  message: Schema.String,
}) {}

export type CliError = CliUsageError | ConfigError | MirrorError | TriApiError | McpProxyError;

interface ParsedTokens {
  readonly positionals: ReadonlyArray<string>;
  readonly values: ReadonlyMap<string, string>;
  readonly flags: ReadonlySet<string>;
  readonly json: boolean;
}

function parseTokens(tokens: ReadonlyArray<string>): Effect.Effect<ParsedTokens, CliUsageError> {
  return Effect.gen(function* () {
    const positionals: string[] = [];
    const values = new Map<string, string>();
    const flags = new Set<string>();
    let afterSeparator = false;

    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index];

      if (token === undefined) {
        continue;
      }

      if (afterSeparator) {
        positionals.push(token);

        continue;
      }

      if (token === "--") {
        afterSeparator = true;

        continue;
      }

      if (!token.startsWith("-") || token === "-") {
        positionals.push(token);

        continue;
      }

      const equalsIndex = token.indexOf("=");

      if (token.startsWith("--") && equalsIndex !== -1) {
        const key = token.slice(0, equalsIndex);
        const value = token.slice(equalsIndex + 1);

        if (!VALUE_FLAGS.has(key)) {
          return yield* new CliUsageError({
            message: `Option ${key} does not take a value or is unknown.`,
          });
        }

        values.set(key, value);

        continue;
      }

      if (VALUE_FLAGS.has(token)) {
        const next = tokens[index + 1];

        if (next === undefined) {
          return yield* new CliUsageError({
            message: `Option ${token} requires a value.`,
          });
        }

        values.set(token, next);
        index += 1;

        continue;
      }

      if (BOOLEAN_FLAGS.has(token)) {
        flags.add(token);

        continue;
      }

      return yield* new CliUsageError({ message: `Unknown option: ${token}` });
    }

    return { positionals, values, flags, json: flags.has("--json") };
  });
}

function getOptionValue(tokens: ParsedTokens, names: ReadonlyArray<string>): string | undefined {
  for (const name of names) {
    const value = tokens.values.get(name);

    if (value !== undefined) {
      return value;
    }
  }

  return undefined;
}

function requireOption(
  tokens: ParsedTokens,
  names: ReadonlyArray<string>,
  label: string,
): Effect.Effect<string, CliUsageError> {
  const value = getOptionValue(tokens, names);

  if (value === undefined) {
    return Effect.fail(new CliUsageError({ message: `Missing ${label}.` }));
  }

  return Effect.succeed(value);
}

function requirePositional(
  tokens: ParsedTokens,
  index: number,
  label: string,
): Effect.Effect<string, CliUsageError> {
  const value = tokens.positionals[index];

  if (value === undefined) {
    return Effect.fail(new CliUsageError({ message: `Missing ${label}.` }));
  }

  return Effect.succeed(value);
}

function decodeIssueStatusInput(
  value: string,
  label: string,
): Effect.Effect<IssueStatus, CliUsageError> {
  const decoded = Schema.decodeUnknownOption(IssueStatus)(value);

  if (Option.isSome(decoded)) {
    return Effect.succeed(decoded.value);
  }

  return Effect.fail(
    new CliUsageError({
      message: `Invalid ${label} "${value}". Expected one of: backlog, todo, in_progress, in_review, done, canceled.`,
    }),
  );
}

function decodeIssuePriorityInput(
  value: string,
  label: string,
): Effect.Effect<IssuePriority, CliUsageError> {
  const decoded = Schema.decodeUnknownOption(IssuePriority)(value);

  if (Option.isSome(decoded)) {
    return Effect.succeed(decoded.value);
  }

  return Effect.fail(
    new CliUsageError({
      message: `Invalid ${label} "${value}". Expected one of: urgent, high, medium, low, none.`,
    }),
  );
}

function decodePrStateInput(value: string, label: string): Effect.Effect<PrState, CliUsageError> {
  const decoded = Schema.decodeUnknownOption(PrState)(value);

  if (Option.isSome(decoded)) {
    return Effect.succeed(decoded.value);
  }

  return Effect.fail(
    new CliUsageError({
      message: `Invalid ${label} "${value}". Expected one of: open, closed, merged.`,
    }),
  );
}

function parseMetricsFormat(value: string): Effect.Effect<MetricsFormat, CliUsageError> {
  switch (value) {
    case "table":
      return Effect.succeed("table");
    case "json":
      return Effect.succeed("json");
    case "csv":
      return Effect.succeed("csv");
    case "md":
    case "markdown":
      return Effect.succeed("md");
    default:
      return Effect.fail(
        new CliUsageError({
          message: `Invalid format "${value}". Expected one of: table, json, csv, md.`,
        }),
      );
  }
}

function printJson<A>(value: A): void {
  const text = JSON.stringify(value, null, 2);

  process.stdout.write(`${text ?? "null"}\n`);
}

function printOutput(text: string): void {
  process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
}

function readLocalConfigEffect(cwd: string): Effect.Effect<LocalConfig | null, ConfigError> {
  return Effect.try({
    try: () => readLocalConfig(cwd),
    catch: (cause) =>
      new ConfigError({
        message: `Cannot read ${localConfigPath(cwd)}: ${String(cause)}`,
      }),
  });
}

function requireProjectConfig(
  cwd: string,
): Effect.Effect<LocalConfig, ConfigError | CliUsageError> {
  return Effect.gen(function* () {
    const config = yield* readLocalConfigEffect(cwd);

    if (config === null) {
      return yield* new CliUsageError({
        message: "No .tri/config.yaml found. Run `tri init --key <KEY> --name <Name>` first.",
      });
    }

    return config;
  });
}

function resolveProjectId(
  client: TriClient,
  cwd: string,
  projectRef: string | undefined,
): Effect.Effect<string | undefined, CliError> {
  return Effect.gen(function* () {
    const local = yield* readLocalConfigEffect(cwd);

    if (projectRef === undefined) {
      return local?.projectId;
    }

    if (
      local !== null &&
      (local.projectKey.toLowerCase() === projectRef.toLowerCase() ||
        local.projectId === projectRef)
    ) {
      return local.projectId;
    }

    const projects = yield* client.listProjects();

    for (const project of projects) {
      if (project.key.toLowerCase() === projectRef.toLowerCase() || project.id === projectRef) {
        return project.id;
      }
    }

    return yield* new CliUsageError({
      message: `Project not found: ${projectRef}`,
    });
  });
}

function formatProjectTable(projects: ReadonlyArray<Project>): string {
  const lines = ["KEY\tNAME\tID\tGITHUB"];

  for (const project of projects) {
    lines.push(`${project.key}\t${project.name}\t${project.id}\t${project.githubRepo ?? "-"}`);
  }

  return lines.join("\n");
}

function formatIssueTable(issues: ReadonlyArray<Issue>): string {
  const lines = ["IDENTIFIER\tSTATUS\tPRIORITY\tTITLE"];

  for (const issue of issues) {
    lines.push(`${issue.identifier}\t${issue.status}\t${issue.priority}\t${issue.title}`);
  }

  return lines.join("\n");
}

function formatIssueDetail(detail: IssueDetailResponse): string {
  const issue = detail.issue;

  const lines = [
    `${issue.identifier}  ${issue.title}`,
    `Status: ${issue.status} | Priority: ${issue.priority} | Revision: ${issue.revision}`,
    `Labels: ${issue.labels.length > 0 ? issue.labels.join(", ") : "none"}`,
    "",
    issue.bodyMd.trim().length > 0 ? issue.bodyMd.trim() : "(no description)",
  ];

  if (detail.comments.length > 0) {
    lines.push("", "Comments:");

    for (const comment of detail.comments) {
      lines.push(`  [${comment.createdAt}] ${comment.author}: ${comment.bodyMd}`);
    }
  }

  if (detail.linkedDocuments.length > 0) {
    lines.push("", "Linked documents:");

    for (const document of detail.linkedDocuments) {
      lines.push(`  - ${document.slug}: ${document.title}`);
    }
  }

  if (detail.linkedPullRequests.length > 0) {
    lines.push("", "Linked pull requests:");

    for (const pullRequest of detail.linkedPullRequests) {
      lines.push(`  - #${pullRequest.githubNumber} [${pullRequest.state}] ${pullRequest.title}`);
    }
  }

  return lines.join("\n");
}

function formatDocumentDetail(document: Document): string {
  const lines = [
    `${document.slug}  ${document.title}`,
    `ID: ${document.id} | Revision: ${document.revision} | Parent: ${document.parentId ?? "-"}`,
    "",
    document.bodyMd.trim().length > 0 ? document.bodyMd.trim() : "(empty document)",
  ];

  return lines.join("\n");
}

function formatPrTable(pullRequests: ReadonlyArray<PullRequest>): string {
  const lines = ["NUMBER\tSTATE\tCI\tREVIEW\tAUTHOR\tTITLE"];

  for (const pullRequest of pullRequests) {
    lines.push(
      `#${pullRequest.githubNumber}\t${pullRequest.state}\t${pullRequest.ciStatus}\t${pullRequest.reviewState}\t${pullRequest.author}\t${pullRequest.title}`,
    );
  }

  return lines.join("\n");
}

function formatPullResult(result: PullResult): string {
  return `Pulled ${result.projectKey}: ${result.issuesWritten} issues, ${result.documentsWritten} documents, ${result.eventsAppended} new events (seq ${result.seq})`;
}

function formatPushResult(result: PushResult): string {
  return `Pushed ${result.projectKey}: ${result.issues.length} issues, ${result.documents.length} documents (seq ${result.seq})`;
}

function runLoginCommand(tokens: ParsedTokens): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const serverUrl = yield* requireOption(tokens, ["--url"], "--url");
    const token = yield* requireOption(tokens, ["--token"], "--token");

    yield* Effect.try({
      try: () => writeUserConfig({ serverUrl, token }),
      catch: (cause) =>
        new ConfigError({
          message: `Cannot write user config: ${String(cause)}`,
        }),
    });

    if (tokens.json) {
      printJson({ serverUrl, tokenSaved: true });

      return;
    }

    printOutput(`Saved credentials for ${serverUrl}`);
  });
}

function runInitCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const key = yield* requireOption(tokens, ["--key"], "--key");
    const name = yield* requireOption(tokens, ["--name"], "--name");
    const repo = getOptionValue(tokens, ["--repo"]);
    const client = yield* loadUserClient();
    const projects = yield* client.listProjects();
    let existing: Project | undefined;

    for (const project of projects) {
      if (project.key.toLowerCase() === key.toLowerCase()) {
        existing = project;
        break;
      }
    }

    const input: CreateProjectInput =
      repo === undefined ? { key, name } : { key, name, githubRepo: repo };

    let project: Project;

    if (existing === undefined) {
      project = yield* client.createProject(input);
    } else {
      project = existing;
    }

    const previous = yield* readLocalConfigEffect(cwd);

    const lastSeq = previous !== null && previous.projectId === project.id ? previous.lastSeq : 0;

    const localConfig: LocalConfig = {
      projectId: project.id,
      projectKey: project.key,
      serverUrl: client.serverUrl,
      lastSeq,
    };

    yield* Effect.try({
      try: () => writeLocalConfig(localConfig, cwd),
      catch: (cause) =>
        new ConfigError({
          message: `Cannot write ${localConfigPath(cwd)}: ${String(cause)}`,
        }),
    });

    if (tokens.json) {
      printJson({ project, configPath: localConfigPath(cwd), lastSeq });

      return;
    }

    printOutput(`Linked project ${project.key} (${project.name}) -> ${localConfigPath(cwd)}`);
  });
}

function runProjectsCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const client = yield* loadTriClient(cwd);
    const projects = yield* client.listProjects();

    if (tokens.json) {
      printJson(projects);

      return;
    }

    printOutput(formatProjectTable(projects));
  });
}

function runListCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const client = yield* loadTriClient(cwd);
    const statusValue = getOptionValue(tokens, ["--status", "-s"]);

    const status =
      statusValue === undefined ? undefined : yield* decodeIssueStatusInput(statusValue, "status");

    const projectRef = getOptionValue(tokens, ["--project"]);
    const projectId = yield* resolveProjectId(client, cwd, projectRef);
    const issues = yield* client.listIssues(projectId, status);

    if (tokens.json) {
      printJson(issues);

      return;
    }

    printOutput(formatIssueTable(issues));
  });
}

function runNewCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const title = yield* requirePositional(tokens, 1, "issue title");
    const priorityValue = getOptionValue(tokens, ["--priority", "-p"]);
    const statusValue = getOptionValue(tokens, ["--status", "-s"]);

    const priority =
      priorityValue === undefined
        ? undefined
        : yield* decodeIssuePriorityInput(priorityValue, "priority");

    const status =
      statusValue === undefined ? undefined : yield* decodeIssueStatusInput(statusValue, "status");

    const config = yield* requireProjectConfig(cwd);
    const client = yield* loadTriClient(cwd);

    interface MutableCreateIssueInput {
      projectId: string;
      title: string;
      priority?: IssuePriority;
      status?: IssueStatus;
      githubSyncEnabled?: boolean;
    }

    const draft: MutableCreateIssueInput = { projectId: config.projectId, title };

    if (priority !== undefined) {
      draft.priority = priority;
    }

    if (status !== undefined) {
      draft.status = status;
    }

    if (tokens.flags.has("--gh-sync")) {
      draft.githubSyncEnabled = true;
    }

    const input: CreateIssueInput = draft;
    const issue = yield* client.createIssue(input);

    if (tokens.json) {
      printJson(issue);

      return;
    }

    printOutput(`Created ${issue.identifier}: ${issue.title}`);
  });
}

function runShowCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const reference = yield* requirePositional(tokens, 1, "issue identifier");
    const client = yield* loadTriClient(cwd);
    const detail = yield* client.getIssue(reference);

    if (tokens.json) {
      printJson(detail);

      return;
    }

    printOutput(formatIssueDetail(detail));
  });
}

function runMoveCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const reference = yield* requirePositional(tokens, 1, "issue identifier");
    const statusValue = yield* requirePositional(tokens, 2, "status");
    const nextStatus = yield* decodeIssueStatusInput(statusValue, "status");
    const client = yield* loadTriClient(cwd);
    const detail = yield* client.getIssue(reference);

    const input: UpdateIssueInput = {
      status: nextStatus,
      revision: detail.issue.revision,
    };

    const updated = yield* client.updateIssue(detail.issue.id, input);

    if (tokens.json) {
      printJson(updated);

      return;
    }

    printOutput(`Moved ${updated.identifier} to ${updated.status}`);
  });
}

function runCommentCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const reference = yield* requirePositional(tokens, 1, "issue identifier");
    const bodyMd = yield* requirePositional(tokens, 2, "comment body");
    const client = yield* loadTriClient(cwd);
    const detail = yield* client.getIssue(reference);
    const comment = yield* client.addComment({ issueId: detail.issue.id, bodyMd });

    if (tokens.json) {
      printJson(comment);

      return;
    }

    printOutput(`Added comment ${comment.id} to ${detail.issue.identifier}`);
  });
}

function runDocsCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const subcommand = yield* requirePositional(
      tokens,
      1,
      "docs subcommand (ls, show, new, upload)",
    );

    const client = yield* loadTriClient(cwd);

    if (subcommand === "ls") {
      const local = yield* readLocalConfigEffect(cwd);
      const documents = yield* client.listDocuments(local?.projectId);

      if (tokens.json) {
        printJson(documents);

        return;
      }

      const lines = ["SLUG\tFORMAT\tREVISION\tTITLE"];

      for (const document of documents) {
        lines.push(`${document.slug}\t${document.format}\t${document.revision}\t${document.title}`);
      }

      printOutput(lines.join("\n"));

      return;
    }

    if (subcommand === "show") {
      const slug = yield* requirePositional(tokens, 2, "document slug");
      const local = yield* readLocalConfigEffect(cwd);
      const document = yield* client.getDocument(slug, local?.projectId);

      if (tokens.json) {
        printJson(document);

        return;
      }

      printOutput(formatDocumentDetail(document));

      return;
    }

    if (subcommand === "new") {
      const title = yield* requirePositional(tokens, 2, "document title");
      const config = yield* requireProjectConfig(cwd);

      const document = yield* client.createDocument({
        projectId: config.projectId,
        title,
      });

      if (tokens.json) {
        printJson(document);

        return;
      }

      printOutput(`Created document ${document.slug} (${document.id})`);

      return;
    }

    if (subcommand === "upload") {
      const filePath = yield* requirePositional(tokens, 2, "file path");
      const projectRef = getOptionValue(tokens, ["--project"]);

      const projectId =
        projectRef !== undefined
          ? yield* resolveProjectId(client, cwd, projectRef)
          : (yield* requireProjectConfig(cwd)).projectId;

      if (projectId === undefined) {
        return yield* new CliUsageError({
          message: "No project configured. Run `tri init` or pass `--project <key>`.",
        });
      }

      const bytes = yield* Effect.try({
        try: () => new Uint8Array(readFileSync(filePath)),
        catch: (cause) =>
          new MirrorError({
            message: `Cannot read file "${filePath}": ${String(cause)}`,
          }),
      });

      const title = getOptionValue(tokens, ["--title"]);
      const slug = getOptionValue(tokens, ["--slug"]);

      const document = yield* client.uploadDocument({
        projectId,
        filename: basename(filePath),
        bytes,
        title,
        slug,
      });

      if (tokens.json) {
        printJson(document);

        return;
      }

      printOutput(`Uploaded ${document.format} document ${document.slug} (${document.id})`);

      return;
    }

    return yield* new CliUsageError({
      message: `Unknown docs subcommand: ${subcommand}. Expected ls, show, new, or upload.`,
    });
  });
}

function runPrsCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const client = yield* loadTriClient(cwd);
    const stateValue = getOptionValue(tokens, ["--state"]);

    const state =
      stateValue === undefined ? "open" : yield* decodePrStateInput(stateValue, "state");

    const local = yield* readLocalConfigEffect(cwd);
    const pullRequests = yield* client.listPrs(local?.projectId, state);

    if (tokens.json) {
      printJson(pullRequests);

      return;
    }

    printOutput(formatPrTable(pullRequests));
  });
}

function runPullCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const result = yield* pullProject(cwd);

    if (tokens.json) {
      printJson(result);

      return;
    }

    printOutput(formatPullResult(result));
  });
}

function runPushCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const force = tokens.flags.has("--force");
    const result = yield* pushProject(force, cwd);
    const conflictsText = formatPushConflicts(result.conflicts);

    if (tokens.json) {
      printJson(result);
    } else {
      printOutput(formatPushResult(result));

      if (conflictsText.length > 0) {
        console.error(conflictsText);
      }
    }

    if (result.conflicts.length > 0) {
      process.exitCode = 1;
    }
  });
}

function runSyncCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const force = tokens.flags.has("--force");
    const pushResult = yield* pushProject(force, cwd);
    const conflictsText = formatPushConflicts(pushResult.conflicts);

    if (pushResult.conflicts.length > 0) {
      if (tokens.json) {
        printJson({ push: pushResult, pull: null });
      } else {
        printOutput(formatPushResult(pushResult));
        console.error(conflictsText);
      }

      process.exitCode = 1;

      return;
    }

    const pullResult = yield* pullProject(cwd);

    if (tokens.json) {
      printJson({ push: pushResult, pull: pullResult });

      return;
    }

    printOutput(formatPushResult(pushResult));
    printOutput(formatPullResult(pullResult));
  });
}

function runMetricsCommand(tokens: ParsedTokens, cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const formatValue = getOptionValue(tokens, ["--format"]);
    let format: MetricsFormat = "table";

    if (formatValue !== undefined) {
      format = yield* parseMetricsFormat(formatValue);
    } else if (tokens.json) {
      format = "json";
    }

    const report = yield* Effect.try({
      try: () => loadLocalMetrics(cwd),
      catch: (cause) =>
        new MirrorError({
          message: `Cannot load local metrics: ${String(cause)}`,
        }),
    });

    printOutput(formatMetrics(report, format));
  });
}

function runMcpCommand(cwd: string): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const client = yield* loadTriClient(cwd);

    return yield* runMcpProxy(client.serverUrl, client.token);
  });
}

export function runCli(
  argv: ReadonlyArray<string>,
  cwd = process.cwd(),
): Effect.Effect<void, CliError> {
  return Effect.gen(function* () {
    const tokens = yield* parseTokens(argv);

    if (tokens.flags.has("--help") || tokens.flags.has("-h") || tokens.positionals.length === 0) {
      printOutput(USAGE);

      return;
    }

    const command = tokens.positionals[0];

    if (command === undefined) {
      printOutput(USAGE);

      return;
    }

    switch (command) {
      case "login":
        return yield* runLoginCommand(tokens);
      case "init":
        return yield* runInitCommand(tokens, cwd);
      case "projects":
        return yield* runProjectsCommand(tokens, cwd);
      case "ls":
        return yield* runListCommand(tokens, cwd);
      case "new":
        return yield* runNewCommand(tokens, cwd);
      case "show":
        return yield* runShowCommand(tokens, cwd);
      case "mv":
        return yield* runMoveCommand(tokens, cwd);
      case "comment":
        return yield* runCommentCommand(tokens, cwd);
      case "docs":
        return yield* runDocsCommand(tokens, cwd);
      case "prs":
        return yield* runPrsCommand(tokens, cwd);
      case "pull":
        return yield* runPullCommand(tokens, cwd);
      case "push":
        return yield* runPushCommand(tokens, cwd);
      case "sync":
        return yield* runSyncCommand(tokens, cwd);
      case "metrics":
        return yield* runMetricsCommand(tokens, cwd);
      case "mcp":
        return yield* runMcpCommand(cwd);
      default:
        return yield* new CliUsageError({
          message: `Unknown command: ${command}\n\n${USAGE}`,
        });
    }
  });
}

function isMainModule(): boolean {
  const scriptPath = process.argv[1];

  if (scriptPath === undefined) {
    return false;
  }

  try {
    return realpathSync(scriptPath) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const program = runCli(process.argv.slice(2)).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        process.exitCode = 1;
        console.error(error.message);
      }),
    ),
  );

  await Effect.runPromise(program).catch((defect) => {
    process.exitCode = 1;
    const message = defect instanceof Error ? defect.message : String(defect);

    console.error(message);
  });
}
