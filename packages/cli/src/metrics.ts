import { Option, Result, Schema } from "effect";

import { IssueStatus, type TriEvent } from "@triathlon/protocol";

import { readLocalConfig } from "./config.js";
import { listLocalIssues, readEvents } from "./mirror.js";

const DAY_MS = 86_400_000;

const ISSUE_STATUSES: ReadonlyArray<IssueStatus> = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "canceled",
];

const EventPayloadSchema = Schema.Struct({
  status: Schema.optionalKey(Schema.String),
  to: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(Schema.String),
  toStatus: Schema.optionalKey(Schema.String),
  fromStatus: Schema.optionalKey(Schema.String),
  newStatus: Schema.optionalKey(Schema.String),
  previousStatus: Schema.optionalKey(Schema.String),
  nextStatus: Schema.optionalKey(Schema.String),
  oldStatus: Schema.optionalKey(Schema.String),
  identifier: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  cycleId: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

type EventPayload = Schema.Schema.Type<typeof EventPayloadSchema>;

const EventPayloadJsonSchema = Schema.fromJsonString(EventPayloadSchema);

export interface MetricsIssueSnapshot {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly status: IssueStatus;
  readonly cycleId?: string | null;
}

export interface MetricsOptions {
  readonly projectKey?: string;
  readonly now?: string;
}

export interface IssueMetricRow {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly status: IssueStatus;
  readonly createdAt: string | null;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly leadTimeDays: number | null;
  readonly cycleTimeDays: number | null;
  readonly reopened: boolean;
  readonly cycleId: string | null;
}

export interface StatusCountRow {
  readonly status: IssueStatus;
  readonly count: number;
}

export interface ThroughputWeekRow {
  readonly weekStart: string;
  readonly completed: number;
}

export interface CycleProgressRow {
  readonly cycleId: string;
  readonly completed: number;
  readonly total: number;
}

export interface LocalMetricsReport {
  readonly generatedAt: string;
  readonly projectKey: string | null;
  readonly eventsAnalyzed: number;
  readonly totalIssues: number;
  readonly completedCount: number;
  readonly leadTimeMedianDays: number | null;
  readonly leadTimeP85Days: number | null;
  readonly cycleTimeMedianDays: number | null;
  readonly cycleTimeP85Days: number | null;
  readonly throughputPerWeek: number;
  readonly cycleCount: number;
  readonly cycleVelocity: number | null;
  readonly cycleProgress: ReadonlyArray<CycleProgressRow>;
  readonly statusBreakdown: ReadonlyArray<StatusCountRow>;
  readonly throughputByWeek: ReadonlyArray<ThroughputWeekRow>;
  readonly issues: ReadonlyArray<IssueMetricRow>;
}

export type MetricsFormat = "table" | "json" | "csv" | "md";

interface IssueTimelineState {
  readonly id: string;
  identifier: string | undefined;
  title: string | undefined;
  status: IssueStatus;
  createdMs: number | null;
  firstStartedMs: number | null;
  completedAtMs: number | null;
  lastEventMs: number | null;
  cycleId: string | null;
  reopened: boolean;
  everDone: boolean;
}

interface RawMetricRow {
  readonly row: IssueMetricRow;
  readonly leadDaysRaw: number | null;
  readonly cycleDaysRaw: number | null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundNullable(value: number | null): number | null {
  if (value === null) {
    return null;
  }

  return round1(value);
}

export function percentile(values: ReadonlyArray<number>, percentileValue: number): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const first = sorted[0];

  if (first === undefined) {
    return null;
  }

  if (sorted.length === 1) {
    return first;
  }

  const index = (percentileValue / 100) * (sorted.length - 1);
  const lowIndex = Math.floor(index);
  const highIndex = Math.ceil(index);
  const low = sorted[lowIndex];
  const high = sorted[highIndex];

  if (low === undefined || high === undefined) {
    return null;
  }

  if (lowIndex === highIndex) {
    return low;
  }

  const weight = index - lowIndex;

  return low * (1 - weight) + high * weight;
}

function decodeIssueStatus(value: string): IssueStatus | null {
  const decoded = Schema.decodeUnknownOption(IssueStatus)(value);

  if (Option.isSome(decoded)) {
    return decoded.value;
  }

  return null;
}

function decodeEventPayload(payloadJson: string): EventPayload {
  const result = Schema.decodeUnknownResult(EventPayloadJsonSchema)(payloadJson);

  if (Result.isSuccess(result)) {
    return result.success;
  }

  return {};
}

function statusFromPayload(payload: EventPayload): IssueStatus | null {
  const candidates: ReadonlyArray<string | undefined> = [
    payload.to,
    payload.toStatus,
    payload.newStatus,
    payload.nextStatus,
    payload.status,
  ];

  for (const candidate of candidates) {
    if (candidate === undefined) {
      continue;
    }

    const status = decodeIssueStatus(candidate);

    if (status !== null) {
      return status;
    }
  }

  return null;
}

function parseTime(value: string): number | null {
  const parsed = Date.parse(value);

  if (Number.isNaN(parsed)) {
    return null;
  }

  return parsed;
}

function toIso(value: number | null): string | null {
  if (value === null) {
    return null;
  }

  return new Date(value).toISOString();
}

function applyStatus(state: IssueTimelineState, nextStatus: IssueStatus, timeMs: number): void {
  const previousStatus = state.status;

  if (previousStatus === nextStatus) {
    if (nextStatus === "in_progress" && state.firstStartedMs === null) {
      state.firstStartedMs = timeMs;
    }

    if (nextStatus === "done" && state.completedAtMs === null) {
      state.completedAtMs = timeMs;
      state.everDone = true;
    }

    return;
  }

  state.status = nextStatus;

  if (nextStatus === "in_progress" && state.firstStartedMs === null) {
    state.firstStartedMs = timeMs;
  }

  if (nextStatus === "done") {
    state.completedAtMs = timeMs;
    state.everDone = true;

    return;
  }

  if (state.everDone) {
    state.reopened = true;
    state.completedAtMs = null;
  }
}

function createTimelineState(id: string): IssueTimelineState {
  return {
    id,
    identifier: undefined,
    title: undefined,
    status: "backlog",
    createdMs: null,
    firstStartedMs: null,
    completedAtMs: null,
    lastEventMs: null,
    cycleId: null,
    reopened: false,
    everDone: false,
  };
}

function resolveCompletedMs(state: IssueTimelineState): number | null {
  if (state.completedAtMs !== null) {
    return state.completedAtMs;
  }

  if (state.lastEventMs !== null) {
    return state.lastEventMs;
  }

  return null;
}

function buildMetricRow(
  state: IssueTimelineState,
  snapshot: MetricsIssueSnapshot | undefined,
): RawMetricRow {
  const finalStatus = snapshot?.status ?? state.status;
  const completedAtMs = finalStatus === "done" ? resolveCompletedMs(state) : null;
  const cycleId = snapshot?.cycleId === undefined ? state.cycleId : snapshot.cycleId;
  let leadDaysRaw: number | null = null;
  let cycleDaysRaw: number | null = null;

  if (completedAtMs !== null && state.createdMs !== null) {
    leadDaysRaw = Math.max(0, (completedAtMs - state.createdMs) / DAY_MS);
  }

  if (completedAtMs !== null && state.firstStartedMs !== null) {
    cycleDaysRaw = Math.max(0, (completedAtMs - state.firstStartedMs) / DAY_MS);
  }

  const row: IssueMetricRow = {
    id: state.id,
    identifier: snapshot?.identifier ?? state.identifier ?? state.id,
    title: snapshot?.title ?? state.title ?? "(untitled issue)",
    status: finalStatus,
    createdAt: toIso(state.createdMs),
    startedAt: toIso(state.firstStartedMs),
    completedAt: toIso(completedAtMs),
    leadTimeDays: roundNullable(leadDaysRaw),
    cycleTimeDays: roundNullable(cycleDaysRaw),
    reopened: state.reopened,
    cycleId,
  };

  return { row, leadDaysRaw, cycleDaysRaw };
}

interface ProcessedIssueEvents {
  readonly states: Map<string, IssueTimelineState>;
  readonly earliestEventMs: number | null;
}

function processIssueEvents(events: ReadonlyArray<TriEvent>): ProcessedIssueEvents {
  const sortedEvents = [...events].sort((left, right) => {
    const timeComparison = left.createdAt.localeCompare(right.createdAt);

    if (timeComparison !== 0) {
      return timeComparison;
    }

    return left.seq - right.seq;
  });

  const states = new Map<string, IssueTimelineState>();
  let earliestEventMs: number | null = null;

  for (const event of sortedEvents) {
    if (event.entityType !== "issue") {
      continue;
    }

    const timeMs = parseTime(event.createdAt);

    if (timeMs === null) {
      continue;
    }

    if (earliestEventMs === null || timeMs < earliestEventMs) {
      earliestEventMs = timeMs;
    }

    let state = states.get(event.entityId);

    if (state === undefined) {
      state = createTimelineState(event.entityId);
      states.set(event.entityId, state);
    }

    const payload = decodeEventPayload(event.payloadJson);

    if (payload.identifier !== undefined) {
      state.identifier = payload.identifier;
    }

    if (payload.title !== undefined) {
      state.title = payload.title;
    }

    if (payload.cycleId !== undefined) {
      state.cycleId = payload.cycleId;
    }

    if (state.createdMs === null) {
      state.createdMs = timeMs;
    }

    state.lastEventMs = timeMs;

    const lowerAction = event.action.toLowerCase();
    const isCreated = lowerAction.includes("created") || lowerAction === "create";
    let nextStatus = statusFromPayload(payload);

    if (nextStatus === null) {
      if (lowerAction.includes("reopened")) {
        nextStatus = "todo";
      } else if (lowerAction.includes("closed") || lowerAction.includes("completed")) {
        nextStatus = "done";
      }
    }

    if (isCreated) {
      state.createdMs = timeMs;
      applyStatus(state, nextStatus ?? "backlog", timeMs);
    } else if (nextStatus !== null) {
      applyStatus(state, nextStatus, timeMs);
    }
  }

  return { states, earliestEventMs };
}

function weekStartForMs(ms: number): string {
  const date = new Date(ms);
  const day = date.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;

  const mondayMs = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() - daysSinceMonday,
  );

  return new Date(mondayMs).toISOString().slice(0, 10);
}

export function computeMetrics(
  events: ReadonlyArray<TriEvent>,
  issues: ReadonlyArray<MetricsIssueSnapshot> = [],
  options: MetricsOptions = {},
): LocalMetricsReport {
  const { states, earliestEventMs } = processIssueEvents(events);
  const rawRows: RawMetricRow[] = [];

  if (issues.length > 0) {
    for (const snapshot of issues) {
      let state = states.get(snapshot.id);

      if (state === undefined) {
        state = createTimelineState(snapshot.id);
        state.identifier = snapshot.identifier;
        state.title = snapshot.title;
        state.status = snapshot.status;
      }

      rawRows.push(buildMetricRow(state, snapshot));
    }
  } else {
    for (const state of states.values()) {
      rawRows.push(buildMetricRow(state, undefined));
    }
  }

  const rows: IssueMetricRow[] = [];
  const leadDaysList: number[] = [];
  const cycleDaysList: number[] = [];

  for (const rawRow of rawRows) {
    rows.push(rawRow.row);

    if (rawRow.row.status !== "done") {
      continue;
    }

    if (rawRow.leadDaysRaw !== null) {
      leadDaysList.push(rawRow.leadDaysRaw);
    }

    if (rawRow.cycleDaysRaw !== null) {
      cycleDaysList.push(rawRow.cycleDaysRaw);
    }
  }

  rows.sort(
    (left, right) =>
      left.identifier.localeCompare(right.identifier) || left.id.localeCompare(right.id),
  );

  let completedCount = 0;
  const weekCounts = new Map<string, number>();
  let completedWithTimes = 0;

  for (const row of rows) {
    if (row.status === "done") {
      completedCount += 1;
    }

    if (row.status !== "done" || row.completedAt === null) {
      continue;
    }

    const completedMs = parseTime(row.completedAt);

    if (completedMs === null) {
      continue;
    }

    const weekStart = weekStartForMs(completedMs);

    weekCounts.set(weekStart, (weekCounts.get(weekStart) ?? 0) + 1);
    completedWithTimes += 1;
  }

  const statusBreakdown: StatusCountRow[] = [];

  for (const status of ISSUE_STATUSES) {
    let count = 0;

    for (const row of rows) {
      if (row.status === status) {
        count += 1;
      }
    }

    statusBreakdown.push({ status, count });
  }

  const cycleProgressMap = new Map<string, { completed: number; total: number }>();

  for (const row of rows) {
    if (row.cycleId === null) {
      continue;
    }

    const entry = cycleProgressMap.get(row.cycleId) ?? { completed: 0, total: 0 };

    entry.total += 1;

    if (row.status === "done") {
      entry.completed += 1;
    }

    cycleProgressMap.set(row.cycleId, entry);
  }

  const cycleProgress: CycleProgressRow[] = [];
  const cycleKeys = [...cycleProgressMap.keys()].sort((left, right) => left.localeCompare(right));
  let cycleCompletedTotal = 0;

  for (const cycleId of cycleKeys) {
    const entry = cycleProgressMap.get(cycleId);

    if (entry === undefined) {
      continue;
    }

    cycleProgress.push({
      cycleId,
      completed: entry.completed,
      total: entry.total,
    });
    cycleCompletedTotal += entry.completed;
  }

  const cycleCount = cycleProgress.length;
  const cycleVelocity = cycleCount > 0 ? round1(cycleCompletedTotal / cycleCount) : null;

  const weekEntries = [...weekCounts.entries()].sort((left, right) =>
    left[0].localeCompare(right[0]),
  );

  const throughputByWeek: ThroughputWeekRow[] = [];

  for (const [weekStart, completed] of weekEntries) {
    throughputByWeek.push({ weekStart, completed });
  }

  const generatedAt = options.now ?? new Date().toISOString();
  const parsedNow = Date.parse(generatedAt);
  const nowMs = Number.isNaN(parsedNow) ? Date.now() : parsedNow;

  const elapsedWeeks =
    earliestEventMs === null ? 0 : Math.max(1 / 7, (nowMs - earliestEventMs) / (7 * DAY_MS));

  const throughputPerWeek = elapsedWeeks > 0 ? round1(completedWithTimes / elapsedWeeks) : 0;

  return {
    generatedAt,
    projectKey: options.projectKey ?? null,
    eventsAnalyzed: events.length,
    totalIssues: rows.length,
    completedCount,
    leadTimeMedianDays: roundNullable(percentile(leadDaysList, 50)),
    leadTimeP85Days: roundNullable(percentile(leadDaysList, 85)),
    cycleTimeMedianDays: roundNullable(percentile(cycleDaysList, 50)),
    cycleTimeP85Days: roundNullable(percentile(cycleDaysList, 85)),
    throughputPerWeek,
    cycleCount,
    cycleVelocity,
    cycleProgress,
    statusBreakdown,
    throughputByWeek,
    issues: rows,
  };
}

export function loadLocalMetrics(cwd = process.cwd(), now?: string): LocalMetricsReport {
  const config = readLocalConfig(cwd);
  const events = readEvents(cwd);
  const issues = listLocalIssues(cwd);
  const projectKey = config?.projectKey;
  const options: MetricsOptions = now === undefined ? { projectKey } : { projectKey, now };

  return computeMetrics(events, issues, options);
}

function formatNullableNumber(value: number | null, suffix = ""): string {
  if (value === null) {
    return "-";
  }

  return `${value}${suffix}`;
}

function escapeMarkdownCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function csvCell(value: string | number | boolean | null): string {
  if (value === null) {
    return "";
  }

  const text = String(value);

  if (/[",\n\r]/u.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }

  return text;
}

export function formatMetricsTable(report: LocalMetricsReport): string {
  const heading =
    report.projectKey === null ? "Triathlon metrics" : `Triathlon metrics (${report.projectKey})`;

  const lines: string[] = [
    heading,
    `Generated: ${report.generatedAt}`,
    `Events analyzed: ${report.eventsAnalyzed}`,
    `Total issues: ${report.totalIssues}`,
    `Completed issues: ${report.completedCount}`,
    `Lead time: median ${formatNullableNumber(report.leadTimeMedianDays, "d")}, p85 ${formatNullableNumber(report.leadTimeP85Days, "d")}`,
    `Cycle time: median ${formatNullableNumber(report.cycleTimeMedianDays, "d")}, p85 ${formatNullableNumber(report.cycleTimeP85Days, "d")}`,
    `Throughput: ${report.throughputPerWeek} issues / week`,
    `Cycle velocity: ${formatNullableNumber(report.cycleVelocity, " issues / cycle")} (${report.cycleCount} cycles)`,
    "",
    "Status breakdown:",
  ];

  for (const row of report.statusBreakdown) {
    lines.push(`  ${row.status.padEnd(12, " ")} ${row.count}`);
  }

  if (report.throughputByWeek.length > 0) {
    lines.push("", "Weekly throughput:");

    for (const row of report.throughputByWeek) {
      lines.push(`  ${row.weekStart}  ${row.completed}`);
    }
  }

  if (report.cycleProgress.length > 0) {
    lines.push("", "Cycle progress:");

    for (const row of report.cycleProgress) {
      lines.push(`  ${row.cycleId}  ${row.completed}/${row.total}`);
    }
  }

  if (report.issues.length > 0) {
    lines.push("", "Issues:", "  IDENTIFIER  STATUS       LEAD(d)  CYCLE(d)  REOPENED  TITLE");

    for (const issue of report.issues) {
      lines.push(
        `  ${issue.identifier.padEnd(10, " ")}  ${issue.status.padEnd(11, " ")}  ${formatNullableNumber(issue.leadTimeDays).padStart(7, " ")}  ${formatNullableNumber(issue.cycleTimeDays).padStart(8, " ")}  ${issue.reopened ? "yes" : "no"}      ${issue.title}`,
      );
    }
  }

  return lines.join("\n");
}

export function formatMetricsJson(report: LocalMetricsReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatMetricsCsv(report: LocalMetricsReport): string {
  const rows: Array<readonly [string, string | number | boolean | null]> = [
    ["generated_at", report.generatedAt],
    ["project_key", report.projectKey],
    ["events_analyzed", report.eventsAnalyzed],
    ["total_issues", report.totalIssues],
    ["completed_count", report.completedCount],
    ["lead_time_median_days", report.leadTimeMedianDays],
    ["lead_time_p85_days", report.leadTimeP85Days],
    ["cycle_time_median_days", report.cycleTimeMedianDays],
    ["cycle_time_p85_days", report.cycleTimeP85Days],
    ["throughput_per_week", report.throughputPerWeek],
    ["cycle_count", report.cycleCount],
    ["cycle_velocity", report.cycleVelocity],
  ];

  for (const row of report.statusBreakdown) {
    rows.push([`status_${row.status}`, row.count]);
  }

  for (const row of report.throughputByWeek) {
    rows.push([`throughput_week_${row.weekStart}`, row.completed]);
  }

  for (const row of report.cycleProgress) {
    rows.push([`cycle_${row.cycleId}_completed`, row.completed]);
    rows.push([`cycle_${row.cycleId}_total`, row.total]);
  }

  const lines = ["metric,value"];

  for (const [metric, value] of rows) {
    lines.push(`${csvCell(metric)},${csvCell(value)}`);
  }

  return lines.join("\n");
}

export function formatMetricsMarkdown(report: LocalMetricsReport): string {
  const title =
    report.projectKey === null
      ? "# Triathlon Metrics Report"
      : `# Triathlon Metrics Report — ${report.projectKey}`;

  const lines: string[] = [
    title,
    "",
    `- **Generated:** ${report.generatedAt}`,
    `- **Events analyzed:** ${report.eventsAnalyzed}`,
    `- **Total issues:** ${report.totalIssues}`,
    `- **Completed issues:** ${report.completedCount}`,
    "",
    "## Summary",
    "",
    "| Metric | Value |",
    "| --- | ---: |",
    `| Lead time median | ${formatNullableNumber(report.leadTimeMedianDays, " days")} |`,
    `| Lead time p85 | ${formatNullableNumber(report.leadTimeP85Days, " days")} |`,
    `| Cycle time median | ${formatNullableNumber(report.cycleTimeMedianDays, " days")} |`,
    `| Cycle time p85 | ${formatNullableNumber(report.cycleTimeP85Days, " days")} |`,
    `| Throughput | ${report.throughputPerWeek} issues / week |`,
    `| Cycle velocity | ${formatNullableNumber(report.cycleVelocity, " issues / cycle")} (${report.cycleCount} cycles) |`,
    "",
    "## Status Breakdown",
    "",
    "| Status | Count |",
    "| --- | ---: |",
  ];

  for (const row of report.statusBreakdown) {
    lines.push(`| ${row.status} | ${row.count} |`);
  }

  if (report.throughputByWeek.length > 0) {
    lines.push("", "## Weekly Throughput", "", "| Week starting | Completed |", "| --- | ---: |");

    for (const row of report.throughputByWeek) {
      lines.push(`| ${row.weekStart} | ${row.completed} |`);
    }
  }

  if (report.cycleProgress.length > 0) {
    lines.push(
      "",
      "## Cycle Progress",
      "",
      "| Cycle | Completed | Total |",
      "| --- | ---: | ---: |",
    );

    for (const row of report.cycleProgress) {
      lines.push(`| ${row.cycleId} | ${row.completed} | ${row.total} |`);
    }
  }

  if (report.issues.length > 0) {
    lines.push(
      "",
      "## Issues",
      "",
      "| Identifier | Title | Status | Lead (d) | Cycle (d) | Reopened |",
      "| --- | --- | --- | ---: | ---: | --- |",
    );

    for (const issue of report.issues) {
      lines.push(
        `| ${issue.identifier} | ${escapeMarkdownCell(issue.title)} | ${issue.status} | ${formatNullableNumber(issue.leadTimeDays)} | ${formatNullableNumber(issue.cycleTimeDays)} | ${issue.reopened ? "yes" : "no"} |`,
      );
    }
  }

  return lines.join("\n");
}

export function formatMetrics(report: LocalMetricsReport, format: MetricsFormat): string {
  switch (format) {
    case "json":
      return formatMetricsJson(report);
    case "csv":
      return formatMetricsCsv(report);
    case "md":
      return formatMetricsMarkdown(report);
    case "table":
      return formatMetricsTable(report);
    default:
      return formatMetricsTable(report);
  }
}
