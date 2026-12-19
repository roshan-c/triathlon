import {
  CalendarRange,
  CircleAlert,
  CircleDot,
  ExternalLink,
  FileText,
  GitPullRequest,
  Inbox,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Issue } from "@triathlon/protocol";
import { AuthGate } from "./components/AuthGate";
import { CommandPalette } from "./components/CommandPalette";
import { CyclesView } from "./components/CyclesView";
import { DocumentsView } from "./components/DocumentsView";
import { InboxView } from "./components/InboxView";
import { IssuesView } from "./components/IssuesView";
import { NewIssueModal } from "./components/NewIssueModal";
import { PrsView } from "./components/PrsView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { BrandMark } from "./components/ui";
import { isDemoMode } from "./lib/demo";
import { isEditableEventTarget } from "./lib/format";
import { init, setError, useAppState } from "./lib/store";
import type { View } from "./lib/store";
import { applyTheme, readStoredTheme } from "./lib/theme";
import type { ThemeMode } from "./lib/theme";

function readInitialDocId(): string | null {
  return new URLSearchParams(window.location.search).get("doc");
}

function readInitialView(): View {
  return readInitialDocId() !== null ? "documents" : "issues";
}

function DemoBanner() {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 border-b border-line bg-accent-soft px-3 py-1.5 text-[11px] text-muted">
      <span className="font-medium text-fg">Interactive Demo (read-only)</span>
      <span className="text-dim">—</span>
      <a
        href="https://github.com/roshan-c/triathlon"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
      >
        Self-host on Cloudflare
        <ExternalLink size={10} />
      </a>
    </div>
  );
}

function DemoRoot() {
  useEffect(() => {
    void init();
  }, []);

  return <Workspace />;
}

function Workspace() {
  const state = useAppState();
  const [view, setView] = useState<View>(readInitialView);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [issueQuery, setIssueQuery] = useState("");
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [selectedPrId, setSelectedPrId] = useState<string | null>(null);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(readInitialDocId);
  const [newIssueOpen, setNewIssueOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (activeProjectId === null) return;

    const exists = state.projects.some((project) => project.id === activeProjectId);

    if (!exists) setActiveProjectId(null);
  }, [activeProjectId, state.projects]);

  const openNewIssue = useCallback(() => {
    if (state.projects.length === 0) {
      setView("settings");

      return;
    }

    setNewIssueOpen(true);
  }, [state.projects.length]);

  const handleQueryChange = useCallback((value: string) => {
    setIssueQuery(value);
    setView("issues");
  }, []);

  const handleViewChange = useCallback((nextView: View) => {
    setView(nextView);

    if (nextView === "issues") setSelectedIssueId(null);

    if (nextView === "prs") setSelectedPrId(null);
  }, []);

  const handleIssueCreated = useCallback((issue: Issue) => {
    setNewIssueOpen(false);
    setIssueQuery("");
    setActiveProjectId((current) => (current === null ? null : issue.projectId));
    setView("issues");
    setSelectedIssueId(issue.id);
  }, []);

  const handleProjectChange = useCallback((projectId: string | null) => {
    setActiveProjectId(projectId);
    setSelectedIssueId(null);
    setSelectedPrId(null);
    setSelectedDocumentId(null);
  }, []);

  const openIssue = useCallback((issueId: string) => {
    setView("issues");
    setSelectedIssueId(issueId);
  }, []);

  const openPr = useCallback((prId: string) => {
    setView("prs");
    setSelectedPrId(prId);
  }, []);

  const openDocument = useCallback((docId: string) => {
    setView("documents");
    setSelectedDocumentId(docId);
  }, []);

  let unreadInboxCount = 0;

  for (const item of state.inbox) {
    const sameProject =
      activeProjectId === null || item.projectId === null || item.projectId === activeProjectId;

    if (sameProject && item.readAt === null) unreadInboxCount += 1;
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);

        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (isEditableEventTarget(event.target)) return;

      if (event.key === "c" && !newIssueOpen && !paletteOpen) {
        event.preventDefault();
        openNewIssue();

        return;
      }

      if (event.key === "/" && !paletteOpen) {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [newIssueOpen, paletteOpen, openNewIssue]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-app text-fg">
      {isDemoMode() && <DemoBanner />}
      <div className="flex min-h-0 flex-1">
        <Sidebar
          view={view}
          onViewChange={handleViewChange}
          activeProjectId={activeProjectId}
          onProjectChange={handleProjectChange}
          onNewIssue={openNewIssue}
          query={issueQuery}
          onQueryChange={handleQueryChange}
          theme={theme}
          onToggleTheme={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-sidebar px-2.5 md:hidden">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
              <BrandMark size={14} />
            </span>

            <select
              value={activeProjectId ?? "all"}
              onChange={(event) =>
                handleProjectChange(event.target.value === "all" ? null : event.target.value)
              }
              aria-label="Active project"
              className="field h-8 w-[104px] shrink-0 text-[11.5px]"
            >
              <option value="all">All projects</option>
              {state.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>

            <div className="flex-1" />

            <button
              type="button"
              onClick={() => handleViewChange("inbox")}
              className={`btn btn-icon relative h-8 w-8 shrink-0 ${view === "inbox" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Inbox"
            >
              <Inbox size={15} />
              {unreadInboxCount > 0 && (
                <span className="absolute -right-1 -top-1 min-w-[15px] rounded-full bg-accent px-1 text-center text-[9px] font-semibold leading-[15px] text-accent-fg">
                  {unreadInboxCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleViewChange("issues")}
              className={`btn btn-icon h-8 w-8 shrink-0 ${view === "issues" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Issues"
            >
              <CircleDot size={15} />
            </button>
            <button
              type="button"
              onClick={() => handleViewChange("cycles")}
              className={`btn btn-icon h-8 w-8 shrink-0 ${view === "cycles" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Cycles"
            >
              <CalendarRange size={15} />
            </button>
            <button
              type="button"
              onClick={() => handleViewChange("prs")}
              className={`btn btn-icon h-8 w-8 shrink-0 ${view === "prs" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Pull requests"
            >
              <GitPullRequest size={15} />
            </button>
            <button
              type="button"
              onClick={() => handleViewChange("documents")}
              className={`btn btn-icon h-8 w-8 shrink-0 ${view === "documents" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Documents"
            >
              <FileText size={15} />
            </button>
            <button
              type="button"
              onClick={() => handleViewChange("settings")}
              className={`btn btn-icon h-8 w-8 shrink-0 ${view === "settings" ? "btn-secondary" : "btn-ghost"}`}
              aria-label="Settings"
            >
              <Settings size={15} />
            </button>
            <button
              type="button"
              onClick={openNewIssue}
              className="btn btn-primary btn-icon h-8 w-8 shrink-0"
              aria-label="New issue"
            >
              <Plus size={15} />
            </button>
          </header>

          {state.error !== null && (
            <div className="flex shrink-0 items-center gap-2 border-b border-danger/30 bg-danger-soft px-4 py-2 text-xs text-danger">
              <CircleAlert size={14} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{state.error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="rounded p-0.5 hover:bg-danger/10"
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

          <main className="min-h-0 flex-1 overflow-hidden">
            {view === "inbox" && (
              <InboxView
                activeProjectId={activeProjectId}
                onOpenIssue={openIssue}
                onOpenPr={openPr}
                onOpenDocument={openDocument}
              />
            )}

            {view === "cycles" && (
              <CyclesView activeProjectId={activeProjectId} onOpenIssue={openIssue} />
            )}

            {view === "issues" && (
              <IssuesView
                activeProjectId={activeProjectId}
                query={issueQuery}
                onQueryChange={handleQueryChange}
                selectedIssueId={selectedIssueId}
                onSelectIssue={setSelectedIssueId}
                onOpenPr={openPr}
                onOpenDocument={openDocument}
                onNewIssue={openNewIssue}
                keyboardEnabled={!newIssueOpen && !paletteOpen}
              />
            )}

            {view === "prs" && (
              <PrsView
                activeProjectId={activeProjectId}
                selectedPrId={selectedPrId}
                onSelectPr={setSelectedPrId}
                onOpenIssue={openIssue}
              />
            )}

            {view === "documents" && (
              <DocumentsView
                activeProjectId={activeProjectId}
                selectedDocumentId={selectedDocumentId}
                onSelectDocument={setSelectedDocumentId}
                onOpenIssue={openIssue}
              />
            )}

            {view === "settings" && <SettingsView />}
          </main>
        </div>
      </div>

      {newIssueOpen && (
        <NewIssueModal
          projects={state.projects}
          defaultProjectId={activeProjectId}
          onClose={() => setNewIssueOpen(false)}
          onCreated={handleIssueCreated}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          issues={state.issues}
          documents={state.documents}
          pullRequests={state.pullRequests}
          theme={theme}
          onClose={() => setPaletteOpen(false)}
          onNewIssue={openNewIssue}
          onSwitchView={handleViewChange}
          onOpenIssue={openIssue}
          onOpenDocument={openDocument}
          onOpenPr={openPr}
          onToggleTheme={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
        />
      )}
    </div>
  );
}

export function App() {
  if (isDemoMode()) return <DemoRoot />;

  return (
    <AuthGate>
      <Workspace />
    </AuthGate>
  );
}
