import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Globe,
  Link2,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import type { Document, Issue } from "@triathlon/protocol";
import { useImagePasteDrop } from "../lib/attachments";
import { formatRelativeTime } from "../lib/format";
import {
  createDocument,
  deleteDocument,
  getState,
  linkDocumentIssue,
  refreshDocument,
  unlinkDocumentIssue,
  updateDocument,
  uploadDocument,
  useAppState,
} from "../lib/store";
import { HtmlDocumentViewer } from "./HtmlDocumentViewer";
import { Markdown } from "./Markdown";

interface DocumentsViewProps {
  activeProjectId: string | null;
  selectedDocumentId: string | null;
  onSelectDocument: (documentId: string | null) => void;
  onOpenIssue: (issueId: string) => void;
}

interface DocTreeNode {
  doc: Document;
  children: DocTreeNode[];
}

interface ModeOption {
  value: "edit" | "split" | "preview";
  label: string;
}

const MODE_OPTIONS: ModeOption[] = [
  { value: "edit", label: "Edit" },
  { value: "split", label: "Split" },
  { value: "preview", label: "Preview" },
];

function buildDocumentTree(documents: Document[]): DocTreeNode[] {
  const ids = new Set<string>();

  for (const document of documents) ids.add(document.id);

  const childrenByParent = new Map<string | null, Document[]>();

  for (const document of documents) {
    const parentKey =
      document.parentId !== null && ids.has(document.parentId) ? document.parentId : null;

    const siblings = childrenByParent.get(parentKey) ?? [];

    siblings.push(document);
    childrenByParent.set(parentKey, siblings);
  }

  function build(parentId: string | null, visited: Set<string>): DocTreeNode[] {
    const siblings = childrenByParent.get(parentId) ?? [];
    const nodes: DocTreeNode[] = [];

    for (const document of siblings) {
      if (visited.has(document.id)) continue;

      visited.add(document.id);
      nodes.push({ doc: document, children: build(document.id, visited) });
    }

    nodes.sort((left, right) => left.doc.title.localeCompare(right.doc.title));

    return nodes;
  }

  return build(null, new Set<string>());
}

function saveStatusLabel(saving: boolean, dirty: boolean, saveError: string | null): string {
  return saving
    ? "Saving…"
    : saveError !== null
      ? "Save failed"
      : dirty
        ? "Unsaved changes"
        : "Saved";
}

function saveStatusTone(saving: boolean, dirty: boolean, saveError: string | null): string {
  return saveError !== null
    ? "text-danger"
    : saving
      ? "text-warning"
      : dirty
        ? "text-muted"
        : "text-success";
}

interface DocTreeItemProps {
  node: DocTreeNode;
  depth: number;
  selectedId: string | null;
  collapsedIds: string[];
  onToggle: (documentId: string) => void;
  onSelect: (documentId: string) => void;
}

function DocTreeItem({
  node,
  depth,
  selectedId,
  collapsedIds,
  onToggle,
  onSelect,
}: DocTreeItemProps) {
  const hasChildren = node.children.length > 0;
  const collapsed = collapsedIds.includes(node.doc.id);
  const active = node.doc.id === selectedId;

  return (
    <div>
      <div className="flex items-center" style={{ paddingLeft: `${depth * 12}px` }}>
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggle(node.doc.id)}
            className="flex h-6 w-5 shrink-0 items-center justify-center text-dim hover:text-fg"
            aria-label={collapsed ? "Expand document" : "Collapse document"}
          >
            {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          </button>
        ) : (
          <span className="h-6 w-5 shrink-0" />
        )}

        <button
          type="button"
          onClick={() => onSelect(node.doc.id)}
          className={`flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left text-[12px] transition-colors ${
            active ? "bg-active text-fg" : "text-muted hover:bg-hover hover:text-fg"
          }`}
        >
          {node.doc.format === "markdown" ? (
            <FileText size={13} className="shrink-0 text-dim" />
          ) : (
            <Globe size={13} className="shrink-0 text-accent" />
          )}
          <span className="min-w-0 flex-1 truncate">{node.doc.title}</span>
          {node.doc.format !== "markdown" && (
            <span className="shrink-0 rounded bg-elevated px-1 py-0.2 font-mono text-[9px] uppercase text-dim">
              {node.doc.format}
            </span>
          )}
        </button>
      </div>

      {hasChildren && !collapsed && (
        <div className="mt-0.5 flex flex-col gap-0.5">
          {node.children.map((child) => (
            <DocTreeItem
              key={child.doc.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              collapsedIds={collapsedIds}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface DocumentEditorProps {
  document: Document;
  linkedIssues: Issue[];
  linkableIssues: Issue[];
  onLinkIssue: (issueId: string) => void;
  onUnlinkIssue: (issueId: string) => void;
  onOpenIssue: (issueId: string) => void;
  onDeleted: () => void;
}

function DocumentEditor({
  document,
  linkedIssues,
  linkableIssues,
  onLinkIssue,
  onUnlinkIssue,
  onOpenIssue,
  onDeleted,
}: DocumentEditorProps) {
  const [title, setTitle] = useState(document.title);
  const [bodyMd, setBodyMd] = useState(document.bodyMd);
  const [mode, setMode] = useState<"edit" | "split" | "preview">("split");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [issueToLink, setIssueToLink] = useState("");
  const titleRef = useRef(title);
  const bodyRef = useRef(bodyMd);
  const revisionRef = useRef(document.revision);
  const dirtyRef = useRef(dirty);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const saveNowRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const docId = document.id;

  titleRef.current = title;
  bodyRef.current = bodyMd;
  dirtyRef.current = dirty;

  const saveNow = useCallback(async (): Promise<void> => {
    if (savingRef.current) {
      pendingRef.current = true;

      return;
    }

    savingRef.current = true;
    setSaving(true);
    const snapshotTitle = titleRef.current;
    const snapshotBody = bodyRef.current;

    const updated = await updateDocument(docId, {
      title: snapshotTitle,
      bodyMd: snapshotBody,
      revision: revisionRef.current,
    });

    savingRef.current = false;
    setSaving(false);

    if (updated === null) {
      setSaveError(getState().error ?? "Save failed.");

      return;
    }

    revisionRef.current = updated.revision;
    setSaveError(null);
    const stillSame = titleRef.current === snapshotTitle && bodyRef.current === snapshotBody;

    dirtyRef.current = !stillSame;
    setDirty(!stillSame);

    if (pendingRef.current) {
      pendingRef.current = false;
      window.setTimeout(() => {
        void saveNowRef.current();
      }, 120);
    }
  }, [docId]);

  saveNowRef.current = saveNow;

  useEffect(() => {
    if (!dirty) return;

    const timer = window.setTimeout(() => {
      void saveNow();
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [dirty, title, bodyMd, saveNow]);

  useEffect(() => {
    if (dirtyRef.current || savingRef.current) return;

    const same =
      document.revision === revisionRef.current &&
      document.title === titleRef.current &&
      document.bodyMd === bodyRef.current;

    if (same) return;

    revisionRef.current = document.revision;
    setTitle(document.title);
    setBodyMd(document.bodyMd);
    setDirty(false);
    setSaveError(null);
  }, [document.revision, document.title, document.bodyMd]);

  function handleTitleChange(next: string) {
    titleRef.current = next;
    dirtyRef.current = true;
    setTitle(next);
    setDirty(true);
    setSaveError(null);
  }

  function handleBodyChange(next: string) {
    bodyRef.current = next;
    dirtyRef.current = true;
    setBodyMd(next);
    setDirty(true);
    setSaveError(null);
  }

  function handleLinkIssue() {
    if (issueToLink.length === 0) return;

    onLinkIssue(issueToLink);
    setIssueToLink("");
  }

  async function handleDelete() {
    const confirmed = window.confirm(`Delete "${document.title}"? This cannot be undone.`);

    if (!confirmed) return;

    const deleted = await deleteDocument(document.id);

    if (deleted) onDeleted();
  }

  const imagePasteDrop = useImagePasteDrop(bodyMd, handleBodyChange, setAttachmentError);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={title}
            onChange={(event) => handleTitleChange(event.target.value)}
            aria-label="Document title"
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-1 text-[16px] font-semibold tracking-tight text-fg outline-none transition-colors hover:border-line focus:border-accent focus:bg-input"
          />
          <span
            className={`text-[10.5px] ${saveStatusTone(saving, dirty, saveError)}`}
            title={saveError ?? "Autosaves 1.5s after you stop typing"}
          >
            {saveStatusLabel(saving, dirty, saveError)}
          </span>
          {attachmentError !== null && (
            <span className="text-[10.5px] text-danger">{attachmentError}</span>
          )}
          <button
            type="button"
            className="btn btn-secondary h-7 px-2 text-[11px]"
            onClick={() => void saveNow()}
            disabled={saving}
          >
            <Save size={12} />
            Save
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon h-7 w-7"
            onClick={() => void handleDelete()}
            aria-label="Delete document"
            title="Delete document"
          >
            <Trash2 size={13} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10.5px] text-dim">/{document.slug}</span>
          <div className="flex items-center rounded-md border border-line bg-elevated p-0.5">
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setMode(option.value)}
                className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                  mode === option.value ? "bg-active text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className="text-[10px] text-dim">
            Updated {formatRelativeTime(document.updatedAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-[10.5px] text-dim">
            <Link2 size={11} />
            Linked issues
          </span>

          {linkedIssues.length === 0 ? (
            <span className="text-[10.5px] text-dim">None</span>
          ) : (
            linkedIssues.map((issue) => (
              <span
                key={issue.id}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2 py-0.5 text-[10.5px] text-muted"
              >
                <button
                  type="button"
                  onClick={() => onOpenIssue(issue.id)}
                  className="font-mono hover:text-fg"
                >
                  {issue.identifier}
                </button>
                <span className="max-w-[120px] truncate text-dim">{issue.title}</span>
                <button
                  type="button"
                  onClick={() => onUnlinkIssue(issue.id)}
                  className="text-dim hover:text-danger"
                  aria-label={`Unlink ${issue.identifier}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))
          )}

          {linkableIssues.length > 0 && (
            <span className="flex items-center gap-1">
              <select
                value={issueToLink}
                onChange={(event) => setIssueToLink(event.target.value)}
                className="field h-6 w-40 text-[10.5px]"
                aria-label="Choose issue to link"
              >
                <option value="">Link issue…</option>
                {linkableIssues.map((issue) => (
                  <option key={issue.id} value={issue.id}>
                    {issue.identifier} · {issue.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary h-6 px-2 text-[10.5px]"
                disabled={issueToLink.length === 0}
                onClick={handleLinkIssue}
              >
                Link
              </button>
            </span>
          )}
        </div>
      </div>

      {mode === "preview" && (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {bodyMd.trim().length > 0 ? (
            <Markdown>{bodyMd}</Markdown>
          ) : (
            <p className="text-xs text-dim">Nothing to preview yet.</p>
          )}
        </div>
      )}

      {mode === "edit" && (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <textarea
            value={bodyMd}
            onChange={(event) => handleBodyChange(event.target.value)}
            onPaste={imagePasteDrop.onPaste}
            onDragOver={imagePasteDrop.onDragOver}
            onDrop={imagePasteDrop.onDrop}
            placeholder="Write Markdown…"
            className="min-h-[240px] flex-1 resize-none rounded-lg border border-line bg-input p-3 font-mono text-[12.5px] leading-relaxed text-fg outline-none focus:border-accent"
          />
        </div>
      )}

      {mode === "split" && (
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1">
          <div className="flex min-h-0 flex-col border-b border-line p-3 md:border-b-0 md:border-r">
            <textarea
              value={bodyMd}
              onChange={(event) => handleBodyChange(event.target.value)}
              onPaste={imagePasteDrop.onPaste}
              onDragOver={imagePasteDrop.onDragOver}
              onDrop={imagePasteDrop.onDrop}
              placeholder="Write Markdown…"
              className="min-h-0 flex-1 resize-none rounded-lg border border-line bg-input p-3 font-mono text-[12.5px] leading-relaxed text-fg outline-none focus:border-accent"
            />
          </div>
          <div className="min-h-0 overflow-y-auto p-4">
            {bodyMd.trim().length > 0 ? (
              <Markdown>{bodyMd}</Markdown>
            ) : (
              <p className="text-xs text-dim">Preview appears here.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function DocumentsView({
  activeProjectId,
  selectedDocumentId,
  onSelectDocument,
  onOpenIssue,
}: DocumentsViewProps) {
  const state = useAppState();
  const [collapsedIds, setCollapsedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const projectDocuments = useMemo(() => {
    return state.documents.filter(
      (document) => activeProjectId === null || document.projectId === activeProjectId,
    );
  }, [state.documents, activeProjectId]);

  const tree = useMemo(() => buildDocumentTree(projectDocuments), [projectDocuments]);

  const selectedDoc =
    selectedDocumentId === null
      ? null
      : (projectDocuments.find((document) => document.id === selectedDocumentId) ?? null);

  useEffect(() => {
    if (selectedDocumentId === null) return;

    void refreshDocument(selectedDocumentId);
  }, [selectedDocumentId]);

  useEffect(() => {
    if (selectedDocumentId === null) return;

    if (state.lastSyncedAt === null) return;

    const visible = state.documents.some(
      (document) =>
        document.id === selectedDocumentId &&
        (activeProjectId === null || document.projectId === activeProjectId),
    );

    if (!visible) onSelectDocument(null);
  }, [selectedDocumentId, activeProjectId, state.documents, state.lastSyncedAt, onSelectDocument]);

  const linkedIssues: Issue[] = [];
  const linkableIssues: Issue[] = [];

  if (selectedDoc !== null) {
    const linkedIds = new Set<string>();

    for (const link of state.documentLinks) {
      if (link.documentId === selectedDoc.id) linkedIds.add(link.issueId);
    }

    for (const issue of state.issues) {
      if (issue.projectId !== selectedDoc.projectId) continue;

      if (linkedIds.has(issue.id)) linkedIssues.push(issue);
      else linkableIssues.push(issue);
    }
  }

  async function handleCreateDocument() {
    const projectId = activeProjectId ?? state.projects[0]?.id;

    if (projectId === undefined) {
      setCreateError("Create a project before adding documents.");

      return;
    }

    setCreating(true);
    setCreateError(null);

    const created = await createDocument({
      projectId,
      parentId: null,
      title: "Untitled document",
      bodyMd: "",
    });

    setCreating(false);

    if (created === null) {
      setCreateError(getState().error ?? "Failed to create document.");

      return;
    }

    onSelectDocument(created.id);
  }

  async function handleUploadFiles(files: FileList | File[]) {
    const projectId = activeProjectId ?? state.projects[0]?.id;

    if (projectId === undefined) {
      setCreateError("Create a project before uploading documents.");

      return;
    }

    const fileList = Array.from(files);

    if (fileList.length === 0) return;

    setUploading(true);
    setCreateError(null);
    let lastUploaded: Document | null = null;

    for (const file of fileList) {
      const uploaded = await uploadDocument({ projectId, file });

      if (uploaded === null) {
        setCreateError(getState().error ?? `Failed to upload ${file.name}.`);
      } else {
        lastUploaded = uploaded;
      }
    }

    setUploading(false);

    if (lastUploaded !== null) {
      onSelectDocument(lastUploaded.id);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();

    if (!dragActive) setDragActive(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }

    setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);

    if (event.dataTransfer.files.length > 0) {
      void handleUploadFiles(event.dataTransfer.files);
    }
  }

  function handleLinkIssue(issueId: string) {
    if (selectedDoc === null) return;

    void linkDocumentIssue(selectedDoc.id, issueId);
  }

  function handleUnlinkIssue(issueId: string) {
    if (selectedDoc === null) return;

    void unlinkDocumentIssue(selectedDoc.id, issueId);
  }

  function toggleDoc(documentId: string) {
    setCollapsedIds((previous) =>
      previous.includes(documentId)
        ? previous.filter((item) => item !== documentId)
        : [...previous, documentId],
    );
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col md:flex-row"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragActive && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-elevated px-6 py-4 text-center shadow-lg">
            <Upload size={22} className="text-accent" />
            <p className="text-xs font-medium text-fg">Drop HTML, MHTML, or Markdown files</p>
            <p className="text-[11px] text-muted">Saved pages are stored in Cloudflare R2</p>
          </div>
        </div>
      )}

      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept=".html,.htm,.mhtml,.mht,.md,.markdown"
        className="hidden"
        onChange={(event) => {
          if (event.target.files !== null && event.target.files.length > 0) {
            void handleUploadFiles(event.target.files);
          }

          event.target.value = "";
        }}
      />

      <aside className="flex max-h-52 w-full shrink-0 flex-col border-b border-line bg-sidebar md:max-h-none md:w-[260px] md:border-b-0 md:border-r">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-fg">
            <FileText size={14} />
            Documents
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              disabled={uploading}
              className="btn btn-ghost h-7 px-1.5 text-[11px]"
              title="Upload HTML, MHTML, or Markdown file"
            >
              <Upload size={12} />
              {uploading ? "…" : "Upload"}
            </button>
            <button
              type="button"
              onClick={() => void handleCreateDocument()}
              disabled={creating}
              className="btn btn-ghost h-7 px-1.5 text-[11px]"
              title="Create new Markdown document"
            >
              <FilePlus size={12} />
              New
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {createError !== null && (
            <p className="px-2 py-1 text-[10.5px] text-danger">{createError}</p>
          )}

          {tree.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-dim">No documents yet.</p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {tree.map((node) => (
                <DocTreeItem
                  key={node.doc.id}
                  node={node}
                  depth={0}
                  selectedId={selectedDocumentId}
                  collapsedIds={collapsedIds}
                  onToggle={toggleDoc}
                  onSelect={onSelectDocument}
                />
              ))}
            </div>
          )}
        </div>
      </aside>

      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {selectedDoc === null ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <FileText size={24} className="text-dim" />
            <p className="text-xs text-muted">
              Select a document, create a new one, or drop an HTML / MHTML file anywhere here.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCreateDocument()}
                disabled={creating}
                className="btn btn-primary"
              >
                <Plus size={13} />
                New Markdown Doc
              </button>
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                disabled={uploading}
                className="btn btn-secondary"
              >
                <Upload size={13} />
                {uploading ? "Uploading…" : "Upload HTML / MHTML"}
              </button>
            </div>
          </div>
        ) : selectedDoc.format === "markdown" ? (
          <DocumentEditor
            key={selectedDoc.id}
            document={selectedDoc}
            linkedIssues={linkedIssues}
            linkableIssues={linkableIssues}
            onLinkIssue={handleLinkIssue}
            onUnlinkIssue={handleUnlinkIssue}
            onOpenIssue={onOpenIssue}
            onDeleted={() => onSelectDocument(null)}
          />
        ) : (
          <HtmlDocumentViewer
            key={selectedDoc.id}
            document={selectedDoc}
            linkedIssues={linkedIssues}
            linkableIssues={linkableIssues}
            onLinkIssue={handleLinkIssue}
            onUnlinkIssue={handleUnlinkIssue}
            onOpenIssue={onOpenIssue}
            onDeleted={() => onSelectDocument(null)}
          />
        )}
      </div>
    </div>
  );
}
