import { Check, Copy, KeyRound, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { ApiTokenInfo, CreateTokenResponse, Project } from "@triathlon/protocol";
import * as api from "../lib/api";
import { formatDateTime, formatRelativeTime, initials } from "../lib/format";
import { createProject, deleteProject, signOut, updateProject, useAppState } from "../lib/store";

interface ProjectFormValues {
  key: string;
  name: string;
  githubRepo: string | null;
  githubInstallationId: number | null;
}

interface ProjectFormProps {
  project?: Project;
  onSubmit: (values: ProjectFormValues) => Promise<boolean>;
  onCancel?: () => void;
}

function installationText(project: Project | undefined): string {
  if (project === undefined) return "";

  if (project.githubInstallationId === null) return "";

  return String(project.githubInstallationId);
}

function ProjectForm({ project, onSubmit, onCancel }: ProjectFormProps) {
  const [keyValue, setKeyValue] = useState(project?.key ?? "");
  const [nameValue, setNameValue] = useState(project?.name ?? "");
  const [repoValue, setRepoValue] = useState(project?.githubRepo ?? "");
  const [installValue, setInstallValue] = useState(installationText(project));

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = keyValue.trim().toUpperCase();
    const name = nameValue.trim();
    const repo = repoValue.trim();
    const installRaw = installValue.trim();

    if (key.length === 0 || name.length === 0) {
      setError("Project key and name are required.");

      return;
    }

    let installationId: number | null = null;

    if (installRaw.length > 0) {
      const parsed = Number(installRaw);

      if (!Number.isFinite(parsed)) {
        setError("GitHub installation ID must be a number.");

        return;
      }

      installationId = parsed;
    }

    setSubmitting(true);
    setError(null);

    const ok = await onSubmit({
      key,
      name,
      githubRepo: repo.length > 0 ? repo : null,
      githubInstallationId: installationId,
    });

    setSubmitting(false);

    if (!ok) {
      setError("Failed to save project. Check the error banner for details.");

      return;
    }

    if (project === undefined) {
      setKeyValue("");
      setNameValue("");
      setRepoValue("");
      setInstallValue("");
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="flex flex-col gap-3 rounded-lg border border-line bg-elevated p-3.5"
    >
      <div className="grid gap-3 sm:grid-cols-[130px_1fr]">
        <div>
          <label className="field-label" htmlFor="project-key">
            Key
          </label>
          <input
            id="project-key"
            value={keyValue}
            onChange={(event) => setKeyValue(event.target.value)}
            placeholder="TRI"
            className="field font-mono uppercase"
          />
        </div>

        <div>
          <label className="field-label" htmlFor="project-name">
            Name
          </label>
          <input
            id="project-name"
            value={nameValue}
            onChange={(event) => setNameValue(event.target.value)}
            placeholder="Triathlon"
            className="field"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="field-label" htmlFor="project-repo">
            GitHub repository
          </label>
          <input
            id="project-repo"
            value={repoValue}
            onChange={(event) => setRepoValue(event.target.value)}
            placeholder="owner/repo"
            className="field font-mono"
          />
        </div>

        <div>
          <label className="field-label" htmlFor="project-installation">
            GitHub installation ID
          </label>
          <input
            id="project-installation"
            value={installValue}
            onChange={(event) => setInstallValue(event.target.value)}
            placeholder="12345678"
            inputMode="numeric"
            className="field font-mono"
          />
        </div>
      </div>

      {error !== null && (
        <div className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        {onCancel !== undefined && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? "Saving…" : project === undefined ? "Create project" : "Save changes"}
        </button>
      </div>
    </form>
  );
}

function TokensSection() {
  const [tokens, setTokens] = useState<ApiTokenInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tokenName, setTokenName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdToken, setCreatedToken] = useState<CreateTokenResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const loadTokens = useCallback(async () => {
    setLoading(true);

    try {
      const list = await api.listTokens();

      setTokens(list);
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  async function handleCreateToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = tokenName.trim();

    if (name.length === 0) return;

    setCreating(true);
    setError(null);
    setCopied(false);

    try {
      const response = await api.createToken({ name });

      setCreatedToken(response);
      setTokenName("");
      await loadTokens();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteToken(token: ApiTokenInfo) {
    const confirmed = window.confirm(`Revoke API token "${token.name}"?`);

    if (!confirmed) return;

    try {
      await api.deleteToken(token.id);
      setTokens((previous) => previous.filter((item) => item.id !== token.id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  async function copyCreatedToken() {
    if (createdToken === null) return;

    try {
      await navigator.clipboard.writeText(createdToken.token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section>
      <div className="mb-3">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
          <KeyRound size={14} />
          Personal API tokens
        </h2>
        <p className="text-[11.5px] text-muted">
          Use a token with{" "}
          <code className="rounded bg-elevated px-1 py-0.5 font-mono text-[10.5px]">
            tri login
          </code>{" "}
          or direct API requests.
        </p>
      </div>

      <form
        onSubmit={(event) => void handleCreateToken(event)}
        className="mb-3 flex flex-wrap items-center gap-2"
      >
        <input
          value={tokenName}
          onChange={(event) => setTokenName(event.target.value)}
          placeholder="Token name (e.g. laptop-cli)"
          aria-label="Token name"
          className="field h-8 max-w-xs text-[12px]"
        />
        <button
          type="submit"
          className="btn btn-primary h-8"
          disabled={creating || tokenName.trim().length === 0}
        >
          <Plus size={13} />
          {creating ? "Creating…" : "Create token"}
        </button>
      </form>

      {createdToken !== null && (
        <div className="mb-3 rounded-lg border border-accent/40 bg-accent-soft p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-fg">
              Token “{createdToken.info.name}” created
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon h-6 w-6"
              onClick={() => setCreatedToken(null)}
              aria-label="Dismiss new token"
            >
              <X size={13} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-md border border-line bg-panel px-2.5 py-1.5 font-mono text-[11.5px] text-fg">
              {createdToken.token}
            </code>
            <button
              type="button"
              className="btn btn-secondary h-7 shrink-0 px-2 text-[11px]"
              onClick={() => void copyCreatedToken()}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <p className="mt-1.5 text-[10.5px] text-muted">
            Copy this token now — it is shown only once. Run{" "}
            <code className="font-mono">tri login</code> and paste it when prompted.
          </p>
        </div>
      )}

      {error !== null && (
        <div className="mb-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
          {error}
        </div>
      )}

      <div className="card overflow-hidden">
        {loading ? (
          <div className="px-3 py-4 text-[11.5px] text-dim">Loading tokens…</div>
        ) : tokens.length === 0 ? (
          <div className="px-3 py-4 text-[11.5px] text-dim">No API tokens yet.</div>
        ) : (
          <div className="divide-y divide-line">
            {tokens.map((token) => (
              <div key={token.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium text-fg">{token.name}</div>
                  <div className="mt-0.5 text-[10.5px] text-dim">
                    Created {formatDateTime(token.createdAt)} ·{" "}
                    {token.lastUsedAt !== null
                      ? `Last used ${formatRelativeTime(token.lastUsedAt)}`
                      : "Never used"}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon h-7 w-7 text-dim hover:text-danger"
                  onClick={() => void handleDeleteToken(token)}
                  aria-label={`Revoke token ${token.name}`}
                  title="Revoke token"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function SettingsView() {
  const state = useAppState();
  const [creatingProject, setCreatingProject] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);

  async function handleCreateProject(values: ProjectFormValues): Promise<boolean> {
    const project = await createProject(values);

    if (project === null) return false;

    setCreatingProject(false);

    return true;
  }

  async function handleUpdateProject(
    projectId: string,
    values: ProjectFormValues,
  ): Promise<boolean> {
    const project = await updateProject(projectId, values);

    if (project === null) return false;

    setEditingProjectId(null);

    return true;
  }

  async function handleDeleteProject(project: Project) {
    const confirmed = window.confirm(
      `Delete project "${project.name}" and all of its issues, documents, and pull requests?`,
    );

    if (!confirmed) return;

    await deleteProject(project.id);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-fg">Settings</h1>
          <p className="mt-1 text-xs text-muted">
            Manage projects, API tokens, and your Triathlon account.
          </p>
        </div>

        <section>
          <div className="mb-3">
            <h2 className="text-[13px] font-semibold text-fg">Account</h2>
            <p className="text-[11.5px] text-muted">Authenticated session for this browser.</p>
          </div>

          <div className="card flex flex-wrap items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">
              {initials(state.userLogin ?? "local")}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-fg">
                {state.userLogin ?? "Local session"}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-dim">
                <ShieldCheck size={12} />
                {state.userLogin !== null ? "Authenticated with GitHub" : "Development mode"}
              </div>
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </section>

        <section>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold text-fg">Projects</h2>
              <p className="text-[11.5px] text-muted">
                Link each project to an <code className="font-mono">owner/repo</code> GitHub
                repository and installation ID.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary h-8"
              onClick={() => setCreatingProject((open) => !open)}
            >
              <Plus size={13} />
              New Project
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {creatingProject && (
              <ProjectForm
                onSubmit={handleCreateProject}
                onCancel={() => setCreatingProject(false)}
              />
            )}

            {state.projects.length === 0 && !creatingProject ? (
              <div className="card px-4 py-6 text-center text-xs text-muted">
                No projects yet. Create one to start tracking issues and pull requests.
              </div>
            ) : (
              state.projects.map((project) => {
                if (editingProjectId === project.id) {
                  return (
                    <ProjectForm
                      key={project.id}
                      project={project}
                      onSubmit={(values) => handleUpdateProject(project.id, values)}
                      onCancel={() => setEditingProjectId(null)}
                    />
                  );
                }

                return (
                  <div key={project.id} className="card flex flex-wrap items-center gap-3 p-3.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-[11px] font-semibold text-accent">
                      {project.key.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[12.5px] font-medium text-fg">
                          {project.name}
                        </span>
                        <span className="font-mono text-[10.5px] text-dim">{project.key}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-dim">
                        <span className="font-mono">
                          {project.githubRepo ?? "No GitHub repo linked"}
                        </span>
                        {project.githubInstallationId !== null && (
                          <span>Installation {project.githubInstallationId}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="btn btn-secondary h-7 px-2 text-[11px]"
                        onClick={() => setEditingProjectId(project.id)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-icon h-7 w-7"
                        onClick={() => void handleDeleteProject(project)}
                        aria-label={`Delete ${project.name}`}
                        title="Delete project"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <TokensSection />
      </div>
    </div>
  );
}
