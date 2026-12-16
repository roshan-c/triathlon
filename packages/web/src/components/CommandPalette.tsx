import {
  CircleDot,
  FileText,
  GitPullRequest,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Document, Issue, PullRequest } from "@triathlon/protocol";
import type { View } from "../lib/store";
import type { ThemeMode } from "../lib/theme";

interface CommandPaletteProps {
  issues: Issue[];
  documents: Document[];
  pullRequests: PullRequest[];
  theme: ThemeMode;
  onClose: () => void;
  onNewIssue: () => void;
  onSwitchView: (view: View) => void;
  onOpenIssue: (issueId: string) => void;
  onOpenDocument: (docId: string) => void;
  onOpenPr: (prId: string) => void;
  onToggleTheme: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  detail: string;
  kind: "action" | "issue" | "document" | "pr";
  run: () => void;
}

export function CommandPalette({
  issues,
  documents,
  pullRequests,
  theme,
  onClose,
  onNewIssue,
  onSwitchView,
  onOpenIssue,
  onOpenDocument,
  onOpenPr,
  onToggleTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo<PaletteItem[]>(() => {
    const all: PaletteItem[] = [
      {
        id: "act-new-issue",
        label: "New Issue",
        detail: "C",
        kind: "action",
        run: () => {
          onClose();
          onNewIssue();
        },
      },
      {
        id: "act-issues",
        label: "Go to Issues",
        detail: "View",
        kind: "action",
        run: () => {
          onClose();
          onSwitchView("issues");
        },
      },
      {
        id: "act-docs",
        label: "Go to Documents",
        detail: "View",
        kind: "action",
        run: () => {
          onClose();
          onSwitchView("documents");
        },
      },
      {
        id: "act-prs",
        label: "Go to Pull Requests",
        detail: "View",
        kind: "action",
        run: () => {
          onClose();
          onSwitchView("prs");
        },
      },
      {
        id: "act-settings",
        label: "Go to Settings",
        detail: "View",
        kind: "action",
        run: () => {
          onClose();
          onSwitchView("settings");
        },
      },
      {
        id: "act-theme",
        label: theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme",
        detail: "Theme",
        kind: "action",
        run: () => {
          onClose();
          onToggleTheme();
        },
      },
    ];

    for (const issue of issues) {
      all.push({
        id: `iss-${issue.id}`,
        label: `${issue.identifier}  ${issue.title}`,
        detail: issue.status.replaceAll("_", " "),
        kind: "issue",
        run: () => {
          onClose();
          onOpenIssue(issue.id);
        },
      });
    }

    for (const doc of documents) {
      all.push({
        id: `doc-${doc.id}`,
        label: doc.title,
        detail: doc.format.toUpperCase(),
        kind: "document",
        run: () => {
          onClose();
          onOpenDocument(doc.id);
        },
      });
    }

    for (const pr of pullRequests) {
      all.push({
        id: `pr-${pr.id}`,
        label: `#${pr.githubNumber}  ${pr.title}`,
        detail: pr.state,
        kind: "pr",
        run: () => {
          onClose();
          onOpenPr(pr.id);
        },
      });
    }

    const q = query.trim().toLowerCase();

    if (q.length === 0) return all.slice(0, 12);

    const matched: PaletteItem[] = [];

    for (const item of all) {
      if (item.label.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q)) {
        matched.push(item);

        if (matched.length >= 12) break;
      }
    }

    return matched;
  }, [
    issues,
    documents,
    pullRequests,
    theme,
    query,
    onClose,
    onNewIssue,
    onSwitchView,
    onOpenIssue,
    onOpenDocument,
    onOpenPr,
    onToggleTheme,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function handleKeyDown(key: string) {
    if (key === "Escape") {
      onClose();

      return;
    }

    if (key === "ArrowDown") {
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));

      return;
    }

    if (key === "ArrowUp") {
      setActiveIndex((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));

      return;
    }

    if (key === "Enter") {
      const selected = items[activeIndex];

      if (selected !== undefined) selected.run();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] overflow-hidden rounded-xl border border-line-strong bg-panel shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <Search size={14} className="shrink-0 text-dim" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "Enter" ||
                event.key === "Escape"
              ) {
                event.preventDefault();
                handleKeyDown(event.key);
              }
            }}
            placeholder="Jump to issue, document, PR, or command…"
            className="w-full bg-transparent text-[13px] text-fg placeholder:text-dim outline-none"
          />
          <kbd className="rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-dim">
            ESC
          </kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-dim">No matching results.</p>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={item.run}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                  idx === activeIndex ? "bg-active text-fg" : "text-muted hover:bg-hover"
                }`}
              >
                <span className="shrink-0 text-dim">
                  {item.kind === "issue" ? (
                    <CircleDot size={13} />
                  ) : item.kind === "document" ? (
                    <FileText size={13} />
                  ) : item.kind === "pr" ? (
                    <GitPullRequest size={13} />
                  ) : item.id === "act-new-issue" ? (
                    <Plus size={13} />
                  ) : item.id === "act-settings" ? (
                    <Settings size={13} />
                  ) : item.id === "act-theme" ? (
                    theme === "dark" ? (
                      <Sun size={13} />
                    ) : (
                      <Moon size={13} />
                    )
                  ) : (
                    <Search size={13} />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-dim">{item.detail}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
