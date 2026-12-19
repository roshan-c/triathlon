import { Check, Inbox, X } from "lucide-react";
import { useMemo } from "react";
import type { InboxItem, InboxKind } from "@triathlon/protocol";
import { formatDateTime, formatRelativeTime } from "../lib/format";
import { deleteInboxItem, markAllInboxRead, markInboxRead, useAppState } from "../lib/store";

interface InboxViewProps {
  activeProjectId: string | null;
  onOpenIssue: (issueId: string) => void;
  onOpenPr: (prId: string) => void;
  onOpenDocument: (docId: string) => void;
}

function inboxKindLabel(kind: InboxKind): string {
  switch (kind) {
    case "pr_review_requested":
      return "PR Review";
    case "ci_failed":
      return "CI Failed";
    case "comment":
      return "Comment";
    case "issue_activity":
      return "Activity";
    default:
      return kind;
  }
}

function inboxKindTone(kind: InboxKind): string {
  switch (kind) {
    case "pr_review_requested":
      return "bg-accent-soft text-accent";
    case "ci_failed":
      return "bg-danger-soft text-danger";
    case "comment":
      return "bg-warning-soft text-warning";
    case "issue_activity":
      return "bg-elevated text-muted";
    default:
      return "bg-elevated text-muted";
  }
}

export function InboxView({
  activeProjectId,
  onOpenIssue,
  onOpenPr,
  onOpenDocument,
}: InboxViewProps) {
  const state = useAppState();

  const visibleItems = useMemo(() => {
    const list: InboxItem[] = [];

    for (const item of state.inbox) {
      if (
        activeProjectId !== null &&
        item.projectId !== null &&
        item.projectId !== activeProjectId
      ) {
        continue;
      }

      list.push(item);
    }

    list.sort((left, right) => right.createdAt.localeCompare(left.createdAt));

    return list;
  }, [state.inbox, activeProjectId]);

  let unreadCount = 0;

  for (const item of visibleItems) {
    if (item.readAt === null) unreadCount += 1;
  }

  function handleOpen(item: InboxItem) {
    if (item.entityType === "issue") {
      onOpenIssue(item.entityId);

      return;
    }

    if (item.entityType === "pr") {
      onOpenPr(item.entityId);

      return;
    }

    onOpenDocument(item.entityId);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <h1 className="text-[13px] font-semibold text-fg">Inbox</h1>
        <span className="rounded-full bg-elevated px-2 py-0.5 text-[10.5px] text-muted tabular-nums">
          {unreadCount} unread
        </span>
        <div className="flex-1" />
        <button
          type="button"
          className="btn btn-secondary h-7 px-2.5 text-[11.5px]"
          disabled={unreadCount === 0}
          onClick={() => void markAllInboxRead(activeProjectId ?? undefined)}
        >
          <Check size={13} />
          Mark all read
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 pb-10">
        {visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-elevated text-dim">
              <Inbox size={18} />
            </span>
            <p className="text-xs text-muted">Inbox is clear. No notifications right now.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {visibleItems.map((item) => {
              const unread = item.readAt === null;

              return (
                <div
                  key={item.id}
                  className={`group flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                    unread ? "border-line bg-panel" : "border-line/60 bg-app opacity-70"
                  }`}
                >
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      unread ? "bg-accent" : "bg-transparent"
                    }`}
                    aria-hidden="true"
                  />

                  <button
                    type="button"
                    onClick={() => handleOpen(item)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${inboxKindTone(item.kind)}`}
                      >
                        {inboxKindLabel(item.kind)}
                      </span>
                      <span
                        className={`min-w-0 flex-1 truncate text-[12.5px] ${
                          unread ? "font-medium text-fg" : "text-muted"
                        }`}
                      >
                        {item.title}
                      </span>
                      <span
                        className="shrink-0 text-[10.5px] text-dim tabular-nums"
                        title={formatDateTime(item.createdAt)}
                      >
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>

                    {item.body.trim().length > 0 && (
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-muted">
                        {item.body}
                      </p>
                    )}
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {unread && (
                      <button
                        type="button"
                        onClick={() => void markInboxRead(item.id)}
                        className="btn btn-ghost h-6 px-2 text-[10.5px]"
                        aria-label={`Mark ${item.title} as read`}
                      >
                        <Check size={11} />
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void deleteInboxItem(item.id)}
                      className="btn btn-ghost h-6 px-2 text-[10.5px] hover:text-danger"
                      aria-label={`Dismiss ${item.title}`}
                    >
                      <X size={11} />
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
