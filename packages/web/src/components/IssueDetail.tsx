import {
  CircleDot,
  ExternalLink,
  FileText,
  GitPullRequest,
  Link2,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type {
  Document,
  Issue,
  IssueDetailResponse,
  IssueRelation,
  Project,
  PullRequest,
} from "@triathlon/protocol";
import * as api from "../lib/api";
import { useImagePasteDrop } from "../lib/attachments";
import { formatDateTime, formatRelativeTime, initials } from "../lib/format";
import {
  addIssueComment,
  createIssue,
  createIssueRelation,
  deleteIssue,
  deleteRelation,
  getState,
  linkDocumentIssue,
  unlinkDocumentIssue,
  updateIssue,
  useAppState,
} from "../lib/store";
import { Markdown } from "./Markdown";
import {
  CiBadge,
  GitHubIcon,
  ISSUE_PRIORITY_ORDER,
  ISSUE_STATUS_ORDER,
  issuePriorityLabel,
  issueStatusLabel,
  parseIssuePriority,
  parseIssueStatus,
  PrStateBadge,
  Spinner,
  StatusIcon,
} from "./ui";

interface IssueDetailProps {
  issueId: string;
  onClose: () => void;
  onOpenPr: (prId: string) => void;
  onOpenDocument: (docId: string) => void;
  onOpenIssue: (issueId: string) => void;
}

type RelationDirection = "relates_to" | "blocks" | "blocked_by";

function parseRelationDirection(value: string): RelationDirection {
  if (value === "blocks" || value === "blocked_by") return value;

  return "relates_to";
}

function relationLabel(relation: IssueRelation, issueId: string): string {
  if (relation.kind === "relates_to") return "Relates to";

  if (relation.sourceIssueId === issueId) return "Blocks";

  return "Blocked by";
}

function githubIssueLink(project: Project | null, issue: Issue | null): string | null {
  if (project === null || issue === null) return null;

  if (project.githubRepo === null || issue.githubIssueNumber === null) return null;

  return `https://github.com/${project.githubRepo}/issues/${issue.githubIssueNumber}`;
}

export function IssueDetail({
  issueId,
  onClose,
  onOpenPr,
  onOpenDocument,
  onOpenIssue,
}: IssueDetailProps) {
  const state = useAppState();
  const storeIssue = state.issues.find((item) => item.id === issueId);
  const [detail, setDetail] = useState<IssueDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState(storeIssue?.title ?? "");
  const [bodyEditing, setBodyEditing] = useState(false);
  const [bodyDraft, setBodyDraft] = useState(storeIssue?.bodyMd ?? "");
  const [bodyAttachmentError, setBodyAttachmentError] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [docToLink, setDocToLink] = useState("");
  const [subIssueTitle, setSubIssueTitle] = useState("");
  const [relationTargetId, setRelationTargetId] = useState("");
  const [relationDirection, setRelationDirection] = useState<RelationDirection>("relates_to");
  const bodyImagePasteDrop = useImagePasteDrop(bodyDraft, setBodyDraft, setBodyAttachmentError);
  const commentImagePasteDrop = useImagePasteDrop(commentBody, setCommentBody, setCommentError);

  const issue = storeIssue ?? detail?.issue ?? null;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);

      try {
        const response = await api.getIssueDetail(issueId);

        if (!cancelled) {
          setDetail(response);
          setLoadError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [issueId, state.seq]);

  useEffect(() => {
    if (storeIssue !== undefined) setTitleDraft(storeIssue.title);
  }, [issueId, storeIssue?.title]);

  const linkedDocs = useMemo(() => {
    if (state.lastSyncedAt === null) return [...(detail?.linkedDocuments ?? [])];

    const linkedIds = new Set<string>();

    for (const link of state.documentLinks) {
      if (link.issueId === issueId) linkedIds.add(link.documentId);
    }

    const documents: Document[] = [];

    for (const document of state.documents) {
      if (linkedIds.has(document.id)) documents.push(document);
    }

    return documents;
  }, [state.lastSyncedAt, state.documentLinks, state.documents, issueId, detail?.linkedDocuments]);

  const linkedPrs = useMemo(() => {
    const map = new Map<string, PullRequest>();

    for (const pullRequest of detail?.linkedPullRequests ?? []) {
      map.set(pullRequest.id, pullRequest);
    }

    for (const pullRequest of state.pullRequests) {
      if (pullRequest.linkedIssueIds.includes(issueId)) {
        map.set(pullRequest.id, pullRequest);
      }
    }

    return [...map.values()];
  }, [state.pullRequests, issueId, detail?.linkedPullRequests]);

  const comments = useMemo(() => {
    const list = detail?.comments ?? [];

    return [...list].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }, [detail?.comments]);

  const project =
    issue === null ? null : (state.projects.find((item) => item.id === issue.projectId) ?? null);

  const githubUrl = githubIssueLink(project, issue);

  const linkableDocs =
    issue === null
      ? []
      : state.documents.filter(
          (document) =>
            document.projectId === issue.projectId &&
            !linkedDocs.some((linked) => linked.id === document.id),
        );

  async function commitTitle() {
    if (issue === null) return;

    const nextTitle = titleDraft.trim();

    if (nextTitle.length === 0) {
      setTitleDraft(issue.title);

      return;
    }

    if (nextTitle === issue.title) return;

    const updated = await updateIssue(issue.id, { title: nextTitle });

    if (updated === null) setTitleDraft(issue.title);
  }

  function addLabel() {
    if (issue === null) return;

    const label = labelDraft.trim();

    if (label.length === 0) return;

    setLabelDraft("");

    if (issue.labels.includes(label)) return;

    void updateIssue(issue.id, { labels: [...issue.labels, label] });
  }

  async function saveBody() {
    if (issue === null) return;

    const updated = await updateIssue(issue.id, { bodyMd: bodyDraft });

    if (updated !== null) setBodyEditing(false);
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = commentBody.trim();

    if (body.length === 0 || commentSubmitting) return;

    setCommentSubmitting(true);
    setCommentError(null);
    const created = await addIssueComment(issueId, body);
    setCommentSubmitting(false);

    if (created === null) {
      setCommentError(getState().error ?? "Failed to add comment.");

      return;
    }

    setCommentBody("");
    setDetail((previous) => {
      if (previous === null) return previous;

      return { ...previous, comments: [...previous.comments, created] };
    });
  }

  async function handleLinkDocument() {
    if (docToLink.length === 0) return;

    const linked = await linkDocumentIssue(docToLink, issueId);

    if (linked) setDocToLink("");
  }

  function handleUnlinkDocument(documentId: string) {
    void unlinkDocumentIssue(documentId, issueId);
    setDetail((previous) => {
      if (previous === null) return previous;

      return {
        ...previous,
        linkedDocuments: previous.linkedDocuments.filter((document) => document.id !== documentId),
      };
    });
  }

  async function handleDelete() {
    if (issue === null) return;

    const confirmed = window.confirm(`Delete ${issue.identifier}? This cannot be undone.`);

    if (!confirmed) return;

    const deleted = await deleteIssue(issueId);

    if (deleted) onClose();
  }

  async function addSubIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (issue === null) return;

    const title = subIssueTitle.trim();

    if (title.length === 0) return;

    const created = await createIssue({ projectId: issue.projectId, parentId: issue.id, title });

    if (created !== null) setSubIssueTitle("");
  }

  async function handleAddRelation() {
    if (issue === null || relationTargetId.length === 0) return;

    if (relationDirection === "blocked_by") {
      const created = await createIssueRelation(relationTargetId, issue.id, "blocks");

      if (created !== null) setRelationTargetId("");

      return;
    }

    const kind = relationDirection === "blocks" ? "blocks" : "relates_to";
    const created = await createIssueRelation(issue.id, relationTargetId, kind);

    if (created !== null) setRelationTargetId("");
  }

  if (issue === null) {
    return (
      <div className="flex h-full flex-col bg-app">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-3">
          <span className="text-xs text-dim">Issue</span>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-icon"
            aria-label="Close issue detail"
          >
            <X size={15} />
          </button>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-muted">
          {loading && <Spinner size={16} />}
          <span>{loading ? "Loading issue…" : (loadError ?? "Issue not found.")}</span>
        </div>
      </div>
    );
  }

  const projectCycles = state.cycles.filter((cycle) => cycle.projectId === issue.projectId);

  projectCycles.sort((left, right) => right.startsAt.localeCompare(left.startsAt));

  const parentCandidates = state.issues.filter(
    (candidate) => candidate.projectId === issue.projectId && candidate.id !== issue.id,
  );

  parentCandidates.sort((left, right) => left.identifier.localeCompare(right.identifier));

  const childIssues = state.issues.filter((candidate) => candidate.parentId === issue.id);

  childIssues.sort((left, right) => left.identifier.localeCompare(right.identifier));

  let childDone = 0;

  for (const child of childIssues) {
    if (child.status === "done") childDone += 1;
  }

  const issueRelations = state.relations.filter(
    (relation) => relation.sourceIssueId === issue.id || relation.targetIssueId === issue.id,
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-app">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <StatusIcon status={issue.status} size={14} />
        <span className="font-mono text-[11px] text-dim">{issue.identifier}</span>
        <span className="text-[11px] text-muted">{issueStatusLabel(issue.status)}</span>
        <div className="flex-1" />
        {loading && <Spinner size={13} className="text-dim" />}
        <button
          type="button"
          onClick={onClose}
          className="btn btn-ghost btn-icon"
          aria-label="Close issue detail"
          title="Close (Esc)"
        >
          <X size={15} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loadError !== null && (
          <div className="mx-4 mt-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
            {loadError}
          </div>
        )}

        <div className="flex flex-col gap-6 p-4">
          <div>
            <input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => void commitTitle()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              aria-label="Issue title"
              className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-[17px] font-semibold leading-snug tracking-tight text-fg outline-none transition-colors hover:border-line focus:border-accent focus:bg-input"
            />

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="field-label" htmlFor="issue-detail-status">
                  Status
                </label>
                <select
                  id="issue-detail-status"
                  className="field"
                  value={issue.status}
                  onChange={(event) => {
                    const next = parseIssueStatus(event.target.value);

                    if (next !== null) void updateIssue(issue.id, { status: next });
                  }}
                >
                  {ISSUE_STATUS_ORDER.map((option) => (
                    <option key={option} value={option}>
                      {issueStatusLabel(option)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="issue-detail-priority">
                  Priority
                </label>
                <select
                  id="issue-detail-priority"
                  className="field"
                  value={issue.priority}
                  onChange={(event) => {
                    const next = parseIssuePriority(event.target.value);

                    if (next !== null) void updateIssue(issue.id, { priority: next });
                  }}
                >
                  {ISSUE_PRIORITY_ORDER.map((option) => (
                    <option key={option} value={option}>
                      {issuePriorityLabel(option)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="field-label" htmlFor="issue-detail-cycle">
                  Cycle
                </label>
                <select
                  id="issue-detail-cycle"
                  className="field"
                  value={issue.cycleId ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;

                    void updateIssue(issue.id, { cycleId: value === "" ? null : value });
                  }}
                >
                  <option value="">None</option>
                  {projectCycles.map((cycle) => (
                    <option key={cycle.id} value={cycle.id}>
                      {cycle.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="issue-detail-parent">
                  Parent issue
                </label>
                <select
                  id="issue-detail-parent"
                  className="field"
                  value={issue.parentId ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;

                    void updateIssue(issue.id, { parentId: value === "" ? null : value });
                  }}
                >
                  <option value="">None</option>
                  {parentCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.identifier} · {candidate.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-panel px-3 py-2.5">
              <div className="flex items-center gap-2">
                <GitHubIcon size={14} className="text-muted" />
                <span className="text-[11.5px] font-medium text-fg">GitHub issue sync</span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={issue.githubSyncEnabled}
                aria-label="Toggle GitHub issue sync"
                onClick={() =>
                  void updateIssue(issue.id, {
                    githubSyncEnabled: !issue.githubSyncEnabled,
                  })
                }
                className={`relative h-5 w-9 rounded-full transition-colors ${
                  issue.githubSyncEnabled ? "bg-accent" : "bg-line-strong"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    issue.githubSyncEnabled ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </button>

              {issue.githubIssueNumber !== null ? (
                githubUrl !== null ? (
                  <a
                    href={githubUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                  >
                    #{issue.githubIssueNumber}
                    <ExternalLink size={11} />
                  </a>
                ) : (
                  <span className="ml-auto font-mono text-[11px] text-muted">
                    #{issue.githubIssueNumber}
                  </span>
                )
              ) : (
                <span className="ml-auto text-[11px] text-dim">
                  {issue.githubSyncEnabled ? "Sync pending" : "Not synced"}
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {issue.labels.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2 py-0.5 text-[11px] text-muted"
                >
                  {label}
                  <button
                    type="button"
                    onClick={() => {
                      void updateIssue(issue.id, {
                        labels: issue.labels.filter((item) => item !== label),
                      });
                    }}
                    className="rounded-full text-dim hover:text-fg"
                    aria-label={`Remove label ${label}`}
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}

              <form
                className="inline-flex"
                onSubmit={(event) => {
                  event.preventDefault();
                  addLabel();
                }}
              >
                <input
                  value={labelDraft}
                  onChange={(event) => setLabelDraft(event.target.value)}
                  placeholder="Add label + Enter"
                  aria-label="Add label"
                  className="h-6 w-32 rounded-md border border-transparent bg-transparent px-1.5 text-[11px] text-fg outline-none placeholder:text-dim hover:border-line focus:border-accent focus:bg-input"
                />
              </form>
            </div>
          </div>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-dim">
                Description
              </h3>
              {bodyEditing ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-ghost h-6 px-2 text-[11px]"
                    onClick={() => setBodyEditing(false)}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary h-6 px-2 text-[11px]"
                    onClick={() => void saveBody()}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost h-6 px-2 text-[11px]"
                  onClick={() => {
                    setBodyDraft(issue.bodyMd);
                    setBodyEditing(true);
                  }}
                >
                  <Pencil size={11} />
                  Edit
                </button>
              )}
            </div>

            {bodyEditing ? (
              <div className="flex flex-col gap-1.5">
                <textarea
                  value={bodyDraft}
                  onChange={(event) => setBodyDraft(event.target.value)}
                  onPaste={bodyImagePasteDrop.onPaste}
                  onDragOver={bodyImagePasteDrop.onDragOver}
                  onDrop={bodyImagePasteDrop.onDrop}
                  rows={10}
                  placeholder="Write in Markdown…"
                  className="field font-mono text-[12px]"
                />
                {bodyAttachmentError !== null && (
                  <p className="text-[11px] text-danger">{bodyAttachmentError}</p>
                )}
              </div>
            ) : issue.bodyMd.trim().length > 0 ? (
              <div className="rounded-lg border border-line bg-panel px-3.5 py-3">
                <Markdown>{issue.bodyMd}</Markdown>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-line px-3.5 py-3 text-xs text-dim">
                No description yet. Click Edit to add Markdown.
              </p>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
                <CircleDot size={12} />
                Sub-issues
                {childIssues.length > 0 && (
                  <span className="rounded-full bg-elevated px-1.5 text-[10px] font-medium text-muted tabular-nums">
                    {childDone}/{childIssues.length}
                  </span>
                )}
              </h3>
            </div>

            {childIssues.length === 0 ? (
              <p className="text-xs text-dim">No sub-issues yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {childIssues.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => onOpenIssue(child.id)}
                    className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-left text-xs transition-colors hover:bg-hover"
                  >
                    <StatusIcon status={child.status} size={13} />
                    <span className="font-mono text-[11px] text-dim">{child.identifier}</span>
                    <span className="min-w-0 flex-1 truncate font-medium text-fg">
                      {child.title}
                    </span>
                    <span className="shrink-0 text-[10.5px] text-dim">
                      {issueStatusLabel(child.status)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(event) => void addSubIssue(event)}
              className="mt-2 flex items-center gap-1.5"
            >
              <input
                value={subIssueTitle}
                onChange={(event) => setSubIssueTitle(event.target.value)}
                placeholder="+ Add sub-issue"
                aria-label="Add sub-issue title"
                className="field h-7 text-[11.5px]"
              />
              <button
                type="submit"
                className="btn btn-secondary h-7 px-2 text-[11px]"
                disabled={subIssueTitle.trim().length === 0}
              >
                <Plus size={12} />
                Add
              </button>
            </form>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
                <Link2 size={12} />
                Relations
                {issueRelations.length > 0 && (
                  <span className="text-dim">({issueRelations.length})</span>
                )}
              </h3>
            </div>

            {issueRelations.length === 0 ? (
              <p className="text-xs text-dim">No relations yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {issueRelations.map((relation) => {
                  const otherId =
                    relation.sourceIssueId === issue.id
                      ? relation.targetIssueId
                      : relation.sourceIssueId;

                  const other = state.issues.find((candidate) => candidate.id === otherId);

                  return (
                    <div
                      key={relation.id}
                      className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-xs"
                    >
                      <span className="shrink-0 rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {relationLabel(relation, issue.id)}
                      </span>
                      {other !== undefined ? (
                        <button
                          type="button"
                          onClick={() => onOpenIssue(other.id)}
                          className="min-w-0 flex-1 truncate text-left text-[12px] font-medium text-fg hover:text-accent"
                        >
                          <span className="mr-1.5 font-mono text-[10.5px] text-dim">
                            {other.identifier}
                          </span>
                          {other.title}
                        </button>
                      ) : (
                        <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-dim">
                          {otherId}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteRelation(relation.id)}
                        className="btn btn-ghost btn-icon h-6 w-6"
                        aria-label="Remove relation"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {parentCandidates.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <select
                  value={relationDirection}
                  onChange={(event) =>
                    setRelationDirection(parseRelationDirection(event.target.value))
                  }
                  className="field h-7 w-[116px] text-[11px]"
                  aria-label="Relation type"
                >
                  <option value="relates_to">Relates to</option>
                  <option value="blocks">Blocks</option>
                  <option value="blocked_by">Blocked by</option>
                </select>
                <select
                  value={relationTargetId}
                  onChange={(event) => setRelationTargetId(event.target.value)}
                  className="field h-7 min-w-[140px] flex-1 text-[11px]"
                  aria-label="Choose issue to relate"
                >
                  <option value="">Select issue…</option>
                  {parentCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.identifier} · {candidate.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary h-7 px-2 text-[11px]"
                  disabled={relationTargetId.length === 0}
                  onClick={() => void handleAddRelation()}
                >
                  <Plus size={12} />
                  Add
                </button>
              </div>
            )}
          </section>

          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
              <GitPullRequest size={12} />
              Linked pull requests
              {linkedPrs.length > 0 && <span className="text-dim">({linkedPrs.length})</span>}
            </h3>

            {linkedPrs.length === 0 ? (
              <p className="text-xs text-dim">No pull requests linked to this issue yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {linkedPrs.map((pullRequest) => (
                  <button
                    key={pullRequest.id}
                    type="button"
                    onClick={() => onOpenPr(pullRequest.id)}
                    className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-left text-xs transition-colors hover:bg-hover"
                  >
                    <PrStateBadge state={pullRequest.state} />
                    <span className="font-mono text-[11px] text-dim">
                      #{pullRequest.githubNumber}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium text-fg">
                      {pullRequest.title}
                    </span>
                    <CiBadge status={pullRequest.ciStatus} />
                    <ExternalLink size={12} className="shrink-0 text-dim" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
                <Link2 size={12} />
                Linked documents
              </h3>

              {linkableDocs.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={docToLink}
                    onChange={(event) => setDocToLink(event.target.value)}
                    className="field h-7 w-40 text-[11px]"
                    aria-label="Choose document to link"
                  >
                    <option value="">Select document…</option>
                    {linkableDocs.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary h-7 px-2 text-[11px]"
                    disabled={docToLink.length === 0}
                    onClick={() => void handleLinkDocument()}
                  >
                    Link
                  </button>
                </div>
              )}
            </div>

            {linkedDocs.length === 0 ? (
              <p className="text-xs text-dim">No documents linked yet.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {linkedDocs.map((document) => (
                  <div
                    key={document.id}
                    className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-xs"
                  >
                    <FileText size={13} className="shrink-0 text-dim" />
                    <button
                      type="button"
                      onClick={() => onOpenDocument(document.id)}
                      className="min-w-0 flex-1 truncate text-left font-medium text-fg hover:text-accent"
                    >
                      {document.title}
                    </button>
                    <span className="font-mono text-[10.5px] text-dim">/{document.slug}</span>
                    <button
                      type="button"
                      onClick={() => handleUnlinkDocument(document.id)}
                      className="btn btn-ghost btn-icon h-6 w-6"
                      aria-label={`Unlink ${document.title}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
              <MessageSquare size={12} />
              Comments ({comments.length})
            </h3>

            <div className="flex flex-col gap-2.5">
              {comments.length === 0 ? (
                <p className="text-xs text-dim">No comments yet. Start the thread below.</p>
              ) : (
                comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="rounded-lg border border-line bg-panel px-3 py-2.5"
                  >
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-elevated text-[9px] font-semibold text-muted">
                        {initials(comment.author)}
                      </span>
                      <span className="text-[11.5px] font-medium text-fg">{comment.author}</span>
                      <span
                        className="text-[10.5px] text-dim"
                        title={formatDateTime(comment.createdAt)}
                      >
                        {formatRelativeTime(comment.createdAt)}
                      </span>
                    </div>
                    <Markdown className="text-[12px]">{comment.bodyMd}</Markdown>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(event) => void submitComment(event)}
              className="mt-3 flex flex-col gap-2"
            >
              <textarea
                value={commentBody}
                onChange={(event) => setCommentBody(event.target.value)}
                onPaste={commentImagePasteDrop.onPaste}
                onDragOver={commentImagePasteDrop.onDragOver}
                onDrop={commentImagePasteDrop.onDrop}
                rows={3}
                placeholder="Write a comment in Markdown…"
                className="field"
              />
              {commentError !== null && <p className="text-[11px] text-danger">{commentError}</p>}
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={commentSubmitting || commentBody.trim().length === 0}
                >
                  {commentSubmitting ? <Spinner size={13} /> : <Send size={13} />}
                  Comment
                </button>
              </div>
            </form>
          </section>

          <div className="flex justify-end border-t border-line pt-4">
            <button type="button" className="btn btn-danger" onClick={() => void handleDelete()}>
              <Trash2 size={13} />
              Delete issue
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
