import { parsePatchFiles } from "@pierre/diffs";
import type { DiffLineAnnotation, FileDiffMetadata } from "@pierre/diffs";
import { FileDiff, WorkerPoolContextProvider } from "@pierre/diffs/react";
import { ChevronDown, ChevronRight, Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { PrDiffFile, PrReviewComment } from "@triathlon/protocol";
import { formatRelativeTime } from "../lib/format";
import { Markdown } from "./Markdown";

export interface DraftLineComment {
  id: string;
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  body: string;
}

const DIFF_POOL_OPTIONS = {
  workerFactory: () =>
    new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), {
      type: "module",
    }),
  poolSize: 2,
};

const DIFF_HIGHLIGHTER_OPTIONS = {
  theme: {
    light: "pierre-light",
    dark: "pierre-dark",
  },
};

interface FileEntry {
  file: PrDiffFile;
  metadata: FileDiffMetadata | null;
}

type PrAnnotationData =
  | { kind: "existing"; comment: PrReviewComment }
  | { kind: "draft"; draft: DraftLineComment };

interface HoveredDiffLine {
  lineNumber: number;
  side: "deletions" | "additions";
}

interface PrDiffViewerProps {
  files: readonly PrDiffFile[];
  diffText: string;
  comments: readonly PrReviewComment[];
  drafts: readonly DraftLineComment[];
  onAddDraft: (path: string, line: number, side: "LEFT" | "RIGHT") => void;
  onChangeDraft: (draftId: string, body: string) => void;
  onRemoveDraft: (draftId: string) => void;
}

function useDocumentTheme(): "dark" | "light" {
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.dataset.theme === "light" ? "light" : "dark");
    const observer = new MutationObserver(sync);

    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    sync();

    return () => observer.disconnect();
  }, []);

  return theme;
}

function fileStatusLabel(status: string): string {
  switch (status.toLowerCase()) {
    case "added":
    case "new":
      return "A";
    case "removed":
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    case "copied":
      return "C";
    default:
      return "M";
  }
}

function fileStatusClass(status: string): string {
  switch (status.toLowerCase()) {
    case "added":
    case "new":
      return "bg-success-soft text-success";
    case "removed":
    case "deleted":
      return "bg-danger-soft text-danger";
    case "renamed":
    case "copied":
      return "bg-warning-soft text-warning";
    default:
      return "bg-accent-soft text-accent";
  }
}

function resolveFileMetadata(
  file: PrDiffFile,
  parsed: Map<string, FileDiffMetadata>,
): FileDiffMetadata | null {
  const direct = parsed.get(file.filename);

  if (direct !== undefined) return direct;

  if (file.previousFilename !== null) {
    const previous = parsed.get(file.previousFilename);

    if (previous !== undefined) return previous;
  }

  const patchText = file.patch;

  if (patchText !== null && patchText.trim().length > 0) {
    const normalizedPatch = patchText.startsWith("diff --git")
      ? patchText
      : `diff --git a/${file.filename} b/${file.filename}\n--- a/${file.filename}\n+++ b/${file.filename}\n${patchText}`;

    try {
      const patches = parsePatchFiles(normalizedPatch);

      for (const patch of patches) {
        const first = patch.files[0];

        if (first !== undefined) return first;
      }
    } catch {
      return null;
    }
  }

  return null;
}

interface FileCardProps {
  index: number;
  entry: FileEntry;
  collapsed: boolean;
  onToggleCollapse: () => void;
  theme: "dark" | "light";
  diffStyle: "unified" | "split";
  comments: readonly PrReviewComment[];
  drafts: readonly DraftLineComment[];
  onAddDraft: (path: string, line: number, side: "LEFT" | "RIGHT") => void;
  onChangeDraft: (draftId: string, body: string) => void;
  onRemoveDraft: (draftId: string) => void;
}

function FileCard({
  index,
  entry,
  collapsed,
  onToggleCollapse,
  theme,
  diffStyle,
  comments,
  drafts,
  onAddDraft,
  onChangeDraft,
  onRemoveDraft,
}: FileCardProps) {
  const filename = entry.file.filename;
  const metadata = entry.metadata;
  const patchText = entry.file.patch;

  const options = useMemo(
    () => ({
      diffStyle,
      themeType: theme,
      disableFileHeader: true,
      overflow: "scroll" as const,
      enableGutterUtility: true,
    }),
    [diffStyle, theme],
  );

  const lineAnnotations = useMemo(() => {
    const list: DiffLineAnnotation<PrAnnotationData>[] = [];

    for (const comment of comments) {
      if (comment.path !== filename) continue;

      list.push({
        side: comment.side === "LEFT" ? "deletions" : "additions",
        lineNumber: comment.line ?? 0,
        metadata: { kind: "existing", comment },
      });
    }

    for (const draft of drafts) {
      if (draft.path !== filename) continue;

      list.push({
        side: draft.side === "LEFT" ? "deletions" : "additions",
        lineNumber: draft.line,
        metadata: { kind: "draft", draft },
      });
    }

    return list;
  }, [comments, drafts, filename]);

  function renderAnnotation(annotation: DiffLineAnnotation<PrAnnotationData>): ReactNode {
    if (annotation.metadata.kind === "existing") {
      const comment = annotation.metadata.comment;

      return (
        <div className="mx-2 my-1.5 rounded-md border border-line bg-panel px-3 py-2 text-[12px] shadow-sm">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-[10.5px] text-dim">
            <span className="font-medium text-fg">{comment.author}</span>
            <span>{formatRelativeTime(comment.createdAt)}</span>
            <span className="font-mono">
              {comment.path}:{comment.line ?? "file"}
            </span>
            {comment.inReplyToId !== null && <span>reply</span>}
          </div>
          <Markdown className="text-[12px]">{comment.body}</Markdown>
        </div>
      );
    }

    const draft = annotation.metadata.draft;

    return (
      <div className="mx-2 my-1.5 rounded-md border border-accent/50 bg-panel px-3 py-2 text-[12px] shadow-sm">
        <div className="mb-1.5 flex items-center gap-2 text-[10.5px] text-dim">
          <span className="font-medium text-accent">Draft comment</span>
          <span className="font-mono">
            {draft.path}:{draft.line} · {draft.side}
          </span>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onRemoveDraft(draft.id)}
            className="btn btn-ghost h-5 w-5 p-0"
            aria-label="Remove draft comment"
          >
            <X size={12} />
          </button>
        </div>
        <textarea
          value={draft.body}
          onChange={(event) => onChangeDraft(draft.id, event.target.value)}
          rows={3}
          placeholder="Write a review comment in Markdown…"
          className="field text-[12px]"
          autoFocus={draft.body.length === 0}
        />
        <div className="mt-1 text-[10px] text-dim">Included when you submit the review.</div>
      </div>
    );
  }

  function renderGutter(getHoveredLine: () => HoveredDiffLine | undefined): ReactNode {
    return (
      <button
        type="button"
        title="Add review comment on this line"
        onClick={() => {
          const hovered = getHoveredLine();

          if (hovered === undefined) return;

          onAddDraft(filename, hovered.lineNumber, hovered.side === "deletions" ? "LEFT" : "RIGHT");
        }}
        className="flex h-5 w-5 items-center justify-center rounded bg-accent text-accent-fg shadow-sm transition-transform hover:scale-105"
      >
        <Plus size={12} />
      </button>
    );
  }

  return (
    <div
      id={`pr-file-${index}`}
      className="scroll-mt-4 overflow-hidden rounded-lg border border-line bg-panel"
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        className="flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left text-[11.5px] transition-colors hover:bg-hover"
      >
        {collapsed ? (
          <ChevronRight size={13} className="shrink-0 text-dim" />
        ) : (
          <ChevronDown size={13} className="shrink-0 text-dim" />
        )}
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${fileStatusClass(entry.file.status)}`}
        >
          {fileStatusLabel(entry.file.status)}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono font-medium text-fg">
          {entry.file.previousFilename !== null &&
          entry.file.previousFilename !== entry.file.filename
            ? `${entry.file.previousFilename} → ${entry.file.filename}`
            : entry.file.filename}
        </span>
        <span className="shrink-0 tabular-nums text-[10.5px] text-success">
          +{entry.file.additions}
        </span>
        <span className="shrink-0 tabular-nums text-[10.5px] text-danger">
          −{entry.file.deletions}
        </span>
      </button>

      {!collapsed && (
        <div className="border-t border-line">
          {metadata !== null ? (
            <div className="w-full overflow-x-auto text-[12px]">
              <FileDiff
                fileDiff={metadata}
                options={options}
                lineAnnotations={lineAnnotations}
                renderAnnotation={renderAnnotation}
                renderGutterUtility={renderGutter}
              />
            </div>
          ) : patchText !== null && patchText.trim().length > 0 ? (
            <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-muted">
              {patchText}
            </pre>
          ) : (
            <div className="px-3 py-4 text-[11.5px] text-dim">
              No textual diff available for this file.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PrDiffViewer({
  files,
  diffText,
  comments,
  drafts,
  onAddDraft,
  onChangeDraft,
  onRemoveDraft,
}: PrDiffViewerProps) {
  const theme = useDocumentTheme();

  const [diffStyle, setDiffStyle] = useState<"unified" | "split">(() =>
    window.innerWidth >= 1100 ? "split" : "unified",
  );

  const [collapsedIndexes, setCollapsedIndexes] = useState<number[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const parsedByPath = useMemo(() => {
    const map = new Map<string, FileDiffMetadata>();

    if (diffText.trim().length === 0) return map;

    try {
      const patches = parsePatchFiles(diffText);

      for (const patch of patches) {
        for (const parsedFile of patch.files) {
          map.set(parsedFile.name, parsedFile);

          if (parsedFile.prevName !== undefined) map.set(parsedFile.prevName, parsedFile);
        }
      }
    } catch {
      // Malformed diffs fall back to per-file patches below.
    }

    return map;
  }, [diffText]);

  const entries = useMemo(() => {
    const list: FileEntry[] = [];

    for (const file of files) {
      list.push({ file, metadata: resolveFileMetadata(file, parsedByPath) });
    }

    return list;
  }, [files, parsedByPath]);

  const totals = useMemo(() => {
    let added = 0;
    let removed = 0;

    for (const entry of entries) {
      added += entry.file.additions;
      removed += entry.file.deletions;
    }

    return { added, removed };
  }, [entries]);

  if (entries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-dim">
        No file changes in this pull request.
      </div>
    );
  }

  const allCollapsed = entries.every((_, index) => collapsedIndexes.includes(index));

  function toggleAll() {
    setCollapsedIndexes(allCollapsed ? [] : entries.map((_, index) => index));
  }

  function toggleFile(index: number) {
    setCollapsedIndexes((previous) =>
      previous.includes(index) ? previous.filter((item) => item !== index) : [...previous, index],
    );
  }

  function jumpToFile(index: number) {
    setSelectedIndex(index);
    const element = document.getElementById(`pr-file-${index}`);

    if (element !== null) element.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <WorkerPoolContextProvider
      poolOptions={DIFF_POOL_OPTIONS}
      highlighterOptions={DIFF_HIGHLIGHTER_OPTIONS}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-[11.5px] text-muted">
          <div className="flex items-center gap-2.5 tabular-nums">
            <span>
              {entries.length} {entries.length === 1 ? "file" : "files"}
            </span>
            <span className="text-success">+{totals.added}</span>
            <span className="text-danger">−{totals.removed}</span>
            <span className="text-[10.5px] text-dim">
              Hover a line number and click + to comment
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md border border-line bg-elevated p-0.5">
              <button
                type="button"
                onClick={() => setDiffStyle("unified")}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  diffStyle === "unified" ? "bg-active text-fg" : "text-muted hover:text-fg"
                }`}
              >
                Unified
              </button>
              <button
                type="button"
                onClick={() => setDiffStyle("split")}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  diffStyle === "split" ? "bg-active text-fg" : "text-muted hover:text-fg"
                }`}
              >
                Split
              </button>
            </div>

            <button
              type="button"
              onClick={toggleAll}
              className="btn btn-ghost h-6 px-2 text-[11px]"
            >
              {allCollapsed ? "Expand all" : "Collapse all"}
            </button>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <aside className="sticky top-0 hidden max-h-[calc(100vh-220px)] w-[230px] shrink-0 overflow-y-auto rounded-lg border border-line bg-panel p-1.5 lg:block">
            <div className="px-1.5 pb-1.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-dim">
              Changed files
            </div>
            <div className="flex flex-col gap-0.5">
              {entries.map((entry, index) => (
                <button
                  key={`${entry.file.filename}-${index}`}
                  type="button"
                  onClick={() => jumpToFile(index)}
                  className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left font-mono text-[10.5px] transition-colors ${
                    selectedIndex === index
                      ? "bg-active text-fg"
                      : "text-muted hover:bg-hover hover:text-fg"
                  }`}
                  title={entry.file.filename}
                >
                  <span
                    className={`shrink-0 rounded px-1 text-[9px] font-semibold ${fileStatusClass(entry.file.status)}`}
                  >
                    {fileStatusLabel(entry.file.status)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{entry.file.filename}</span>
                  <span className="shrink-0 text-success">+{entry.file.additions}</span>
                  <span className="shrink-0 text-danger">-{entry.file.deletions}</span>
                </button>
              ))}
            </div>
          </aside>

          <div className="min-w-0 flex-1">
            <div className="mb-2 flex gap-1.5 overflow-x-auto lg:hidden">
              {entries.map((entry, index) => (
                <button
                  key={`${entry.file.filename}-mobile-${index}`}
                  type="button"
                  onClick={() => jumpToFile(index)}
                  className="shrink-0 rounded border border-line bg-elevated px-2 py-1 font-mono text-[10px] text-muted"
                >
                  {entry.file.filename}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3">
              {entries.map((entry, index) => (
                <FileCard
                  key={`${entry.file.filename}-${index}`}
                  index={index}
                  entry={entry}
                  collapsed={collapsedIndexes.includes(index)}
                  onToggleCollapse={() => toggleFile(index)}
                  theme={theme}
                  diffStyle={diffStyle}
                  comments={comments}
                  drafts={drafts}
                  onAddDraft={onAddDraft}
                  onChangeDraft={onChangeDraft}
                  onRemoveDraft={onRemoveDraft}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </WorkerPoolContextProvider>
  );
}
