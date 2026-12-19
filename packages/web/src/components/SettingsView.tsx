import {
  Bell,
  BellOff,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import type {
  ApiTokenInfo,
  CreateTokenResponse,
  GitHubAppInfoResponse,
  GitHubInstalledRepo,
  Project,
  PushConfigResponse,
} from "@triathlon/protocol";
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
  installedRepos: readonly GitHubInstalledRepo[];
  installUrl: string | null;
  onRefreshRepos: () => void;
  onSubmit: (values: ProjectFormValues) => Promise<boolean>;
  onCancel?: () => void;
}

function installationText(project: Project | undefined): string {
  if (project === undefined) return "";

  if (project.githubInstallationId === null) return "";

  return String(project.githubInstallationId);
}

function ProjectForm({
  project,
  installedRepos,
  installUrl,
  onRefreshRepos,
  onSubmit,
  onCancel,
}: ProjectFormProps) {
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

      {installedRepos.length > 0 ? (
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="field-label mb-0" htmlFor="project-repo-select">
              GitHub repository
            </label>
            <div className="flex items-center gap-2">
              {installUrl !== null && (
                <a
                  href={installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                >
                  Add repos on GitHub
                  <ExternalLink size={11} />
                </a>
              )}
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-fg"
                onClick={onRefreshRepos}
              >
                <RefreshCw size={11} />
                Refresh
              </button>
            </div>
          </div>
          <select
            id="project-repo-select"
            value={repoValue}
            onChange={(event) => {
              const selectedFullName = event.target.value;

              setRepoValue(selectedFullName);

              const match = installedRepos.find((item) => item.fullName === selectedFullName);

              setInstallValue(match !== undefined ? String(match.installationId) : "");
            }}
            className="field font-mono"
          >
            <option value="">No GitHub repository</option>
            {installedRepos.map((item) => (
              <option key={item.fullName} value={item.fullName}>
                {item.fullName} {item.isPrivate ? "(private)" : "(public)"}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {installUrl !== null && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-panel px-3 py-2 text-[11.5px] text-muted">
              <span>Install your GitHub App on a repo to pick it here automatically.</span>
              <div className="flex items-center gap-2">
                <a
                  href={installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary h-7 px-2.5 text-[11px]"
                >
                  Install on GitHub
                  <ExternalLink size={11} />
                </a>
                <button
                  type="button"
                  className="btn btn-ghost h-7 px-2 text-[11px]"
                  onClick={onRefreshRepos}
                >
                  <RefreshCw size={11} />
                  Refresh
                </button>
              </div>
            </div>
          )}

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
        </div>
      )}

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

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const normalized = (base64String + padding).replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized);
  const output = new Uint8Array(new ArrayBuffer(binary.length));

  for (let index = 0; index < binary.length; index += 1) {
    output[index] = binary.charCodeAt(index);
  }

  return output;
}

function pushSupportAvailable(): boolean {
  return "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
}

function permissionLabel(permission: string): string {
  if (permission === "granted") return "Allowed";

  if (permission === "denied") return "Blocked";

  if (permission === "default") return "Not requested";

  return "Unsupported";
}

function PushNotificationsSection() {
  const supported = pushSupportAvailable();
  const [config, setConfig] = useState<PushConfigResponse | null>(null);

  const [permission, setPermission] = useState<string>(() =>
    supported ? Notification.permission : "unsupported",
  );

  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);

    try {
      const nextConfig = await api.getPushConfig();

      setConfig(nextConfig);

      if (supported) {
        setPermission(Notification.permission);

        const registration = await navigator.serviceWorker.getRegistration();

        const subscription =
          registration === undefined ? null : await registration.pushManager.getSubscription();

        setSubscribed(subscription !== null);
      }

      setError(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setLoading(false);
    }
  }, [supported]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleEnable() {
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (!supported) {
        throw new Error("Push notifications are not supported in this browser.");
      }

      let activeConfig = config;

      if (activeConfig === null || !activeConfig.enabled || activeConfig.publicKey === null) {
        activeConfig = await api.getPushConfig();
        setConfig(activeConfig);
      }

      if (!activeConfig.enabled || activeConfig.publicKey === null) {
        throw new Error(
          "Push notifications are not configured on the server (missing VAPID keys).",
        );
      }

      const permissionResult =
        Notification.permission === "granted" ? "granted" : await Notification.requestPermission();

      setPermission(Notification.permission);

      if (permissionResult !== "granted") {
        throw new Error("Notification permission was not granted.");
      }

      const registration = await navigator.serviceWorker.getRegistration();

      if (registration === undefined) {
        throw new Error("Service worker is not registered yet. Reload the page and try again.");
      }

      let subscription = await registration.pushManager.getSubscription();

      if (subscription === null) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(activeConfig.publicKey),
        });
      }

      const subscriptionJson = subscription.toJSON();
      const p256dh = subscriptionJson.keys?.p256dh;
      const auth = subscriptionJson.keys?.auth;

      if (p256dh === undefined || auth === undefined) {
        throw new Error("Browser did not return push subscription keys.");
      }

      await api.subscribePush({ endpoint: subscription.endpoint, keys: { p256dh, auth } });

      setSubscribed(true);
      setPermission(Notification.permission);
      setMessage("Push notifications enabled.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (!supported) return;

      const registration = await navigator.serviceWorker.getRegistration();

      const subscription =
        registration === undefined ? null : await registration.pushManager.getSubscription();

      if (subscription !== null) {
        await api.unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }

      setSubscribed(false);
      setMessage("Push notifications disabled.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const result = await api.sendTestPush();

      if (result.sent > 0) {
        setMessage(
          `Sent ${result.sent} test notification${result.sent === 1 ? "" : "s"}${
            result.failed > 0 ? ` (${result.failed} failed)` : ""
          }.`,
        );
      } else {
        setMessage(
          result.failed > 0
            ? `Test push failed for ${result.failed} subscription${result.failed === 1 ? "" : "s"}.`
            : "No push subscriptions registered. Enable push notifications first.",
        );
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  const serverStatus =
    config === null ? "Loading…" : config.enabled ? "Configured" : "Not configured";

  return (
    <section>
      <div className="mb-3">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
          <Bell size={14} />
          Push Notifications
        </h2>
        <p className="text-[11.5px] text-muted">
          Get browser notifications when new inbox items arrive from GitHub webhooks.
        </p>
      </div>

      <div className="card flex flex-col gap-3 p-4">
        <div className="grid gap-2 text-[11.5px] sm:grid-cols-3">
          <div className="rounded-md border border-line bg-panel px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-dim">Permission</div>
            <div className="mt-0.5 font-medium text-fg">
              {permissionLabel(supported ? permission : "unsupported")}
            </div>
          </div>
          <div className="rounded-md border border-line bg-panel px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-dim">Subscription</div>
            <div className="mt-0.5 font-medium text-fg">
              {subscribed ? "Subscribed" : "Not subscribed"}
            </div>
          </div>
          <div className="rounded-md border border-line bg-panel px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-dim">Server</div>
            <div className="mt-0.5 font-medium text-fg">{serverStatus}</div>
          </div>
        </div>

        {!supported && (
          <div className="rounded-md border border-line bg-elevated px-3 py-2 text-[11px] text-muted">
            This browser does not support Web Push notifications.
          </div>
        )}

        {supported && config !== null && !config.enabled && (
          <div className="rounded-md border border-line bg-elevated px-3 py-2 text-[11px] text-muted">
            Push notifications are disabled on the server. Configure VAPID_PUBLIC_KEY and
            VAPID_PRIVATE_KEY to enable them.
          </div>
        )}

        {message !== null && (
          <div className="rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-[11px] text-fg">
            {message}
          </div>
        )}

        {error !== null && (
          <div className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] text-danger">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {subscribed ? (
            <button
              type="button"
              className="btn btn-secondary h-8"
              disabled={busy || loading}
              onClick={() => void handleDisable()}
            >
              <BellOff size={13} />
              {busy ? "Working…" : "Disable Push Notifications"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary h-8"
              disabled={busy || loading || !supported || config?.enabled !== true}
              onClick={() => void handleEnable()}
            >
              <Bell size={13} />
              {busy ? "Working…" : "Enable Push Notifications"}
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary h-8"
            disabled={busy || loading || !supported || config?.enabled !== true}
            onClick={() => void handleTest()}
          >
            <Send size={13} />
            Send Test Notification
          </button>
        </div>
      </div>
    </section>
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
  const [githubApp, setGithubApp] = useState<GitHubAppInfoResponse | null>(null);
  const [syncingProjectId, setSyncingProjectId] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const loadGitHubApp = useCallback(async () => {
    try {
      const info = await api.getGitHubAppInfo();

      setGithubApp(info);
    } catch {
      setGithubApp(null);
    }
  }, []);

  useEffect(() => {
    void loadGitHubApp();
  }, [loadGitHubApp]);

  async function handleSyncProject(project: Project) {
    setSyncingProjectId(project.id);
    setSyncMessage(null);

    try {
      const result = await api.syncProjectGitHub(project.id);

      setSyncMessage(
        `Synced ${project.key}: ${result.syncedPrs} PR(s), ${result.syncedIssues} new issue(s).`,
      );
    } catch (failure) {
      setSyncMessage(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSyncingProjectId(null);
    }
  }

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
                Connect each project to a GitHub repository installed on your GitHub App.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {githubApp?.installUrl !== null && githubApp?.installUrl !== undefined && (
                <a
                  href={githubApp.installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary h-8"
                >
                  Install / Manage on GitHub
                  <ExternalLink size={12} />
                </a>
              )}
              <button
                type="button"
                className="btn btn-primary h-8"
                onClick={() => setCreatingProject((open) => !open)}
              >
                <Plus size={13} />
                New Project
              </button>
            </div>
          </div>

          {syncMessage !== null && (
            <div className="mb-2 rounded-md border border-line bg-elevated px-3 py-2 text-[11.5px] text-fg">
              {syncMessage}
            </div>
          )}

          <div className="flex flex-col gap-2">
            {creatingProject && (
              <ProjectForm
                installedRepos={githubApp?.repos ?? []}
                installUrl={githubApp?.installUrl ?? null}
                onRefreshRepos={() => void loadGitHubApp()}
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
                      installedRepos={githubApp?.repos ?? []}
                      installUrl={githubApp?.installUrl ?? null}
                      onRefreshRepos={() => void loadGitHubApp()}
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
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {project.githubRepo !== null && project.githubInstallationId !== null && (
                        <button
                          type="button"
                          className="btn btn-secondary h-7 px-2 text-[11px]"
                          disabled={syncingProjectId === project.id}
                          onClick={() => void handleSyncProject(project)}
                        >
                          <RefreshCw
                            size={11}
                            className={syncingProjectId === project.id ? "animate-spin" : undefined}
                          />
                          {syncingProjectId === project.id ? "Syncing…" : "Sync now"}
                        </button>
                      )}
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

        <PushNotificationsSection />
      </div>
    </div>
  );
}
