import {
  CalendarRange,
  CircleDot,
  FileText,
  GitPullRequest,
  Inbox,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import type { ReactNode } from "react";
import { isDemoMode } from "../lib/demo";
import type { View } from "../lib/store";
import { signOut, useAppState } from "../lib/store";
import type { ThemeMode } from "../lib/theme";
import { BrandMark } from "./ui";

interface SidebarProps {
  view: View;
  onViewChange: (view: View) => void;
  activeProjectId: string | null;
  onProjectChange: (projectId: string | null) => void;
  onNewIssue: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

interface NavButtonProps {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  badge?: number;
}

function NavButton({ active, onClick, icon, label, badge }: NavButtonProps) {
  const tone = active ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12.5px] font-medium transition-colors ${tone}`}
    >
      <span className="flex h-4 w-4 items-center justify-center">{icon}</span>
      <span className="flex-1 truncate text-left">{label}</span>
      {badge !== undefined && (
        <span
          className={`min-w-[18px] rounded-full px-1.5 py-0.5 text-center text-[10px] font-medium tabular-nums ${
            badge > 0 ? "bg-accent-soft text-accent" : "text-dim"
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export function Sidebar({
  view,
  onViewChange,
  activeProjectId,
  onProjectChange,
  onNewIssue,
  query,
  onQueryChange,
  theme,
  onToggleTheme,
}: SidebarProps) {
  const state = useAppState();
  const demo = isDemoMode();
  let openPrCount = 0;
  let unreadInboxCount = 0;

  for (const pullRequest of state.pullRequests) {
    const sameProject = activeProjectId === null || pullRequest.projectId === activeProjectId;

    if (sameProject && pullRequest.state === "open") openPrCount += 1;
  }

  for (const item of state.inbox) {
    const sameProject =
      activeProjectId === null || item.projectId === null || item.projectId === activeProjectId;

    if (sameProject && item.readAt === null) unreadInboxCount += 1;
  }

  const connectionMeta: Record<typeof state.connection, { label: string; dot: string }> = {
    connected: { label: "Live sync", dot: "bg-success" },
    connecting: { label: "Connecting…", dot: "bg-warning" },
    disconnected: { label: "Offline", dot: "bg-danger" },
  };

  const connectionLabel = demo ? "Demo data" : connectionMeta[state.connection].label;
  const connectionDot = connectionMeta[state.connection].dot;

  const themeLabel = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";

  return (
    <aside className="hidden h-full w-[240px] shrink-0 flex-col border-r border-line bg-sidebar md:flex">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent-soft text-accent">
          <BrandMark size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-semibold leading-tight text-fg">
            Triathlon
          </div>
          <div className="truncate text-[10px] text-dim">Engineering workspace</div>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-2 pt-1">
        <div className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim"
          />
          <input
            id="global-search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search issues…"
            aria-label="Quick search issues"
            className="field h-8 pl-8 pr-12 text-[12px]"
          />
          <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            <span className="kbd">⌘</span>
            <span className="kbd">K</span>
          </span>
        </div>

        <button
          type="button"
          onClick={onNewIssue}
          className="flex h-8 w-full items-center justify-between rounded-md bg-accent px-2.5 text-[12px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
        >
          <span className="flex items-center gap-1.5">
            <Plus size={14} />
            New issue
          </span>
          <span className="kbd border-white/15 bg-white/10 text-white/80">C</span>
        </button>
      </div>

      <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-2">
        <div>
          <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-dim">
            Projects
          </div>
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => onProjectChange(null)}
              className={`flex h-7 items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${
                activeProjectId === null
                  ? "bg-active text-fg"
                  : "text-muted hover:bg-hover hover:text-fg"
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-[4px] border border-line bg-elevated text-[9px] text-muted">
                ∞
              </span>
              <span className="truncate">All Projects</span>
            </button>

            {state.projects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => onProjectChange(project.id)}
                className={`flex h-7 items-center gap-2 rounded-md px-2 text-[12px] transition-colors ${
                  activeProjectId === project.id
                    ? "bg-active text-fg"
                    : "text-muted hover:bg-hover hover:text-fg"
                }`}
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-[4px] bg-accent-soft text-[8.5px] font-semibold text-accent">
                  {project.key.slice(0, 2).toUpperCase()}
                </span>
                <span className="flex-1 truncate text-left">{project.name}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => onViewChange("settings")}
              className="flex h-7 items-center gap-2 rounded-md px-2 text-[11.5px] text-dim transition-colors hover:bg-hover hover:text-fg"
            >
              <Plus size={12} />
              New Project
            </button>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5">
          <NavButton
            active={view === "inbox"}
            onClick={() => onViewChange("inbox")}
            icon={<Inbox size={15} />}
            label="Inbox"
            badge={unreadInboxCount > 0 ? unreadInboxCount : undefined}
          />
          <NavButton
            active={view === "issues"}
            onClick={() => onViewChange("issues")}
            icon={<CircleDot size={15} />}
            label="Issues"
          />
          <NavButton
            active={view === "cycles"}
            onClick={() => onViewChange("cycles")}
            icon={<CalendarRange size={15} />}
            label="Cycles"
          />
          <NavButton
            active={view === "prs"}
            onClick={() => onViewChange("prs")}
            icon={<GitPullRequest size={15} />}
            label="Pull requests"
            badge={openPrCount}
          />
          <NavButton
            active={view === "documents"}
            onClick={() => onViewChange("documents")}
            icon={<FileText size={15} />}
            label="Documents"
          />
          <NavButton
            active={view === "settings"}
            onClick={() => onViewChange("settings")}
            icon={<Settings size={15} />}
            label="Settings"
          />
        </nav>
      </div>

      <div className="border-t border-line px-2 py-2.5">
        <div className="mb-2 flex items-center gap-1.5 px-1 text-[10.5px] text-muted">
          <span
            className={`h-1.5 w-1.5 rounded-full ${connectionDot} ${
              state.connection === "connected" ? "" : "animate-pulse"
            }`}
          />
          <span>{connectionLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-elevated text-[10px] font-semibold text-muted"
            title={state.userLogin ?? "Local session"}
          >
            {(state.userLogin ?? "local").slice(0, 1).toUpperCase()}
          </div>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
            {state.userLogin ?? "Local session"}
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            className="btn btn-ghost btn-icon h-7 w-7"
            aria-label={themeLabel}
            title={themeLabel}
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          {!demo && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="btn btn-ghost btn-icon h-7 w-7"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={14} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
