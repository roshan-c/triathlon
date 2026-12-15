import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  GitMerge,
  GitPullRequest,
  LoaderCircle,
  Minus,
} from "lucide-react";
import type {
  CiStatus,
  IssuePriority,
  IssueStatus,
  PrState,
  ReviewState,
} from "@triathlon/protocol";

export const ISSUE_STATUS_ORDER: IssueStatus[] = [
  "in_review",
  "in_progress",
  "todo",
  "backlog",
  "done",
  "canceled",
];

export const ISSUE_PRIORITY_ORDER: IssuePriority[] = ["urgent", "high", "medium", "low", "none"];

export function issueStatusLabel(status: IssueStatus): string {
  switch (status) {
    case "backlog":
      return "Backlog";
    case "todo":
      return "Todo";
    case "in_progress":
      return "In Progress";
    case "in_review":
      return "In Review";
    case "done":
      return "Done";
    case "canceled":
      return "Canceled";
    default:
      return status;
  }
}

export function issuePriorityLabel(priority: IssuePriority): string {
  switch (priority) {
    case "urgent":
      return "Urgent";
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    case "none":
      return "No priority";
    default:
      return priority;
  }
}

export function parseIssueStatus(value: string): IssueStatus | null {
  for (const status of ISSUE_STATUS_ORDER) {
    if (status === value) return status;
  }

  return null;
}

export function parseIssuePriority(value: string): IssuePriority | null {
  for (const priority of ISSUE_PRIORITY_ORDER) {
    if (priority === value) return priority;
  }

  return null;
}

export function priorityRank(priority: IssuePriority): number {
  switch (priority) {
    case "urgent":
      return 0;
    case "high":
      return 1;
    case "medium":
      return 2;
    case "low":
      return 3;
    case "none":
      return 4;
    default:
      return 5;
  }
}

function statusColorClass(status: IssueStatus): string {
  switch (status) {
    case "in_review":
      return "text-accent";
    case "in_progress":
      return "text-warning";
    case "todo":
      return "text-muted";
    case "backlog":
      return "text-dim";
    case "done":
      return "text-success";
    case "canceled":
      return "text-dim";
    default:
      return "text-muted";
  }
}

function priorityColorClass(priority: IssuePriority): string {
  switch (priority) {
    case "urgent":
      return "text-danger";
    case "high":
      return "text-warning";
    case "medium":
      return "text-muted";
    case "low":
      return "text-dim";
    case "none":
      return "text-dim";
    default:
      return "text-dim";
  }
}

interface PriorityIconProps {
  priority: IssuePriority;
  size?: number;
}

export function PriorityIcon({ priority, size = 14 }: PriorityIconProps) {
  const className = priorityColorClass(priority);

  if (priority === "urgent") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className={className}
        role="img"
        aria-label="Urgent priority"
      >
        <rect x="2" y="2" width="12" height="12" rx="3" fill="currentColor" />
        <path d="M8 4.8V8.6" stroke="var(--panel-bg)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="10.9" r="1" fill="var(--panel-bg)" />
      </svg>
    );
  }

  if (priority === "none") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className={className}
        role="img"
        aria-label="No priority"
      >
        <path
          d="M3 8H5.2M6.8 8H9.2M10.8 8H13"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const priorityBars: Record<"high" | "medium" | "low", number> = {
    high: 3,
    medium: 2,
    low: 1,
  };

  const bars = priorityBars[priority];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      role="img"
      aria-label={`${issuePriorityLabel(priority)} priority`}
    >
      <rect
        x="2.5"
        y="9.5"
        width="2.4"
        height="4"
        rx="0.7"
        fill="currentColor"
        opacity={bars >= 1 ? 1 : 0.25}
      />
      <rect
        x="6.8"
        y="6.5"
        width="2.4"
        height="7"
        rx="0.7"
        fill="currentColor"
        opacity={bars >= 2 ? 1 : 0.25}
      />
      <rect
        x="11.1"
        y="3.5"
        width="2.4"
        height="10"
        rx="0.7"
        fill="currentColor"
        opacity={bars >= 3 ? 1 : 0.25}
      />
    </svg>
  );
}

interface StatusIconProps {
  status: IssueStatus;
  size?: number;
}

export function StatusIcon({ status, size = 14 }: StatusIconProps) {
  const className = statusColorClass(status);

  switch (status) {
    case "backlog":
      return <CircleDashed size={size} className={className} aria-hidden="true" />;
    case "todo":
      return <Circle size={size} className={className} aria-hidden="true" />;
    case "in_progress":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          className={className}
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" />
        </svg>
      );
    case "in_review":
      return <CircleDot size={size} className={className} aria-hidden="true" />;
    case "done":
      return <CircleCheck size={size} className={className} aria-hidden="true" />;
    case "canceled":
      return <CircleX size={size} className={className} aria-hidden="true" />;
    default:
      return <Circle size={size} className={className} aria-hidden="true" />;
  }
}

interface IconProps {
  size?: number;
  className?: string;
}

export function GitHubIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 0.8a7.2 7.2 0 0 0-2.28 14.03c.36.07.49-.16.49-.35v-1.22c-2 .43-2.43-.96-2.43-.96-.33-.83-.8-1.05-.8-1.05-.65-.45.05-.44.05-.44.72.05 1.1.74 1.1.74.64 1.1 1.68.78 2.09.6.06-.47.25-.78.45-.96-1.6-.18-3.28-.8-3.28-3.56 0-.79.28-1.43.74-1.94-.07-.18-.32-.91.07-1.9 0 0 .6-.19 1.98.74a6.9 6.9 0 0 1 3.6 0c1.38-.93 1.98-.74 1.98-.74.39.99.14 1.72.07 1.9.46.51.74 1.15.74 1.94 0 2.77-1.69 3.38-3.3 3.56.26.22.49.66.49 1.34v2c0 .19.13.42.5.35A7.2 7.2 0 0 0 8 .8Z" />
    </svg>
  );
}

export function BrandMark({ size = 18, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 1.8L14.2 13.6H1.8L8 1.8Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M8 6.4V12.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.1 10.4H10.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

interface CiBadgeProps {
  status: CiStatus;
}

export function CiBadge({ status }: CiBadgeProps) {
  if (status === "none") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-elevated px-2 py-0.5 text-[10px] font-medium text-dim">
        <Minus size={10} />
        No checks
      </span>
    );
  }

  if (status === "success") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
        <CircleCheck size={11} />
        Checks passing
      </span>
    );
  }

  if (status === "failure") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-medium text-danger">
        <CircleX size={11} />
        Checks failed
      </span>
    );
  }

  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
        <LoaderCircle size={11} className="animate-spin" />
        Checks running
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-elevated px-2 py-0.5 text-[10px] font-medium text-muted">
      <Minus size={10} />
      Checks neutral
    </span>
  );
}

interface ReviewBadgeProps {
  state: ReviewState;
}

export function ReviewBadge({ state }: ReviewBadgeProps) {
  switch (state) {
    case "approved":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
          Approved
        </span>
      );
    case "changes_requested":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-medium text-danger">
          Changes requested
        </span>
      );
    case "commented":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-elevated px-2 py-0.5 text-[10px] font-medium text-muted">
          Commented
        </span>
      );
    case "pending":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
          Review pending
        </span>
      );
    default:
      return null;
  }
}

interface PrStateBadgeProps {
  state: PrState;
}

export function PrStateBadge({ state }: PrStateBadgeProps) {
  switch (state) {
    case "open":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
          <GitPullRequest size={11} />
          Open
        </span>
      );
    case "merged":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
          <GitMerge size={11} />
          Merged
        </span>
      );
    case "closed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-medium text-danger">
          <CircleX size={11} />
          Closed
        </span>
      );
    default:
      return null;
  }
}

interface SpinnerProps {
  size?: number;
  className?: string;
}

export function Spinner({ size = 16, className }: SpinnerProps) {
  return <LoaderCircle size={size} className={`animate-spin ${className ?? ""}`} />;
}
