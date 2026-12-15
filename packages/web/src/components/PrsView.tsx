import {
  ArrowLeft,
  ChevronDown,
  CircleCheck,
  CircleX,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestDraft,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Repeat,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Issue,
  PrCheckRun,
  PrDetailResponse,
  PrState,
  PullRequest,
  SubmitPrReviewInput,
} from "@triathlon/protocol";
import * as api from "../lib/api";
import type { MergeMethod } from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import {
  getState,
  mergePr,
  rebasePr,
  rerunPrChecks,
  submitPrReview,
  useAppState,
} from "../lib/store";
import { Markdown } from "./Markdown";
import { PrDiffViewer } from "./PrDiffViewer";
import type { DraftLineComment } from "./PrDiffViewer";
import { CiBadge, PrStateBadge, ReviewBadge, Spinner } from "./ui";

interface PrsViewProps {
  activeProjectId: string | null;
  selectedPrId: string | null;
  onSelectPr: (prId: string | null) => void;
  onOpenIssue: (issueId: string) => void;
}

interface DraftReviewComment {
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  body: string;
}

interface MergeOption {
  method: MergeMethod;
  label: string;
  description: string;
}

const MERGE_OPTIONS: MergeOption[] = [
  {
    method: "squash",
    label: "Squash and merge",
    description: "Combine commits into one on the base branch",
  },
  {
    method: "merge",
    label: "Create a merge commit",
    description: "Preserve all commits with a merge commit",
  },
  {
    method: "rebase",
    label: "Rebase and merge",
    description: "Replay commits onto the base branch",
  },
];

let draftCounter = 0;

function nextDraftId(): string {
  draftCounter += 1;

  return `draft-${draftCounter}`;
}

function prTabLabel(state: PrState): string {
  switch (state) {
    case "open":
      return "Open";
    case "merged":
      return "Merged";
    case "closed":
      return "Closed";
    default:
      return state;
  }
}

interface PrListRowProps {
  pullRequest: PullRequest;
  linkedIssues: Issue[];
  onSelect: (prId: string) => void;
}

function PrListRow({ pullRequest, linkedIssues, onSelect }: PrListRowProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(pullRequest.id)}
      className="flex w-full items-start gap-3 rounded-lg border border-line bg-panel px-3.5 py-3 text-left transition-colors hover:bg-hover"
    >
      <span className="mt-0.5 shrink-0">
        {pullRequest.state === "open" && <GitPullRequest size={16} className="text-success" />}
        {pullRequest.state === "merged" && <GitMerge size={16} className="text-accent" />}
        {pullRequest.state === "closed" && <CircleX size={16} className="text-danger" />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] text-dim">#{pullRequest.githubNumber}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
            {pullRequest.title}
          </span>
          {pullRequest.draft && (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-muted">
              <GitPullRequestDraft size={10} />
              Draft
            </span>
          )}
          <ReviewBadge state={pullRequest.reviewState} />
          <CiBadge status={pullRequest.ciStatus} />
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-dim">
          <span>{pullRequest.author}</span>
          <span className="font-mono">
            {pullRequest.headRef} → {pullRequest.baseRef}
          </span>
          {linkedIssues.length > 0 && (
            <span className="flex flex-wrap items-center gap-1">
              {linkedIssues.map((issue) => (
                <span
                  key={issue.id}
                  className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted"
                >
                  {issue.identifier}
                </span>
              ))}
            </span>
          )}
          <span className="ml-auto tabular-nums">{formatRelativeTime(pullRequest.updatedAt)}</span>
        </div>
      </div>
    </button>
  );
}

interface PrListViewProps {
  activeProjectId: string | null;
  onSelectPr: (prId: string) => void;
}

function PrListView({ activeProjectId, onSelectPr }: PrListViewProps) {
  const state = useAppState();
  const [tab, setTab] = useState<PrState>("open");

  const visible = useMemo(() => {
    const list = state.pullRequests.filter((pullRequest) => {
      const sameProject = activeProjectId === null || pullRequest.projectId === activeProjectId;

      return sameProject && pullRequest.state === tab;
    });

    return list.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }, [state.pullRequests, activeProjectId, tab]);

  const issueById = useMemo(() => {
    const map = new Map<string, Issue>();

    for (const issue of state.issues) map.set(issue.id, issue);

    return map;
  }, [state.issues]);

  let openCount = 0;
  let mergedCount = 0;
  let closedCount = 0;

  for (const pullRequest of state.pullRequests) {
    const sameProject = activeProjectId === null || pullRequest.projectId === activeProjectId;

    if (!sameProject) continue;

    if (pullRequest.state === "open") openCount += 1;
    else if (pullRequest.state === "merged") mergedCount += 1;
    else closedCount += 1;
  }

  const tabs: PrState[] = ["open", "merged", "closed"];

  function tabCount(value: PrState): number {
    switch (value) {
      case "open":
        return openCount;
      case "merged":
        return mergedCount;
      case "closed":
        return closedCount;
      default:
        return 0;
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <h1 className="text-[13px] font-semibold text-fg">Pull requests</h1>
        <span className="rounded-full bg-elevated px-2 py-0.5 text-[10.5px] text-muted tabular-nums">
          {visible.length}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-2">
        {tabs.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setTab(option)}
            className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
              tab === option ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
            }`}
          >
            {prTabLabel(option)}
            <span
              className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                tab === option ? "bg-accent-soft text-accent" : "bg-elevated text-dim"
              }`}
            >
              {tabCount(option)}
            </span>
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-xs text-muted">
            <GitPullRequest size={22} className="text-dim" />
            <span>No {prTabLabel(tab).toLowerCase()} pull requests.</span>
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-2">
            {visible.map((pullRequest) => {
              const linkedIssues: Issue[] = [];

              for (const issueId of pullRequest.linkedIssueIds) {
                const issue = issueById.get(issueId);

                if (issue !== undefined) linkedIssues.push(issue);
              }

              return (
                <PrListRow
                  key={pullRequest.id}
                  pullRequest={pullRequest}
                  linkedIssues={linkedIssues}
                  onSelect={onSelectPr}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

interface CheckRowProps {
  check: PrCheckRun;
}

function checkOutcome(check: PrCheckRun): "success" | "failure" | "pending" {
  const conclusion = check.conclusion ?? check.status;

  if (conclusion === "success" || conclusion === "neutral" || conclusion === "skipped") {
    return "success";
  }

  if (
    conclusion === "failure" ||
    conclusion === "cancelled" ||
    conclusion === "timed_out" ||
    conclusion === "action_required" ||
    conclusion === "startup_failure"
  ) {
    return "failure";
  }

  return "pending";
}

function CheckRow({ check }: CheckRowProps) {
  const conclusion = check.conclusion ?? check.status;
  const outcome = checkOutcome(check);

  return (
    <div className="flex items-center gap-2 px-3 py-2 text-[11.5px]">
      {outcome === "success" && <CircleCheck size={13} className="shrink-0 text-success" />}
      {outcome === "failure" && <CircleX size={13} className="shrink-0 text-danger" />}
      {outcome === "pending" && (
        <LoaderCircle size={13} className="shrink-0 animate-spin text-warning" />
      )}

      {check.htmlUrl !== null ? (
        <a
          href={check.htmlUrl}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 truncate font-medium text-fg hover:text-accent"
        >
          {check.name}
        </a>
      ) : (
        <span className="min-w-0 flex-1 truncate font-medium text-fg">{check.name}</span>
      )}

      <span className="shrink-0 font-mono text-[10.5px] text-dim">{conclusion}</span>
      {check.htmlUrl !== null && <ExternalLink size={11} className="shrink-0 text-dim" />}
    </div>
  );
}

interface PrDetailViewProps {
  prId: string;
  onBack: () => void;
  onOpenIssue: (issueId: string) => void;
}

function PrDetailView({ prId, onBack, onOpenIssue }: PrDetailViewProps) {
  const state = useAppState();
  const [detail, setDetail] = useState<PrDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [drafts, setDrafts] = useState<DraftLineComment[]>([]);
  const [reviewBody, setReviewBody] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);

      try {
        const response = await api.getPrDetail(prId);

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
  }, [prId, state.seq, refreshTick]);

  const addDraft = useCallback((path: string, line: number, side: "LEFT" | "RIGHT") => {
    setDrafts((previous) => {
      const existing = previous.find(
        (draft) => draft.path === path && draft.line === line && draft.side === side,
      );

      if (existing !== undefined) return previous;

      return [...previous, { id: nextDraftId(), path, line, side, body: "" }];
    });
  }, []);

  const changeDraft = useCallback((draftId: string, body: string) => {
    setDrafts((previous) =>
      previous.map((draft) => (draft.id === draftId ? { ...draft, body } : draft)),
    );
  }, []);

  const removeDraft = useCallback((draftId: string) => {
    setDrafts((previous) => previous.filter((draft) => draft.id !== draftId));
  }, []);

  const pullRequest = detail?.pr ?? state.pullRequests.find((item) => item.id === prId) ?? null;

  async function runAction(name: string, action: () => Promise<boolean>) {
    setActionBusy(name);
    setActionError(null);
    const ok = await action();

    setActionBusy(null);

    if (!ok) setActionError(getState().error ?? "Action failed.");

    setRefreshTick((tick) => tick + 1);
  }

  async function submitReview(event: SubmitPrReviewInput["event"]) {
    if (submittingReview) return;

    setSubmittingReview(true);
    setActionError(null);
    const comments: DraftReviewComment[] = [];

    for (const draft of drafts) {
      const body = draft.body.trim();

      if (body.length === 0) continue;

      comments.push({ path: draft.path, line: draft.line, side: draft.side, body });
    }

    const input: SubmitPrReviewInput = {
      event,
      body: reviewBody.trim(),
      comments,
    };

    const ok = await submitPrReview(prId, input);

    setSubmittingReview(false);

    if (!ok) {
      setActionError(getState().error ?? "Review submission failed.");

      return;
    }

    setDrafts([]);
    setReviewBody("");
    setRefreshTick((tick) => tick + 1);
  }

  const checks = detail?.checks ?? [];
  const comments = detail?.comments ?? [];
  const files = detail?.files ?? [];
  const diffText = detail?.diffText ?? "";
  const linkedIssues: Issue[] = [];

  if (pullRequest !== null) {
    for (const issueId of pullRequest.linkedIssueIds) {
      const issue = state.issues.find((item) => item.id === issueId);

      if (issue !== undefined) linkedIssues.push(issue);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <button type="button" onClick={onBack} className="btn btn-ghost h-7 px-2 text-[11.5px]">
          <ArrowLeft size={13} />
          Pull requests
        </button>
        <div className="flex-1" />
        {loading && <Spinner size={13} className="text-dim" />}
        {pullRequest !== null && <PrStateBadge state={pullRequest.state} />}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loadError !== null && (
          <div className="mx-4 mt-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
            {loadError}
          </div>
        )}

        {pullRequest === null ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-center text-xs text-muted">
            {loading ? <Spinner size={18} /> : <span>Pull request not found.</span>}
          </div>
        ) : (
          <div className="mx-auto flex max-w-[1400px] flex-col gap-4 p-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-dim">#{pullRequest.githubNumber}</span>
                <h1 className="min-w-0 flex-1 text-[16px] font-semibold leading-snug tracking-tight text-fg">
                  {pullRequest.title}
                </h1>
                {pullRequest.draft && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] text-muted">
                    <GitPullRequestDraft size={10} />
                    Draft
                  </span>
                )}
                <PrStateBadge state={pullRequest.state} />
                <ReviewBadge state={pullRequest.reviewState} />
                <CiBadge status={pullRequest.ciStatus} />
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                <span>{pullRequest.author}</span>
                <span className="font-mono text-[11px]">
                  {pullRequest.headRef} → {pullRequest.baseRef}
                </span>
                <span className="text-dim">{formatRelativeTime(pullRequest.updatedAt)}</span>
                {linkedIssues.length > 0 && (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-dim">Linked issues</span>
                    {linkedIssues.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        onClick={() => onOpenIssue(issue.id)}
                        className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:bg-hover hover:text-fg"
                      >
                        {issue.identifier}
                      </button>
                    ))}
                  </span>
                )}
              </div>

              {pullRequest.bodyMd.trim().length > 0 && (
                <div className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-line bg-panel px-3.5 py-3">
                  <Markdown>{pullRequest.bodyMd}</Markdown>
                </div>
              )}
            </div>

            <div className="card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
                  <CircleCheck size={13} />
                  Checks ({checks.length})
                </h2>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="btn btn-secondary h-7 px-2.5 text-[11.5px]"
                    disabled={actionBusy !== null || pullRequest.state !== "open"}
                    onClick={() => void runAction("rerun", () => rerunPrChecks(prId))}
                  >
                    {actionBusy === "rerun" ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <RefreshCw size={12} />
                    )}
                    Re-run failed checks
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary h-7 px-2.5 text-[11.5px]"
                    disabled={actionBusy !== null || pullRequest.state !== "open"}
                    onClick={() => void runAction("rebase", () => rebasePr(prId))}
                  >
                    {actionBusy === "rebase" ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <Repeat size={12} />
                    )}
                    Rebase branch
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      className="btn btn-primary h-7 px-2.5 text-[11.5px]"
                      disabled={actionBusy !== null || pullRequest.state !== "open"}
                      onClick={() => setMergeOpen((open) => !open)}
                    >
                      {actionBusy === "merge" ? (
                        <LoaderCircle size={12} className="animate-spin" />
                      ) : (
                        <GitMerge size={12} />
                      )}
                      Merge
                      <ChevronDown size={11} />
                    </button>

                    {mergeOpen && (
                      <>
                        <button
                          type="button"
                          className="fixed inset-0 z-20 cursor-default"
                          onClick={() => setMergeOpen(false)}
                          aria-label="Close merge options"
                        />
                        <div className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-xl">
                          {MERGE_OPTIONS.map((option) => (
                            <button
                              key={option.method}
                              type="button"
                              className="flex w-full flex-col items-start px-3 py-2 text-left transition-colors hover:bg-hover"
                              onClick={() => {
                                setMergeOpen(false);
                                void runAction("merge", () => mergePr(prId, option.method));
                              }}
                            >
                              <span className="text-[12px] font-medium text-fg">
                                {option.label}
                              </span>
                              <span className="text-[10.5px] text-dim">{option.description}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {actionError !== null && (
                <div className="mt-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
                  {actionError}
                </div>
              )}

              <div className="mt-3 flex flex-col divide-y divide-line rounded-md border border-line">
                {checks.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11.5px] text-dim">
                    No check runs reported yet.
                  </div>
                ) : (
                  checks.map((check) => <CheckRow key={check.id} check={check} />)
                )}
              </div>
            </div>

            <PrDiffViewer
              files={files}
              diffText={diffText}
              comments={comments}
              drafts={drafts}
              onAddDraft={addDraft}
              onChangeDraft={changeDraft}
              onRemoveDraft={removeDraft}
            />
          </div>
        )}
      </div>

      {pullRequest !== null && (
        <footer className="shrink-0 border-t border-line bg-panel px-4 py-3">
          <div className="mx-auto flex max-w-[1400px] flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <MessageSquare size={12} />
                Review
              </span>
              {drafts.length > 0 && (
                <span className="text-accent">
                  {drafts.length} draft {drafts.length === 1 ? "comment" : "comments"}
                </span>
              )}
              {drafts.length > 0 && (
                <div className="flex max-w-full flex-wrap items-center gap-1.5">
                  {drafts.map((draft) => (
                    <span
                      key={draft.id}
                      className="inline-flex items-center gap-1 rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted"
                    >
                      {draft.path.split("/").pop() ?? draft.path}:{draft.line} {draft.side}
                      <button
                        type="button"
                        onClick={() => removeDraft(draft.id)}
                        className="text-dim hover:text-danger"
                        aria-label="Remove draft comment"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <textarea
              value={reviewBody}
              onChange={(event) => setReviewBody(event.target.value)}
              rows={2}
              placeholder="Review summary (optional for approve, recommended for comments)…"
              className="field text-[12px]"
            />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={submittingReview}
                onClick={() => void submitReview("COMMENT")}
              >
                Comment
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={submittingReview || pullRequest.state !== "open"}
                onClick={() => void submitReview("REQUEST_CHANGES")}
              >
                Request changes
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submittingReview || pullRequest.state !== "open"}
                onClick={() => void submitReview("APPROVE")}
              >
                {submittingReview ? <Spinner size={12} /> : <CircleCheck size={12} />}
                Approve
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export function PrsView({ activeProjectId, selectedPrId, onSelectPr, onOpenIssue }: PrsViewProps) {
  if (selectedPrId !== null) {
    return (
      <PrDetailView
        key={selectedPrId}
        prId={selectedPrId}
        onBack={() => onSelectPr(null)}
        onOpenIssue={onOpenIssue}
      />
    );
  }

  return <PrListView activeProjectId={activeProjectId} onSelectPr={onSelectPr} />;
}
