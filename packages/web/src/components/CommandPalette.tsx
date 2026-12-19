import {
  CalendarRange,
  CircleDot,
  FileText,
  GitPullRequest,
  Inbox,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Document, Issue, PullRequest, SearchHit } from "@triathlon/protocol";
import { searchWorkspace } from "../lib/api";
import type { View } from "../lib/store";
import type { ThemeMode } from "../lib/theme";
import { Spinner } from "./ui";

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

type PaletteIconKind =
  | "action"
  | "new-issue"
  | "settings"
  | "theme"
  | "inbox"
  | "cycles"
  | "issue"
  | "document"
  | "pr"
  | "comment";

interface PaletteItem {
  id: string;
  label: string;
  detail: string;
  snippet?: string;
  kind: "action" | "issue" | "document" | "pr" | "search";
  icon: PaletteIconKind;
  run: () => void;
}

function paletteIcon(icon: PaletteIconKind, theme: ThemeMode) {
  switch (icon) {
    case "new-issue":
      return <Plus size={13} />;
    case "settings":
      return <Settings size={13} />;
    case "theme":
      return theme === "dark" ? <Sun size={13} /> : <Moon size={13} />;
    case "inbox":
      return <Inbox size={13} />;
    case "cycles":
      return <CalendarRange size={13} />;
    case "issue":
      return <CircleDot size={13} />;
    case "document":
      return <FileText size={13} />;
    case "pr":
      return <GitPullRequest size={13} />;
    case "comment":
      return <MessageSquare size={13} />;
    default:
      return <Search size={13} />;
  }
}

function searchHitDetail(hit: SearchHit): string {
  switch (hit.entityType) {
    case "issue":
      return "Issue";
    case "comment":
      return "Comment";
    case "document":
      return "Document";
    case "pr":
      return "PR";
    default:
      return "Search";
  }
}

function searchHitIcon(hit: SearchHit): PaletteIconKind {
  switch (hit.entityType) {
    case "issue":
      return "issue";
    case "comment":
      return "comment";
    case "document":
      return "document";
    case "pr":
      return "pr";
    default:
      return "action";
  }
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
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();

    if (trimmed.length < 2) {
      setSearchHits([]);
      setSearching(false);

      return;
    }

    let cancelled = false;

    setSearching(true);

    const timer = window.setTimeout(() => {
      async function runSearch() {
        try {
          const hits = await searchWorkspace(trimmed);

          if (!cancelled) setSearchHits(hits);
        } catch {
          if (!cancelled) setSearchHits([]);
        } finally {
          if (!cancelled) setSearching(false);
        }
      }

      void runSearch();
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const localItems = useMemo<PaletteItem[]>(() => {
    const all: PaletteItem[] = [
      {
        id: "act-new-issue",
        label: "New Issue",
        detail: "C",
        kind: "action",
        icon: "new-issue",
        run: () => {
          onClose();
          onNewIssue();
        },
      },
      {
        id: "act-inbox",
        label: "Go to Inbox",
        detail: "View",
        kind: "action",
        icon: "inbox",
        run: () => {
          onClose();
          onSwitchView("inbox");
        },
      },
      {
        id: "act-cycles",
        label: "Go to Cycles",
        detail: "View",
        kind: "action",
        icon: "cycles",
        run: () => {
          onClose();
          onSwitchView("cycles");
        },
      },
      {
        id: "act-issues",
        label: "Go to Issues",
        detail: "View",
        kind: "action",
        icon: "action",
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
        icon: "action",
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
        icon: "action",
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
        icon: "settings",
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
        icon: "theme",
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
        icon: "issue",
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
        icon: "document",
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
        icon: "pr",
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

  function openSearchHit(hit: SearchHit) {
    if (hit.entityType === "issue") {
      onOpenIssue(hit.entityId);

      return;
    }

    if (hit.entityType === "document") {
      onOpenDocument(hit.entityId);

      return;
    }

    if (hit.entityType === "pr") {
      onOpenPr(hit.entityId);

      return;
    }

    const identifier = hit.identifier ?? null;

    if (identifier !== null) {
      const issue = issues.find((item) => item.identifier === identifier);

      if (issue !== undefined) {
        onOpenIssue(issue.id);

        return;
      }
    }

    onSwitchView("issues");
  }

  const searchItems: PaletteItem[] = [];

  for (const hit of searchHits) {
    const label =
      hit.identifier !== undefined && hit.identifier !== null
        ? `${hit.identifier}  ${hit.title}`
        : hit.title;

    searchItems.push({
      id: `fts-${hit.entityType}-${hit.entityId}`,
      label,
      detail: searchHitDetail(hit),
      snippet: hit.snippet,
      kind: "search",
      icon: searchHitIcon(hit),
      run: () => {
        onClose();
        openSearchHit(hit);
      },
    });
  }

  const items = [...localItems, ...searchItems];
  const searchActive = query.trim().length >= 2;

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
          {localItems.length === 0 && !searchActive ? (
            <p className="px-3 py-6 text-center text-xs text-dim">No matching results.</p>
          ) : (
            <>
              {localItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                    idx === activeIndex ? "bg-active text-fg" : "text-muted hover:bg-hover"
                  }`}
                >
                  <span className="shrink-0 text-dim">{paletteIcon(item.icon, theme)}</span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span className="shrink-0 font-mono text-[10px] text-dim">{item.detail}</span>
                </button>
              ))}

              {searchActive && (
                <div className="mt-1">
                  <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-dim">
                    Full-Text Search
                    {searching && <Spinner size={11} />}
                  </div>

                  {searchItems.length === 0 ? (
                    <p className="px-3 py-2 text-[11.5px] text-dim">
                      {searching ? "Searching workspace…" : "No full-text matches."}
                    </p>
                  ) : (
                    searchItems.map((item, idx) => {
                      const itemIndex = localItems.length + idx;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(itemIndex)}
                          onClick={item.run}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                            itemIndex === activeIndex
                              ? "bg-active text-fg"
                              : "text-muted hover:bg-hover"
                          }`}
                        >
                          <span className="shrink-0 text-dim">{paletteIcon(item.icon, theme)}</span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate">{item.label}</span>
                            {item.snippet !== undefined && item.snippet.length > 0 && (
                              <span className="truncate text-[11px] text-dim">{item.snippet}</span>
                            )}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-dim">
                            {item.detail}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
