import { Effect, Schema } from "effect";

import {
  CycleStatus,
  DocumentFormat,
  IssuePriority,
  IssueStatus,
  PrState,
  ValidationError,
} from "@triathlon/protocol";

import type { UpdateDocumentInput, UpdateIssueInput } from "@triathlon/protocol";
import type { TriRepoService } from "./repo.ts";

export interface JsonSchemaProperty {
  readonly type: "string" | "number" | "boolean" | "array";
  readonly description: string;
  readonly enum?: ReadonlyArray<string>;
  readonly items?: JsonSchemaProperty;
}

export interface ToolInputSchema {
  readonly type: "object";
  readonly properties: Readonly<Record<string, JsonSchemaProperty>>;
  readonly required?: ReadonlyArray<string>;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolInputSchema;
}

const McpToolArgsSchema = Schema.Struct({
  projectId: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  identifier: Schema.optionalKey(Schema.String),
  issueId: Schema.optionalKey(Schema.String),
  documentId: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  bodyMd: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.Union([IssueStatus, CycleStatus])),
  priority: Schema.optionalKey(IssuePriority),
  labels: Schema.optionalKey(Schema.Array(Schema.String)),
  revision: Schema.optionalKey(Schema.Number),
  author: Schema.optionalKey(Schema.String),
  slug: Schema.optionalKey(Schema.String),
  format: Schema.optionalKey(DocumentFormat),
  parentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubSyncEnabled: Schema.optionalKey(Schema.Boolean),
  state: Schema.optionalKey(PrState),
  query: Schema.optionalKey(Schema.String),
  q: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.Number),
  name: Schema.optionalKey(Schema.String),
  startsAt: Schema.optionalKey(Schema.String),
  endsAt: Schema.optionalKey(Schema.String),
  unreadOnly: Schema.optionalKey(Schema.Boolean),
});

const requireIssueStatus = (
  value: IssueStatus | CycleStatus | undefined,
): Effect.Effect<IssueStatus | undefined, ValidationError> => {
  if (value === undefined) {
    return Effect.succeed(undefined);
  }

  if (value === "upcoming" || value === "active" || value === "completed") {
    return Effect.fail(
      new ValidationError({
        message: `Invalid issue status: ${value}`,
        field: "status",
      }),
    );
  }

  return Effect.succeed(value);
};

const requireCycleStatus = (
  value: IssueStatus | CycleStatus | undefined,
): Effect.Effect<CycleStatus | undefined, ValidationError> => {
  if (value === undefined) {
    return Effect.succeed(undefined);
  }

  if (value === "upcoming" || value === "active" || value === "completed") {
    return Effect.succeed(value);
  }

  return Effect.fail(
    new ValidationError({
      message: `Invalid cycle status: ${value}`,
      field: "status",
    }),
  );
};

export type McpToolArgs = Schema.Schema.Type<typeof McpToolArgsSchema>;

const McpParamsSchema = Schema.Struct({
  protocolVersion: Schema.optionalKey(Schema.String),
  capabilities: Schema.optionalKey(Schema.Struct({})),
  clientInfo: Schema.optionalKey(
    Schema.Struct({
      name: Schema.String,
      version: Schema.String,
    }),
  ),
  name: Schema.optionalKey(Schema.String),
  arguments: Schema.optionalKey(Schema.NullOr(McpToolArgsSchema)),
});

const McpRequestSchema = Schema.Struct({
  jsonrpc: Schema.Literal("2.0"),
  id: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number, Schema.Null])),
  method: Schema.String,
  params: Schema.optionalKey(McpParamsSchema),
});

type McpRequest = Schema.Schema.Type<typeof McpRequestSchema>;

interface ToolContent {
  readonly type: "text";
  readonly text: string;
}

export interface McpToolCallResult {
  readonly content: ToolContent[];
  readonly isError?: boolean;
}

interface McpToolListResult {
  readonly tools: McpToolDefinition[];
}

interface McpInitializeResult {
  readonly protocolVersion: string;
  readonly capabilities: {
    readonly tools: Record<string, never>;
  };
  readonly serverInfo: {
    readonly name: string;
    readonly version: string;
  };
}

type McpResult = McpInitializeResult | McpToolListResult | McpToolCallResult | Record<never, never>;

export const mcpToolDefinitions: McpToolDefinition[] = [
  {
    name: "list_projects",
    description: "List all Triathlon projects.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "list_issues",
    description: "List issues, optionally filtered by projectId and status.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        status: {
          type: "string",
          description: "Issue status filter",
          enum: ["backlog", "todo", "in_progress", "in_review", "done", "canceled"],
        },
      },
    },
  },
  {
    name: "get_issue",
    description: "Get an issue with comments, linked documents, and linked pull requests.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Issue ID or identifier such as TRI-12" },
        identifier: { type: "string", description: "Issue identifier alias for id" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_issue",
    description: "Create a new issue in a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        title: { type: "string", description: "Issue title" },
        bodyMd: { type: "string", description: "Issue body in Markdown" },
        status: {
          type: "string",
          description: "Issue status",
          enum: ["backlog", "todo", "in_progress", "in_review", "done", "canceled"],
        },
        priority: {
          type: "string",
          description: "Issue priority",
          enum: ["urgent", "high", "medium", "low", "none"],
        },
        labels: {
          type: "array",
          description: "Issue labels",
          items: { type: "string", description: "Label name" },
        },
        githubSyncEnabled: { type: "boolean", description: "Sync issue to GitHub" },
      },
      required: ["projectId", "title"],
    },
  },
  {
    name: "update_issue",
    description: "Update an issue's fields or status.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Issue ID or identifier" },
        title: { type: "string", description: "Issue title" },
        bodyMd: { type: "string", description: "Issue body in Markdown" },
        status: {
          type: "string",
          description: "Issue status",
          enum: ["backlog", "todo", "in_progress", "in_review", "done", "canceled"],
        },
        priority: {
          type: "string",
          description: "Issue priority",
          enum: ["urgent", "high", "medium", "low", "none"],
        },
        labels: {
          type: "array",
          description: "Issue labels",
          items: { type: "string", description: "Label name" },
        },
        revision: { type: "number", description: "Expected revision for conflict detection" },
        githubSyncEnabled: { type: "boolean", description: "Sync issue to GitHub" },
      },
      required: ["id"],
    },
  },
  {
    name: "add_comment",
    description: "Add a comment to an issue.",
    inputSchema: {
      type: "object",
      properties: {
        issueId: { type: "string", description: "Issue ID or identifier" },
        id: { type: "string", description: "Issue ID alias" },
        author: { type: "string", description: "Comment author" },
        bodyMd: { type: "string", description: "Comment body in Markdown" },
      },
      required: ["issueId", "bodyMd"],
    },
  },
  {
    name: "list_documents",
    description: "List project documents.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        parentId: { type: "string", description: "Parent document ID" },
      },
    },
  },
  {
    name: "get_document",
    description: "Get a document with its linked issue IDs.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Document ID" },
        slug: { type: "string", description: "Document slug alias for id" },
        projectId: { type: "string", description: "Project ID or key" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_document",
    description: "Create a project document.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        title: { type: "string", description: "Document title" },
        bodyMd: { type: "string", description: "Document body in Markdown or inline HTML" },
        format: {
          type: "string",
          description: "Document format (markdown, html, mhtml)",
          enum: ["markdown", "html", "mhtml"],
        },
        slug: { type: "string", description: "Document slug" },
        parentId: { type: "string", description: "Parent document ID" },
      },
      required: ["projectId", "title"],
    },
  },
  {
    name: "update_document",
    description: "Update a document.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Document ID" },
        title: { type: "string", description: "Document title" },
        bodyMd: { type: "string", description: "Document body in Markdown or inline HTML" },
        format: {
          type: "string",
          description: "Document format (markdown, html, mhtml)",
          enum: ["markdown", "html", "mhtml"],
        },
        slug: { type: "string", description: "Document slug" },
        parentId: { type: "string", description: "Parent document ID" },
        revision: { type: "number", description: "Expected revision for conflict detection" },
      },
      required: ["id"],
    },
  },
  {
    name: "link_document_issue",
    description: "Link a document to an issue.",
    inputSchema: {
      type: "object",
      properties: {
        documentId: { type: "string", description: "Document ID" },
        issueId: { type: "string", description: "Issue ID or identifier" },
      },
      required: ["documentId", "issueId"],
    },
  },
  {
    name: "list_prs",
    description: "List pull requests, optionally filtered by project and state.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        state: {
          type: "string",
          description: "Pull request state filter",
          enum: ["open", "closed", "merged"],
        },
      },
    },
  },
  {
    name: "get_pr",
    description: "Get a pull request by ID or GitHub number.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Pull request ID or GitHub number" },
        projectId: { type: "string", description: "Project ID or key" },
      },
      required: ["id"],
    },
  },
  {
    name: "search_workspace",
    description: "Full-text search issues, comments, documents, and pull requests.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        projectId: { type: "string", description: "Project ID or key" },
        limit: { type: "number", description: "Maximum number of hits" },
      },
      required: ["query"],
    },
  },
  {
    name: "list_cycles",
    description: "List cycles/sprints, optionally filtered by projectId.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
      },
    },
  },
  {
    name: "create_cycle",
    description: "Create a new cycle in a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        name: { type: "string", description: "Cycle name" },
        startsAt: { type: "string", description: "Cycle start date (ISO 8601)" },
        endsAt: { type: "string", description: "Cycle end date (ISO 8601)" },
        status: {
          type: "string",
          description: "Cycle status",
          enum: ["upcoming", "active", "completed"],
        },
      },
      required: ["projectId", "name", "startsAt", "endsAt"],
    },
  },
  {
    name: "list_inbox",
    description: "List inbox notifications, optionally filtered by project and unread state.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project ID or key" },
        unreadOnly: { type: "boolean", description: "Return only unread items" },
      },
    },
  },
  {
    name: "mark_inbox_read",
    description: "Mark an inbox notification as read.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Inbox item ID" },
      },
      required: ["id"],
    },
  },
];

const toolNames = new Set<string>();

for (const tool of mcpToolDefinitions) {
  toolNames.add(tool.name);
}

const requireArg = (
  value: string | undefined,
  field: string,
): Effect.Effect<string, ValidationError> => {
  if (value === undefined || value.trim().length === 0) {
    return Effect.fail(
      new ValidationError({
        message: `Missing required argument: ${field}`,
        field,
      }),
    );
  }

  return Effect.succeed(value.trim());
};

const executeTool = (name: string, args: McpToolArgs, repo: TriRepoService, actor: string) =>
  Effect.gen(function* () {
    switch (name) {
      case "list_projects":
        return yield* repo.listProjects();
      case "list_issues": {
        const status = yield* requireIssueStatus(args.status);

        return yield* repo.listIssues({
          projectId: args.projectId,
          status,
        });
      }

      case "get_issue": {
        const id = yield* requireArg(args.id ?? args.identifier, "id");

        return yield* repo.getIssue(id);
      }

      case "create_issue": {
        const projectId = yield* requireArg(args.projectId, "projectId");
        const title = yield* requireArg(args.title, "title");
        const status = yield* requireIssueStatus(args.status);

        const result = yield* repo.createIssue(
          {
            projectId,
            title,
            bodyMd: args.bodyMd ?? "",
            status,
            priority: args.priority,
            labels: args.labels,
            githubSyncEnabled: args.githubSyncEnabled,
          },
          actor,
        );

        return result.value;
      }

      case "update_issue": {
        const id = yield* requireArg(args.id ?? args.identifier, "id");
        const status = yield* requireIssueStatus(args.status);

        const patch: UpdateIssueInput = {
          title: args.title,
          bodyMd: args.bodyMd,
          status,
          priority: args.priority,
          labels: args.labels,
          githubSyncEnabled: args.githubSyncEnabled,
          revision: args.revision,
        };

        const result = yield* repo.updateIssue(id, patch, actor);

        return result.value;
      }

      case "add_comment": {
        const issueId = yield* requireArg(args.issueId ?? args.id, "issueId");
        const bodyMd = yield* requireArg(args.bodyMd, "bodyMd");

        const result = yield* repo.addComment(
          {
            issueId,
            author: args.author,
            bodyMd,
          },
          actor,
        );

        return result.value;
      }

      case "list_documents":
        return yield* repo.listDocuments({
          projectId: args.projectId,
          parentId: args.parentId,
        });
      case "get_document": {
        const id = yield* requireArg(args.id ?? args.slug, "id");
        const result = yield* repo.getDocument(id, args.projectId);

        return { ...result.document, linkedIssueIds: result.linkedIssueIds };
      }

      case "create_document": {
        const projectId = yield* requireArg(args.projectId, "projectId");
        const title = yield* requireArg(args.title, "title");

        const result = yield* repo.createDocument(
          {
            projectId,
            title,
            bodyMd: args.bodyMd ?? "",
            format: args.format,
            slug: args.slug,
            parentId: args.parentId,
          },
          actor,
        );

        return result.value;
      }

      case "update_document": {
        const id = yield* requireArg(args.id, "id");

        const patch: UpdateDocumentInput = {
          parentId: args.parentId,
          slug: args.slug,
          title: args.title,
          bodyMd: args.bodyMd,
          revision: args.revision,
        };

        const result = yield* repo.updateDocument(id, patch, actor);

        return result.value;
      }

      case "link_document_issue": {
        const documentId = yield* requireArg(args.documentId, "documentId");
        const issueId = yield* requireArg(args.issueId, "issueId");
        const result = yield* repo.linkDocumentIssue({ documentId, issueId }, actor);

        return result.value;
      }

      case "list_prs":
        return yield* repo.listPullRequests({
          projectId: args.projectId,
          state: args.state,
        });
      case "get_pr": {
        const id = yield* requireArg(args.id, "id");

        return yield* repo.getPullRequest(id, args.projectId);
      }

      case "search_workspace": {
        const query = yield* requireArg(args.query ?? args.q, "query");

        return yield* repo.searchWorkspace(query, args.projectId, args.limit);
      }

      case "list_cycles":
        return yield* repo.listCycles({ projectId: args.projectId });

      case "create_cycle": {
        const projectId = yield* requireArg(args.projectId, "projectId");
        const name = yield* requireArg(args.name, "name");
        const startsAt = yield* requireArg(args.startsAt, "startsAt");
        const endsAt = yield* requireArg(args.endsAt, "endsAt");
        const status = yield* requireCycleStatus(args.status);

        const result = yield* repo.createCycle(
          { projectId, name, startsAt, endsAt, status },
          actor,
        );

        return result.value;
      }

      case "list_inbox":
        return yield* repo.listInbox({
          projectId: args.projectId,
          unreadOnly: args.unreadOnly,
        });

      case "mark_inbox_read": {
        const id = yield* requireArg(args.id, "id");
        const result = yield* repo.markInboxRead(id, actor);

        return result.value;
      }

      default:
        return yield* new ValidationError({ message: `Unknown tool: ${name}` });
    }
  });

const callTool = async (
  name: string,
  args: McpToolArgs,
  repo: TriRepoService,
  actor: string,
): Promise<McpToolCallResult> => {
  try {
    const value = await Effect.runPromise(executeTool(name, args, repo, actor));

    return {
      content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { error: error instanceof Error ? error.message : "Tool execution failed" },
            null,
            2,
          ),
        },
      ],
    };
  }
};

const jsonHeaders = { "content-type": "application/json; charset=utf-8" };

const jsonSuccess = (id: string | number | null, result: McpResult): Response =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers: jsonHeaders,
  });

const jsonError = (id: string | number | null, code: number, message: string): Response =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    status: 200,
    headers: jsonHeaders,
  });

const decodeMcpRequest = (text: string): McpRequest | null => {
  try {
    return Schema.decodeUnknownSync(McpRequestSchema)(JSON.parse(text));
  } catch {
    return null;
  }
};

export const handleMcpRequest = async (
  request: Request,
  repo: TriRepoService,
  actor: string,
): Promise<Response> => {
  if (request.method === "DELETE") {
    return new Response(null, { status: 204 });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...jsonHeaders, Allow: "POST, DELETE" },
    });
  }

  const text = await request.text();
  const message = decodeMcpRequest(text);

  if (message === null) {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      }),
      { status: 400, headers: jsonHeaders },
    );
  }

  const requestId = message.id === undefined ? null : message.id;

  if (message.id === undefined) {
    return new Response(null, { status: 202 });
  }

  if (message.method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }

  if (message.method === "initialize") {
    const protocolVersion = message.params?.protocolVersion ?? "2025-03-26";

    return jsonSuccess(requestId, {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "triathlon", version: "4.0.0" },
    });
  }

  if (message.method === "ping") {
    return jsonSuccess(requestId, {});
  }

  if (message.method === "tools/list") {
    return jsonSuccess(requestId, { tools: mcpToolDefinitions });
  }

  if (message.method === "tools/call") {
    const toolName = message.params?.name;

    if (toolName === undefined || toolName.length === 0) {
      return jsonError(requestId, -32602, "Missing tool name");
    }

    if (!toolNames.has(toolName)) {
      return jsonError(requestId, -32602, `Unknown tool: ${toolName}`);
    }

    const args: McpToolArgs = message.params?.arguments ?? {};
    const result = await callTool(toolName, args, repo, actor);

    return jsonSuccess(requestId, result);
  }

  return jsonError(requestId, -32601, `Method not found: ${message.method}`);
};
