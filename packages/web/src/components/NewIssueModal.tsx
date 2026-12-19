import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type {
  CreateIssueInput,
  Issue,
  IssuePriority,
  IssueStatus,
  Project,
} from "@triathlon/protocol";
import { useImagePasteDrop } from "../lib/attachments";
import { createIssue, getState } from "../lib/store";
import {
  ISSUE_PRIORITY_ORDER,
  ISSUE_STATUS_ORDER,
  issuePriorityLabel,
  issueStatusLabel,
  parseIssuePriority,
  parseIssueStatus,
  Spinner,
} from "./ui";

interface NewIssueModalProps {
  projects: Project[];
  defaultProjectId: string | null;
  onClose: () => void;
  onCreated: (issue: Issue) => void;
}

export function NewIssueModal({
  projects,
  defaultProjectId,
  onClose,
  onCreated,
}: NewIssueModalProps) {
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [bodyMd, setBodyMd] = useState("");
  const [status, setStatus] = useState<IssueStatus>("todo");
  const [priority, setPriority] = useState<IssuePriority>("none");
  const [labelsText, setLabelsText] = useState("");
  const [githubSyncEnabled, setGithubSyncEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const imagePasteDrop = useImagePasteDrop(bodyMd, setBodyMd, setError);

  useEffect(() => {
    titleInputRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();

    if (trimmedTitle.length === 0) {
      setError("Title is required.");

      return;
    }

    if (projectId.length === 0) {
      setError("Select a project.");

      return;
    }

    const labels: string[] = [];

    for (const raw of labelsText.split(",")) {
      const label = raw.trim();

      if (label.length > 0 && !labels.includes(label)) labels.push(label);
    }

    setSubmitting(true);
    setError(null);

    const input: CreateIssueInput = {
      projectId,
      title: trimmedTitle,
      bodyMd,
      status,
      priority,
      labels,
      githubSyncEnabled,
    };

    const created = await createIssue(input);

    setSubmitting(false);

    if (created === null) {
      setError(getState().error ?? "Failed to create issue.");

      return;
    }

    onCreated(created);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 p-4 backdrop-blur-sm sm:pt-[10vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="card w-full max-w-xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">New issue</h2>
            <p className="text-[11px] text-dim">Capture a task for yourself or a coding agent.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-icon"
            aria-label="Close new issue dialog"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4 p-4">
          <div>
            <label className="field-label" htmlFor="new-issue-project">
              Project
            </label>
            <select
              id="new-issue-project"
              className="field"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.key} · {project.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="new-issue-title">
              Title
            </label>
            <input
              id="new-issue-title"
              ref={titleInputRef}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Issue title"
              className="field"
            />
          </div>

          <div>
            <label className="field-label" htmlFor="new-issue-body">
              Description (Markdown)
            </label>
            <textarea
              id="new-issue-body"
              value={bodyMd}
              onChange={(event) => setBodyMd(event.target.value)}
              onPaste={imagePasteDrop.onPaste}
              onDragOver={imagePasteDrop.onDragOver}
              onDrop={imagePasteDrop.onDrop}
              placeholder="Add context, acceptance criteria, or links…"
              rows={5}
              className="field"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label" htmlFor="new-issue-status">
                Status
              </label>
              <select
                id="new-issue-status"
                className="field"
                value={status}
                onChange={(event) => {
                  const next = parseIssueStatus(event.target.value);

                  if (next !== null) setStatus(next);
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
              <label className="field-label" htmlFor="new-issue-priority">
                Priority
              </label>
              <select
                id="new-issue-priority"
                className="field"
                value={priority}
                onChange={(event) => {
                  const next = parseIssuePriority(event.target.value);

                  if (next !== null) setPriority(next);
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

          <div>
            <label className="field-label" htmlFor="new-issue-labels">
              Labels
            </label>
            <input
              id="new-issue-labels"
              value={labelsText}
              onChange={(event) => setLabelsText(event.target.value)}
              placeholder="ui, bug, github (comma separated)"
              className="field"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-line bg-elevated px-3 py-2.5 text-xs text-muted">
            <input
              type="checkbox"
              checked={githubSyncEnabled}
              onChange={(event) => setGithubSyncEnabled(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>
              <span className="block font-medium text-fg">Sync with GitHub Issues</span>
              <span className="block text-[11px] text-dim">
                Mirror updates to the project&apos;s linked GitHub repository.
              </span>
            </span>
          </label>

          {error !== null && (
            <div className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={onClose} className="btn btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting && <Spinner size={13} />}
              Create issue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
