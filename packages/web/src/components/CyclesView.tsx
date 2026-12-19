import { CalendarRange, ChevronDown, ChevronRight, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Cycle, CycleStatus, Issue } from "@triathlon/protocol";
import { createCycle, deleteCycle, getState, rolloverCycle, useAppState } from "../lib/store";
import { issueStatusLabel, Spinner, StatusIcon } from "./ui";

interface CyclesViewProps {
  activeProjectId: string | null;
  onOpenIssue: (issueId: string) => void;
}

interface CycleIssueStats {
  issues: Issue[];
  done: number;
  total: number;
}

interface CycleGroup {
  status: CycleStatus;
  cycles: Cycle[];
}

const CYCLE_STATUS_ORDER: CycleStatus[] = ["active", "upcoming", "completed"];

function parseCycleStatus(value: string): CycleStatus | null {
  for (const status of CYCLE_STATUS_ORDER) {
    if (status === value) return status;
  }

  return null;
}

function cycleStatusLabel(status: CycleStatus): string {
  switch (status) {
    case "active":
      return "Active";
    case "upcoming":
      return "Upcoming";
    case "completed":
      return "Completed";
    default:
      return status;
  }
}

function cycleStatusTone(status: CycleStatus): string {
  switch (status) {
    case "active":
      return "bg-accent-soft text-accent";
    case "upcoming":
      return "bg-elevated text-muted";
    case "completed":
      return "bg-success-soft text-success";
    default:
      return "bg-elevated text-muted";
  }
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);

  next.setDate(next.getDate() + days);

  return next;
}

function isoDateInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function dateInputToIso(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();

  return parsed.toISOString();
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatCycleRange(startsAt: string, endsAt: string): string {
  return `${formatShortDate(startsAt)} – ${formatShortDate(endsAt)}`;
}

export function CyclesView({ activeProjectId, onOpenIssue }: CyclesViewProps) {
  const state = useAppState();
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [showNewCycle, setShowNewCycle] = useState(false);
  const [projectId, setProjectId] = useState(activeProjectId ?? state.projects[0]?.id ?? "");
  const [name, setName] = useState("");
  const [startsOn, setStartsOn] = useState(() => isoDateInput(new Date()));
  const [endsOn, setEndsOn] = useState(() => isoDateInput(addDays(new Date(), 14)));
  const [status, setStatus] = useState<CycleStatus>("active");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [rollingCycleId, setRollingCycleId] = useState<string | null>(null);

  useEffect(() => {
    if (activeProjectId !== null) {
      setProjectId(activeProjectId);

      return;
    }

    const firstProject = state.projects[0];

    if (projectId.length === 0 && firstProject !== undefined) {
      setProjectId(firstProject.id);
    }
  }, [activeProjectId, projectId, state.projects]);

  const visibleCycles = useMemo(() => {
    const list: Cycle[] = [];

    for (const cycle of state.cycles) {
      if (activeProjectId !== null && cycle.projectId !== activeProjectId) continue;

      list.push(cycle);
    }

    return list;
  }, [state.cycles, activeProjectId]);

  const issuesByCycle = useMemo(() => {
    const map = new Map<string, CycleIssueStats>();

    for (const issue of state.issues) {
      if (issue.cycleId === null) continue;

      const stats = map.get(issue.cycleId);

      if (stats === undefined) {
        map.set(issue.cycleId, {
          issues: [issue],
          done: issue.status === "done" ? 1 : 0,
          total: 1,
        });

        continue;
      }

      stats.issues.push(issue);
      stats.total += 1;

      if (issue.status === "done") stats.done += 1;
    }

    for (const stats of map.values()) {
      stats.issues.sort((left, right) => left.identifier.localeCompare(right.identifier));
    }

    return map;
  }, [state.issues]);

  const cycleGroups = useMemo(() => {
    const groups: CycleGroup[] = [
      { status: "active", cycles: [] },
      { status: "upcoming", cycles: [] },
      { status: "completed", cycles: [] },
    ];

    for (const cycle of visibleCycles) {
      const group = groups.find((item) => item.status === cycle.status);

      if (group !== undefined) group.cycles.push(cycle);
    }

    for (const group of groups) {
      group.cycles.sort((left, right) => right.startsAt.localeCompare(left.startsAt));
    }

    return groups.filter((group) => group.cycles.length > 0);
  }, [visibleCycles]);

  async function handleCreateCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedName = name.trim();

    if (trimmedName.length === 0) {
      setFormError("Cycle name is required.");

      return;
    }

    if (projectId.length === 0) {
      setFormError("Select a project.");

      return;
    }

    if (startsOn.length === 0 || endsOn.length === 0) {
      setFormError("Start and end dates are required.");

      return;
    }

    const startsAt = dateInputToIso(startsOn);
    const endsAt = dateInputToIso(endsOn);

    if (endsAt <= startsAt) {
      setFormError("End date must be after start date.");

      return;
    }

    setSubmitting(true);
    setFormError(null);

    const created = await createCycle({
      projectId,
      name: trimmedName,
      startsAt,
      endsAt,
      status,
    });

    setSubmitting(false);

    if (created === null) {
      setFormError(getState().error ?? "Failed to create cycle.");

      return;
    }

    setName("");
    setShowNewCycle(false);
    setExpandedCycleId(created.id);
  }

  async function handleRollover(cycleId: string) {
    setRollingCycleId(cycleId);
    await rolloverCycle(cycleId);
    setRollingCycleId(null);
  }

  async function handleDelete(cycle: Cycle) {
    const confirmed = window.confirm(
      `Delete ${cycle.name}? Issues in this cycle will be unassigned.`,
    );

    if (!confirmed) return;

    const deleted = await deleteCycle(cycle.id);

    if (deleted && expandedCycleId === cycle.id) setExpandedCycleId(null);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <h1 className="text-[13px] font-semibold text-fg">Cycles</h1>
        <span className="rounded-full bg-elevated px-2 py-0.5 text-[10.5px] text-muted tabular-nums">
          {visibleCycles.length}
        </span>
        <div className="flex-1" />
        <button
          type="button"
          className="btn btn-primary h-7 px-2.5 text-[11.5px]"
          disabled={state.projects.length === 0}
          onClick={() => setShowNewCycle((open) => !open)}
        >
          <Plus size={13} />
          New cycle
        </button>
      </div>

      {showNewCycle && (
        <form
          onSubmit={(event) => void handleCreateCycle(event)}
          className="shrink-0 border-b border-line bg-panel px-4 py-3"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="field-label" htmlFor="new-cycle-project">
                Project
              </label>
              <select
                id="new-cycle-project"
                className="field"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                {state.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.key} · {project.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="new-cycle-name">
                Name
              </label>
              <input
                id="new-cycle-name"
                className="field"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Cycle 1"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-cycle-start">
                Starts
              </label>
              <input
                id="new-cycle-start"
                type="date"
                className="field"
                value={startsOn}
                onChange={(event) => setStartsOn(event.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-cycle-end">
                Ends
              </label>
              <input
                id="new-cycle-end"
                type="date"
                className="field"
                value={endsOn}
                onChange={(event) => setEndsOn(event.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="new-cycle-status">
                Status
              </label>
              <select
                id="new-cycle-status"
                className="field"
                value={status}
                onChange={(event) => {
                  const next = parseCycleStatus(event.target.value);

                  if (next !== null) setStatus(next);
                }}
              >
                {CYCLE_STATUS_ORDER.map((option) => (
                  <option key={option} value={option}>
                    {cycleStatusLabel(option)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {formError !== null && <p className="mt-2 text-[11px] text-danger">{formError}</p>}

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              className="btn btn-secondary h-7 px-2.5 text-[11.5px]"
              onClick={() => {
                setShowNewCycle(false);
                setFormError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary h-7 px-2.5 text-[11.5px]"
              disabled={submitting}
            >
              {submitting ? <Spinner size={12} /> : <Plus size={12} />}
              Create cycle
            </button>
          </div>
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 pb-10">
        {cycleGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-elevated text-dim">
              <CalendarRange size={18} />
            </span>
            <p className="text-xs text-muted">No cycles yet. Create one to plan the next sprint.</p>
          </div>
        ) : (
          cycleGroups.map((group) => (
            <section key={group.status} className="mt-3 first:mt-0">
              <div className="mb-1.5 flex items-center gap-1.5 px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-dim">
                  {cycleStatusLabel(group.status)}
                </span>
                <span className="rounded-full bg-elevated px-1.5 text-[10px] text-dim tabular-nums">
                  {group.cycles.length}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {group.cycles.map((cycle) => {
                  const stats: CycleIssueStats = issuesByCycle.get(cycle.id) ?? {
                    issues: [],
                    done: 0,
                    total: 0,
                  };

                  const expanded = expandedCycleId === cycle.id;

                  const progress =
                    stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;

                  return (
                    <div key={cycle.id} className="card overflow-hidden">
                      <div className="flex items-center gap-2 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedCycleId(expanded ? null : cycle.id)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          aria-expanded={expanded}
                        >
                          {expanded ? (
                            <ChevronDown size={13} className="shrink-0 text-dim" />
                          ) : (
                            <ChevronRight size={13} className="shrink-0 text-dim" />
                          )}
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex items-center gap-2">
                              <span className="truncate text-[12.5px] font-medium text-fg">
                                {cycle.name}
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${cycleStatusTone(cycle.status)}`}
                              >
                                {cycleStatusLabel(cycle.status)}
                              </span>
                            </span>
                            <span className="flex items-center gap-1.5 text-[10.5px] text-dim">
                              <span>{formatCycleRange(cycle.startsAt, cycle.endsAt)}</span>
                              <span>·</span>
                              <span className="tabular-nums">
                                {stats.done}/{stats.total} done
                              </span>
                            </span>
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {cycle.status !== "completed" && (
                            <button
                              type="button"
                              className="btn btn-secondary h-7 px-2 text-[11px]"
                              disabled={rollingCycleId === cycle.id}
                              onClick={() => void handleRollover(cycle.id)}
                            >
                              {rollingCycleId === cycle.id ? (
                                <Spinner size={12} />
                              ) : (
                                <RefreshCw size={12} />
                              )}
                              Rollover unfinished
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon h-7 w-7 hover:text-danger"
                            aria-label={`Delete ${cycle.name}`}
                            onClick={() => void handleDelete(cycle)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="px-3 pb-2.5">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      </div>

                      {expanded && (
                        <div className="border-t border-line bg-app px-3 py-2">
                          {stats.issues.length === 0 ? (
                            <p className="py-2 text-xs text-dim">
                              No issues assigned to this cycle yet.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              {stats.issues.map((issue) => (
                                <button
                                  key={issue.id}
                                  type="button"
                                  onClick={() => onOpenIssue(issue.id)}
                                  className="flex min-h-[32px] items-center gap-2 rounded-md px-2 py-1 text-left text-[12px] text-muted transition-colors hover:bg-hover hover:text-fg"
                                >
                                  <StatusIcon status={issue.status} size={13} />
                                  <span className="shrink-0 font-mono text-[10.5px] text-dim">
                                    {issue.identifier}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                                  <span className="shrink-0 text-[10px] text-dim">
                                    {issueStatusLabel(issue.status)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
