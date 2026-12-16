import { useSyncExternalStore } from "react";
import type {
  CreateDocumentInput,
  CreateIssueInput,
  CreateProjectInput,
  Document,
  DocumentLink,
  Issue,
  IssueComment,
  Project,
  PullRequest,
  SubmitPrReviewInput,
  SyncResponse,
  UpdateDocumentInput,
  UpdateIssueInput,
  UpdateProjectInput,
  WsDeltaMessage,
} from "@triathlon/protocol";
import * as api from "./api";
import type { MergeMethod } from "./api";

export type View = "issues" | "prs" | "documents" | "settings";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface StoreState {
  authStatus: AuthStatus;
  userLogin: string | null;
  connection: ConnectionStatus;
  seq: number;
  projects: Project[];
  issues: Issue[];
  documents: Document[];
  documentLinks: DocumentLink[];
  pullRequests: PullRequest[];
  error: string | null;
  lastSyncedAt: number | null;
}

const initialState: StoreState = {
  authStatus: "loading",
  userLogin: null,
  connection: "disconnected",
  seq: 0,
  projects: [],
  issues: [],
  documents: [],
  documentLinks: [],
  pullRequests: [],
  error: null,
  lastSyncedAt: null,
};

let state: StoreState = initialState;

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function update(updater: (previous: StoreState) => StoreState): void {
  state = updater(state);
  emit();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): StoreState {
  return state;
}

export function getState(): StoreState {
  return state;
}

export function useAppState(): StoreState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setError(error: string | null): void {
  update((previous) => ({ ...previous, error }));
}

let socket: WebSocket | null = null;

let socketWanted = false;

let reconnectTimer: number | null = null;

let reconnectAttempt = 0;

let syncTimer: number | null = null;

let syncInFlight = false;

let syncQueued = false;

let initPromise: Promise<void> | null = null;

function applySync(response: SyncResponse): void {
  update((previous) => ({
    ...previous,
    seq: response.seq > previous.seq ? response.seq : previous.seq,
    projects: [...response.projects],
    issues: [...response.issues],
    documents: [...response.documents],
    documentLinks: [...response.documentLinks],
    pullRequests: [...response.pullRequests],
    lastSyncedAt: Date.now(),
  }));
}

export function scheduleSync(): void {
  if (state.authStatus !== "authenticated") return;

  if (syncTimer !== null) return;

  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void syncNow();
  }, 120);
}

export async function syncNow(): Promise<void> {
  if (state.authStatus !== "authenticated") return;

  if (syncInFlight) {
    syncQueued = true;

    return;
  }

  syncInFlight = true;

  try {
    const response = await api.getSync(state.seq);

    if (state.authStatus === "authenticated") applySync(response);
  } catch (error) {
    if (state.authStatus === "authenticated") {
      const message = error instanceof Error ? error.message : String(error);
      update((previous) => ({ ...previous, error: `Sync failed: ${message}` }));
    }
  } finally {
    syncInFlight = false;

    if (syncQueued) {
      syncQueued = false;
      scheduleSync();
    }
  }
}

function openSocket(): void {
  if (!socketWanted) return;

  if (socket !== null) return;

  update((previous) => ({ ...previous, connection: "connecting" }));

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const nextSocket = new WebSocket(`${protocol}//${window.location.host}/api/ws`);
  socket = nextSocket;

  nextSocket.onopen = () => {
    if (socket !== nextSocket) return;

    reconnectAttempt = 0;
    update((previous) => ({ ...previous, connection: "connected" }));
    scheduleSync();
  };

  nextSocket.onmessage = (event) => {
    if (socket !== nextSocket) return;

    const raw = String(event.data);

    try {
      // SAFETY: Frames from the Triathlon sync hub are JSON-encoded WsDeltaMessage values.
      const message = JSON.parse(raw) as WsDeltaMessage;

      if (message.type === "delta") {
        scheduleSync();
      } else if (message.type === "ping") {
        nextSocket.send(JSON.stringify({ type: "pong" }));
      }
    } catch {
      // Ignore malformed frames and wait for the next delta.
    }
  };

  nextSocket.onclose = () => {
    if (socket !== nextSocket) return;

    socket = null;
    update((previous) => ({ ...previous, connection: "disconnected" }));

    if (socketWanted && reconnectTimer === null) {
      reconnectAttempt += 1;
      const delay = Math.min(1000 * reconnectAttempt, 5000);

      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        openSocket();
      }, delay);
    }
  };

  nextSocket.onerror = () => {
    // The close handler drives reconnection.
  };
}

export function connectRealtime(): void {
  socketWanted = true;
  openSocket();
}

export function disconnectRealtime(): void {
  socketWanted = false;

  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (syncTimer !== null) {
    window.clearTimeout(syncTimer);
    syncTimer = null;
  }

  const current = socket;

  socket = null;

  if (current !== null) {
    current.onclose = null;
    current.close();
  }

  update((previous) => ({ ...previous, connection: "disconnected" }));
}

async function runInit(): Promise<void> {
  try {
    const me = await api.getAuthMe();

    if (!me.authenticated) {
      update((previous) => ({ ...previous, authStatus: "unauthenticated", userLogin: me.login }));

      return;
    }

    let snapshot: SyncResponse | null = null;
    let initialError: string | null = null;

    try {
      snapshot = await api.getSync(0);
    } catch (error) {
      initialError = error instanceof Error ? error.message : String(error);
    }

    update((previous) => ({
      ...previous,
      authStatus: "authenticated",
      userLogin: me.login,
      seq: snapshot !== null ? Math.max(previous.seq, snapshot.seq) : previous.seq,
      projects: snapshot !== null ? [...snapshot.projects] : previous.projects,
      issues: snapshot !== null ? [...snapshot.issues] : previous.issues,
      documents: snapshot !== null ? [...snapshot.documents] : previous.documents,
      documentLinks: snapshot !== null ? [...snapshot.documentLinks] : previous.documentLinks,
      pullRequests: snapshot !== null ? [...snapshot.pullRequests] : previous.pullRequests,
      lastSyncedAt: snapshot !== null ? Date.now() : previous.lastSyncedAt,
      error: initialError,
    }));

    connectRealtime();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, authStatus: "unauthenticated", error: message }));
  }
}

export function init(): Promise<void> {
  if (initPromise === null) initPromise = runInit();

  return initPromise;
}

export async function signOut(): Promise<void> {
  disconnectRealtime();
  syncInFlight = false;
  syncQueued = false;
  initPromise = null;

  try {
    await api.logout();
  } catch {
    // Local sign-out proceeds even when the server session is already gone.
  }

  update(() => ({ ...initialState, authStatus: "unauthenticated", connection: "disconnected" }));
}

export async function createIssue(input: CreateIssueInput): Promise<Issue | null> {
  try {
    const issue = await api.createIssue(input);

    update((previous) => {
      const exists = previous.issues.some((item) => item.id === issue.id);

      if (exists) {
        return {
          ...previous,
          issues: previous.issues.map((item) => (item.id === issue.id ? issue : item)),
        };
      }

      return { ...previous, issues: [...previous.issues, issue] };
    });
    scheduleSync();

    return issue;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function updateIssue(issueId: string, patch: UpdateIssueInput): Promise<Issue | null> {
  const current = state.issues.find((issue) => issue.id === issueId);

  if (current === undefined) return null;

  const body: UpdateIssueInput = { ...patch };

  const optimistic: Issue = {
    id: current.id,
    projectId: current.projectId,
    number: current.number,
    identifier: current.identifier,
    title: patch.title ?? current.title,
    bodyMd: patch.bodyMd ?? current.bodyMd,
    status: patch.status ?? current.status,
    priority: patch.priority ?? current.priority,
    labels: patch.labels ?? current.labels,
    githubIssueNumber:
      patch.githubIssueNumber !== undefined ? patch.githubIssueNumber : current.githubIssueNumber,
    githubSyncEnabled: patch.githubSyncEnabled ?? current.githubSyncEnabled,
    revision: current.revision,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  };

  update((previous) => ({
    ...previous,
    issues: previous.issues.map((issue) => (issue.id === issueId ? optimistic : issue)),
  }));

  try {
    const updated = await api.updateIssue(issueId, body);

    update((previous) => ({
      ...previous,
      issues: previous.issues.map((issue) => (issue.id === issueId ? updated : issue)),
    }));
    scheduleSync();

    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({
      ...previous,
      issues: previous.issues.map((issue) => (issue.id === issueId ? current : issue)),
      error: message,
    }));

    return null;
  }
}

export async function deleteIssue(issueId: string): Promise<boolean> {
  const previousIssues = state.issues;

  update((previous) => ({
    ...previous,
    issues: previous.issues.filter((issue) => issue.id !== issueId),
  }));

  try {
    await api.deleteIssue(issueId);
    scheduleSync();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, issues: previousIssues, error: message }));

    return false;
  }
}

export async function addIssueComment(
  issueId: string,
  bodyMd: string,
): Promise<IssueComment | null> {
  try {
    const comment = await api.createIssueComment(issueId, bodyMd);
    scheduleSync();

    return comment;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function createProject(input: CreateProjectInput): Promise<Project | null> {
  try {
    const project = await api.createProject(input);

    update((previous) => ({ ...previous, projects: [...previous.projects, project] }));
    scheduleSync();

    return project;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function updateProject(
  projectId: string,
  patch: UpdateProjectInput,
): Promise<Project | null> {
  const current = state.projects.find((project) => project.id === projectId);

  if (current === undefined) return null;

  const optimistic: Project = {
    id: current.id,
    key: patch.key ?? current.key,
    name: patch.name ?? current.name,
    githubRepo: patch.githubRepo !== undefined ? patch.githubRepo : current.githubRepo,
    githubInstallationId:
      patch.githubInstallationId !== undefined
        ? patch.githubInstallationId
        : current.githubInstallationId,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  };

  update((previous) => ({
    ...previous,
    projects: previous.projects.map((project) => (project.id === projectId ? optimistic : project)),
  }));

  try {
    const updated = await api.updateProject(projectId, patch);

    update((previous) => ({
      ...previous,
      projects: previous.projects.map((project) => (project.id === projectId ? updated : project)),
    }));
    scheduleSync();

    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({
      ...previous,
      projects: previous.projects.map((project) => (project.id === projectId ? current : project)),
      error: message,
    }));

    return null;
  }
}

export async function deleteProject(projectId: string): Promise<boolean> {
  const previousState = state;
  const remainingDocIds = new Set<string>();

  for (const document of previousState.documents) {
    if (document.projectId !== projectId) remainingDocIds.add(document.id);
  }

  update((previous) => ({
    ...previous,
    projects: previous.projects.filter((project) => project.id !== projectId),
    issues: previous.issues.filter((issue) => issue.projectId !== projectId),
    documents: previous.documents.filter((document) => document.projectId !== projectId),
    documentLinks: previous.documentLinks.filter((link) => remainingDocIds.has(link.documentId)),
    pullRequests: previous.pullRequests.filter(
      (pullRequest) => pullRequest.projectId !== projectId,
    ),
  }));

  try {
    await api.deleteProject(projectId);
    scheduleSync();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({
      ...previous,
      projects: previousState.projects,
      issues: previousState.issues,
      documents: previousState.documents,
      documentLinks: previousState.documentLinks,
      pullRequests: previousState.pullRequests,
      error: message,
    }));

    return false;
  }
}

export async function refreshDocument(documentId: string): Promise<Document | null> {
  try {
    const document = await api.getDocument(documentId);

    update((previous) => ({
      ...previous,
      documents: previous.documents.map((item) => (item.id === documentId ? document : item)),
    }));

    return document;
  } catch {
    return null;
  }
}

export async function createDocument(input: CreateDocumentInput): Promise<Document | null> {
  try {
    const document = await api.createDocument(input);

    update((previous) => ({ ...previous, documents: [...previous.documents, document] }));
    scheduleSync();

    return document;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function updateDocument(
  documentId: string,
  patch: UpdateDocumentInput,
): Promise<Document | null> {
  const current = state.documents.find((document) => document.id === documentId);

  if (current === undefined) return null;

  const body: UpdateDocumentInput = {
    ...patch,
    revision: patch.revision ?? current.revision,
  };

  const optimistic: Document = {
    id: current.id,
    projectId: current.projectId,
    parentId: patch.parentId !== undefined ? patch.parentId : current.parentId,
    slug: patch.slug ?? current.slug,
    title: patch.title ?? current.title,
    bodyMd: patch.bodyMd ?? current.bodyMd,
    format: patch.format ?? current.format,
    blobKey: patch.blobKey !== undefined ? patch.blobKey : current.blobKey,
    contentType: patch.contentType !== undefined ? patch.contentType : current.contentType,
    byteSize: patch.byteSize !== undefined ? patch.byteSize : current.byteSize,
    revision: current.revision,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString(),
  };

  update((previous) => ({
    ...previous,
    documents: previous.documents.map((document) =>
      document.id === documentId ? optimistic : document,
    ),
  }));

  try {
    const updated = await api.updateDocument(documentId, body);

    update((previous) => ({
      ...previous,
      documents: previous.documents.map((document) =>
        document.id === documentId ? updated : document,
      ),
    }));
    scheduleSync();

    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({
      ...previous,
      documents: previous.documents.map((document) =>
        document.id === documentId ? current : document,
      ),
      error: message,
    }));

    return null;
  }
}

export async function uploadDocument(input: api.UploadDocumentInput): Promise<Document | null> {
  try {
    const document = await api.uploadDocument(input);

    update((previous) => ({ ...previous, documents: [...previous.documents, document] }));
    scheduleSync();

    return document;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function replaceDocumentContent(
  documentId: string,
  content: string | File,
): Promise<Document | null> {
  try {
    const updated = await api.updateDocumentContent(documentId, content);

    update((previous) => ({
      ...previous,
      documents: previous.documents.map((document) =>
        document.id === documentId ? updated : document,
      ),
    }));
    scheduleSync();

    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return null;
  }
}

export async function deleteDocument(documentId: string): Promise<boolean> {
  const previousDocuments = state.documents;
  const previousLinks = state.documentLinks;

  update((previous) => ({
    ...previous,
    documents: previous.documents.filter((document) => document.id !== documentId),
    documentLinks: previous.documentLinks.filter((link) => link.documentId !== documentId),
  }));

  try {
    await api.deleteDocument(documentId);
    scheduleSync();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({
      ...previous,
      documents: previousDocuments,
      documentLinks: previousLinks,
      error: message,
    }));

    return false;
  }
}

export async function linkDocumentIssue(documentId: string, issueId: string): Promise<boolean> {
  const exists = state.documentLinks.some(
    (link) => link.documentId === documentId && link.issueId === issueId,
  );

  if (exists) return true;

  const previousLinks = state.documentLinks;

  update((previous) => ({
    ...previous,
    documentLinks: [...previous.documentLinks, { documentId, issueId }],
  }));

  try {
    await api.linkDocumentIssue(documentId, issueId);
    scheduleSync();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, documentLinks: previousLinks, error: message }));

    return false;
  }
}

export async function unlinkDocumentIssue(documentId: string, issueId: string): Promise<boolean> {
  const previousLinks = state.documentLinks;

  update((previous) => ({
    ...previous,
    documentLinks: previous.documentLinks.filter(
      (link) => !(link.documentId === documentId && link.issueId === issueId),
    ),
  }));

  try {
    await api.unlinkDocumentIssue(documentId, issueId);
    scheduleSync();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, documentLinks: previousLinks, error: message }));

    return false;
  }
}

async function runPrMutation(action: () => Promise<void>): Promise<boolean> {
  try {
    await action();
    await syncNow();

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    update((previous) => ({ ...previous, error: message }));

    return false;
  }
}

export function submitPrReview(prId: string, input: SubmitPrReviewInput): Promise<boolean> {
  return runPrMutation(() => api.submitPrReview(prId, input));
}

export function mergePr(prId: string, method: MergeMethod): Promise<boolean> {
  return runPrMutation(() => api.mergePr(prId, method));
}

export function rebasePr(prId: string): Promise<boolean> {
  return runPrMutation(() => api.rebasePr(prId));
}

export function rerunPrChecks(prId: string): Promise<boolean> {
  return runPrMutation(() => api.rerunPrChecks(prId));
}
