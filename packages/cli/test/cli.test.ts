import { describe, expect, it } from "vitest";

import type { TriEvent } from "@triathlon/protocol";

import { computeMetrics, formatMetrics } from "../src/metrics.js";
import {
  parseDocumentMarkdown,
  parseIssueMarkdown,
  serializeDocumentMarkdown,
  serializeIssueMarkdown,
} from "../src/mirror.js";
import type { LocalDocument, LocalIssue } from "../src/mirror.js";

function makeEvent(
  seq: number,
  entityId: string,
  action: string,
  createdAt: string,
  payload: Readonly<{
    status?: string;
    identifier?: string;
    title?: string;
  }>,
): TriEvent {
  return {
    seq,
    projectId: "project-1",
    entityType: "issue",
    entityId,
    action,
    payloadJson: JSON.stringify(payload),
    actor: "test",
    createdAt,
  };
}

describe("mirror markdown frontmatter", () => {
  it("round-trips issue frontmatter and body", () => {
    const issue: LocalIssue = {
      id: "issue-1",
      identifier: "TRI-1",
      title: 'Fix: parser "edge" cases',
      status: "in_progress",
      priority: "high",
      labels: ["bug", "cli"],
      githubIssueNumber: 42,
      githubSyncEnabled: true,
      revision: 3,
      bodyMd: "## Context\n\n- item one\n- item two\n\n```ts\nexport const value = 1;\n```",
    };

    const serialized = serializeIssueMarkdown(issue);

    expect(serialized.startsWith("---\n")).toBe(true);
    expect(serialized.includes("\n---\n")).toBe(true);
    expect(parseIssueMarkdown(serialized)).toEqual(issue);
  });

  it("round-trips document frontmatter and body", () => {
    const document: LocalDocument = {
      id: "doc-1",
      slug: "architecture",
      title: "Architecture: Notes & Decisions",
      parentId: "doc-parent",
      revision: 2,
      bodyMd: "# Architecture\n\nDetails about the system.\n\n- alpha\n- beta",
    };

    const serialized = serializeDocumentMarkdown(document);

    expect(serialized.startsWith("---\n")).toBe(true);
    expect(serialized.includes("\n---\n")).toBe(true);
    expect(parseDocumentMarkdown(serialized)).toEqual(document);
  });
});

describe("local metrics", () => {
  const events: TriEvent[] = [
    makeEvent(1, "issue-1", "created", "2024-01-01T00:00:00.000Z", {
      status: "todo",
      identifier: "TRI-1",
      title: "First issue",
    }),
    makeEvent(2, "issue-1", "updated", "2024-01-02T00:00:00.000Z", {
      status: "in_progress",
      identifier: "TRI-1",
      title: "First issue",
    }),
    makeEvent(3, "issue-1", "updated", "2024-01-05T00:00:00.000Z", {
      status: "done",
      identifier: "TRI-1",
      title: "First issue",
    }),
    makeEvent(4, "issue-2", "created", "2024-01-01T00:00:00.000Z", {
      status: "todo",
      identifier: "TRI-2",
      title: "Second issue",
    }),
    makeEvent(5, "issue-2", "updated", "2024-01-02T00:00:00.000Z", {
      status: "in_progress",
      identifier: "TRI-2",
      title: "Second issue",
    }),
    makeEvent(6, "issue-2", "updated", "2024-01-03T00:00:00.000Z", {
      status: "done",
      identifier: "TRI-2",
      title: "Second issue",
    }),
    makeEvent(7, "issue-3", "created", "2024-01-04T00:00:00.000Z", {
      status: "todo",
      identifier: "TRI-3",
      title: "Open issue",
    }),
  ];

  it("computes lead time, cycle time, completed count, and throughput", () => {
    const report = computeMetrics(events, [], {
      projectKey: "TRI",
      now: "2024-01-15T00:00:00.000Z",
    });

    expect(report.projectKey).toBe("TRI");
    expect(report.totalIssues).toBe(3);
    expect(report.completedCount).toBe(2);
    expect(report.leadTimeMedianDays).toBe(3);
    expect(report.leadTimeP85Days).toBe(3.7);
    expect(report.cycleTimeMedianDays).toBe(2);
    expect(report.cycleTimeP85Days).toBe(2.7);
    expect(report.throughputPerWeek).toBe(1);
    expect(report.statusBreakdown.find((row) => row.status === "done")?.count).toBe(2);
    expect(report.statusBreakdown.find((row) => row.status === "todo")?.count).toBe(1);
    expect(report.throughputByWeek).toEqual([{ weekStart: "2024-01-01", completed: 2 }]);

    const firstIssue = report.issues.find((row) => row.identifier === "TRI-1");

    expect(firstIssue?.leadTimeDays).toBe(4);
    expect(firstIssue?.cycleTimeDays).toBe(3);
    expect(firstIssue?.reopened).toBe(false);
  });

  it("formats report as table, JSON, CSV, and Markdown", () => {
    const report = computeMetrics(events, [], {
      projectKey: "TRI",
      now: "2024-01-15T00:00:00.000Z",
    });

    expect(formatMetrics(report, "table")).toContain("Lead time: median 3d, p85 3.7d");
    expect(formatMetrics(report, "json")).toContain('"completedCount": 2');
    expect(formatMetrics(report, "csv")).toContain("completed_count,2");
    expect(formatMetrics(report, "md")).toContain("| Lead time median | 3 days |");
  });
});
