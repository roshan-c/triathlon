import { ChevronDown, ChevronRight, GitPullRequest, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Issue, IssuePriority, IssueStatus, PullRequest } from "@triathlon/protocol";
import { formatRelativeTime, isEditableEventTarget } from "../lib/format";
import { updateIssue, useAppState } from "../lib/store";
import { IssueDetail } from "./IssueDetail";
import {
  GitHubIcon,
  ISSUE_PRIORITY_ORDER,
  ISSUE_STATUS_ORDER,
  issuePriorityLabel,
  issueStatusLabel,
  parseIssuePriority,
  parseIssueStatus,
  priorityRank,
  PriorityIcon,
  StatusIcon,
} from "./ui";

interface IssuesViewProps {
  activeProjectId: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  selectedIssueId: string | null;
  onSelectIssue: (issueId: string | null) => void;
  onOpenPr: (prId: string) => void;
  onOpenDocument: (docId: string) => void;
  onNewIssue: () => void;
  keyboardEnabled: boolean;
}

interface IssueGroup {
  status: IssueStatus;
  issues: Issue[];
}

interface IssueRowProps {
  issue: Issue;
  selected: boolean;
  focused: boolean;
  linkedPrId: string | null;
  linkedPrNumber: number | null;
  onSelect: (issueId: string) => void;
  onOpenPr: (prId: string) => void;
}

function IssueRow({
  issue,
  selected,
  focused,
  linkedPrId,
  linkedPrNumber,
  onSelect,
  onOpenPr,
}: IssueRowProps) {
  const rowTone = selected ? "bg-active" : focused ? "bg-hover" : "hover:bg-hover";

  const githubText =
    issue.githubIssueNumber !== null
      ? `#${issue.githubIssueNumber}`
      : issue.githubSyncEnabled
        ? "Synced"
        : null;

  const githubTitle =
    issue.githubIssueNumber !== null
      ? `Synced to GitHub issue #${issue.githubIssueNumber}`
      : "GitHub sync enabled";

  return (
    <div
      id={`issue-row-${issue.id}`}
      role="button"
      tabIndex={-1}
      onClick={() => onSelect(issue.id)}
      className={`group flex min-h-[38px] cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors ${rowTone}`}
    >
      <PriorityIcon priority={issue.priority} size={14} />
      <span className="w-[62px] shrink-0 font-mono text-[11px] text-dim">{issue.identifier}</span>
      <span className="min-w-0 flex-1 truncate text-fg">{issue.title}</span>

      {issue.labels.length > 0 && (
        <span className="hidden shrink-0 items-center gap-1 lg:flex">
          {issue.labels.slice(0, 2).map((label) => (
            <span
              key={label}
              className="rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-muted"
            >
              {label}
            </span>
          ))}
          {issue.labels.length > 2 && (
            <span className="text-[10px] text-dim">+{issue.labels.length - 2}</span>
          )}
        </span>
      )}

      {githubText !== null && (
        <span
          title={githubTitle}
          className="hidden shrink-0 items-center gap-1 rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] text-muted sm:inline-flex"
        >
          <GitHubIcon size={11} />
          {githubText}
        </span>
      )}

      {linkedPrId !== null && linkedPrNumber !== null && (
        <button
          type="button"
          title={`Linked pull request #${linkedPrNumber}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpenPr(linkedPrId);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent transition-colors hover:bg-accent/20"
        >
          <GitPullRequest size={11} />#{linkedPrNumber}
        </button>
      )}

      <span className="hidden w-[42px] shrink-0 text-right text-[10.5px] text-dim tabular-nums md:block">
        {formatRelativeTime(issue.updatedAt)}
      </span>

      <select
        value={issue.status}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const next = parseIssueStatus(event.target.value);

          if (next !== null) void updateIssue(issue.id, { status: next });
        }}
        aria-label={`Status for ${issue.identifier}`}
        className="h-6 w-[88px] shrink-0 cursor-pointer rounded border border-transparent bg-transparent px-1 text-[10.5px] text-muted outline-none transition-colors hover:border-line hover:bg-elevated focus:border-accent"
      >
        {ISSUE_STATUS_ORDER.map((option) => (
          <option key={option} value={option}>
            {issueStatusLabel(option)}
          </option>
        ))}
      </select>

      <select
        value={issue.priority}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const next = parseIssuePriority(event.target.value);

          if (next !== null) void updateIssue(issue.id, { priority: next });
        }}
        aria-label={`Priority for ${issue.identifier}`}
        className="hidden h-6 w-[84px] shrink-0 cursor-pointer rounded border border-transparent bg-transparent px-1 text-[10.5px] text-muted outline-none transition-colors hover:border-line hover:bg-elevated focus:border-accent sm:block"
      >
        {ISSUE_PRIORITY_ORDER.map((option) => (
          <option key={option} value={option}>
            {issuePriorityLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function IssuesView({
  activeProjectId,
  query,
  onQueryChange,
  selectedIssueId,
  onSelectIssue,
  onOpenPr,
  onOpenDocument,
  onNewIssue,
  keyboardEnabled,
}: IssuesViewProps) {
  const state = useAppState();
  const [priorityFilter, setPriorityFilter] = useState<IssuePriority | "all">("all");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [collapsed, setCollapsed] = useState<IssueStatus[]>([]);
  const [focusedIssueId, setFocusedIssueId] = useState<string | null>(selectedIssueId);

  useEffect(() => {
    if (selectedIssueId !== null) setFocusedIssueId(selectedIssueId);
  }, [selectedIssueId]);

  const visibleIssues = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return state.issues.filter((issue) => {
      const matchesProject = activeProjectId === null || issue.projectId === activeProjectId;

      const matchesCompleted =
        !hideCompleted || (issue.status !== "done" && issue.status !== "canceled");

      const matchesPriority = priorityFilter === "all" || issue.priority === priorityFilter;

      const haystack =
        `${issue.identifier} ${issue.title} ${issue.bodyMd} ${issue.labels.join(" ")}`.toLowerCase();

      const matchesQuery = normalizedQuery.length === 0 || haystack.includes(normalizedQuery);

      return matchesProject && matchesCompleted && matchesPriority && matchesQuery;
    });
  }, [state.issues, activeProjectId, hideCompleted, priorityFilter, query]);

  const groups = useMemo(() => {
    const result: IssueGroup[] = [];

    for (const status of ISSUE_STATUS_ORDER) {
      const items: Issue[] = [];

      for (const issue of visibleIssues) {
        if (issue.status === status) items.push(issue);
      }

      items.sort(
        (left, right) =>
          priorityRank(left.priority) - priorityRank(right.priority) ||
          right.updatedAt.localeCompare(left.updatedAt),
      );
      result.push({ status, issues: items });
    }

    return result;
  }, [visibleIssues]);

  const flatIssues = useMemo(() => {
    const list: Issue[] = [];

    for (const group of groups) {
      if (collapsed.includes(group.status)) continue;

      for (const issue of group.issues) list.push(issue);
    }

    return list;
  }, [groups, collapsed]);

  const linkedPrByIssue = useMemo(() => {
    const map = new Map<string, PullRequest>();

    for (const pullRequest of state.pullRequests) {
      for (const issueId of pullRequest.linkedIssueIds) {
        if (!map.has(issueId)) map.set(issueId, pullRequest);
      }
    }

    return map;
  }, [state.pullRequests]);

  const visibleGroups = groups.filter((group) => group.issues.length > 0);

  useEffect(() => {
    if (focusedIssueId === null) return;

    const element = document.getElementById(`issue-row-${focusedIssueId}`);

    if (element !== null) element.scrollIntoView({ block: "nearest" });
  }, [focusedIssueId]);

  useEffect(() => {
    if (!keyboardEnabled) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "Escape" && selectedIssueId !== null) {
        event.preventDefault();
        onSelectIssue(null);

        return;
      }

      if (isEditableEventTarget(event.target)) return;

      if (event.key === "j" || event.key === "k") {
        if (flatIssues.length === 0) return;

        event.preventDefault();
        const currentIndex = flatIssues.findIndex((issue) => issue.id === focusedIssueId);

        const nextIndex =
          event.key === "j"
            ? currentIndex < 0
              ? 0
              : Math.min(currentIndex + 1, flatIssues.length - 1)
            : currentIndex < 0
              ? flatIssues.length - 1
              : Math.max(currentIndex - 1, 0);

        const nextIssue = flatIssues[nextIndex];

        if (nextIssue !== undefined) setFocusedIssueId(nextIssue.id);

        return;
      }

      if (event.key === "Enter") {
        if (focusedIssueId === null) return;

        const target = flatIssues.find((issue) => issue.id === focusedIssueId);

        if (target === undefined) return;

        event.preventDefault();
        setFocusedIssueId(target.id);
        onSelectIssue(target.id);
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [keyboardEnabled, flatIssues, focusedIssueId, selectedIssueId, onSelectIssue]);

  function handleSelectIssue(issueId: string) {
    setFocusedIssueId(issueId);
    onSelectIssue(issueId);
  }

  function toggleGroup(status: IssueStatus) {
    setCollapsed((previous) =>
      previous.includes(status)
        ? previous.filter((item) => item !== status)
        : [...previous, status],
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
          <h1 className="text-[13px] font-semibold text-fg">Issues</h1>
          <span className="rounded-full bg-elevated px-2 py-0.5 text-[10.5px] text-muted tabular-nums">
            {visibleIssues.length}
          </span>
          <div className="flex-1" />
          <span className="hidden items-center gap-1 text-[10px] text-dim lg:flex">
            <span className="kbd">J</span>
            <span className="kbd">K</span>
            navigate
            <span className="kbd ml-1">⏎</span>
            open
          </span>
          <button
            type="button"
            onClick={onNewIssue}
            className="btn btn-primary h-7 px-2.5 text-[11.5px]"
          >
            <Plus size={13} />
            New issue
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <div className="relative min-w-[180px] flex-1">
            <Search
              size={12}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim"
            />
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Filter issues…"
              aria-label="Filter issues"
              className="field h-7 pl-7 text-[11.5px]"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(event) => {
              const value = event.target.value;

              if (value === "all") {
                setPriorityFilter("all");
              } else {
                const next = parseIssuePriority(value);

                if (next !== null) setPriorityFilter(next);
              }
            }}
            aria-label="Filter by priority"
            className="field h-7 w-[124px] text-[11.5px]"
          >
            <option value="all">All priorities</option>
            {ISSUE_PRIORITY_ORDER.map((option) => (
              <option key={option} value={option}>
                {issuePriorityLabel(option)}
              </option>
            ))}
          </select>

          <label className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-elevated px-2 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={hideCompleted}
              onChange={(event) => setHideCompleted(event.target.checked)}
              className="h-3 w-3 accent-[var(--accent)]"
            />
            Hide completed
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-10">
          {visibleGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <p className="text-xs text-muted">No issues match the current filters.</p>
              <button type="button" className="btn btn-secondary" onClick={onNewIssue}>
                <Plus size={13} />
                New issue
              </button>
            </div>
          ) : (
            visibleGroups.map((group) => {
              const isCollapsed = collapsed.includes(group.status);

              return (
                <section key={group.status} className="mt-3">
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.status)}
                    className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
                  >
                    {isCollapsed ? (
                      <ChevronRight size={13} className="text-dim" />
                    ) : (
                      <ChevronDown size={13} className="text-dim" />
                    )}
                    <StatusIcon status={group.status} size={13} />
                    <span>{issueStatusLabel(group.status)}</span>
                    <span className="rounded-full bg-elevated px-1.5 text-[10px] text-dim tabular-nums">
                      {group.issues.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="mt-0.5 flex flex-col">
                      {group.issues.map((issue) => (
                        <IssueRow
                          key={issue.id}
                          issue={issue}
                          selected={issue.id === selectedIssueId}
                          focused={issue.id === focusedIssueId && issue.id !== selectedIssueId}
                          linkedPrId={linkedPrByIssue.get(issue.id)?.id ?? null}
                          linkedPrNumber={linkedPrByIssue.get(issue.id)?.githubNumber ?? null}
                          onSelect={handleSelectIssue}
                          onOpenPr={onOpenPr}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </div>

      {selectedIssueId !== null && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-30 cursor-default bg-black/45 md:hidden"
            onClick={() => onSelectIssue(null)}
            aria-label="Close issue detail"
          />
          <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[620px] flex-col border-l border-line bg-app shadow-2xl md:static md:z-auto md:w-[520px] md:max-w-none md:shadow-none xl:w-[580px]">
            <IssueDetail
              key={selectedIssueId}
              issueId={selectedIssueId}
              onClose={() => onSelectIssue(null)}
              onOpenPr={onOpenPr}
              onOpenDocument={onOpenDocument}
              onOpenIssue={handleSelectIssue}
            />
          </aside>
        </>
      )}
    </div>
  );
}
