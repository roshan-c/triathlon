import {
  Code2,
  Download,
  Eye,
  Link2,
  Save,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Document, Issue } from "@triathlon/protocol";
import { getDocumentContent } from "../lib/api";
import { formatRelativeTime } from "../lib/format";
import { parseMhtmlToHtml, prepareSandboxedHtml } from "../lib/mhtml";
import { deleteDocument, getState, replaceDocumentContent, updateDocument } from "../lib/store";

interface HtmlDocumentViewerProps {
  document: Document;
  linkedIssues: Issue[];
  linkableIssues: Issue[];
  onLinkIssue: (issueId: string) => void;
  onUnlinkIssue: (issueId: string) => void;
  onOpenIssue: (issueId: string) => void;
  onDeleted: () => void;
}

function formatByteSize(bytes: number | null): string {
  if (bytes === null || bytes < 0) return "";

  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function HtmlDocumentViewer({
  document,
  linkedIssues,
  linkableIssues,
  onLinkIssue,
  onUnlinkIssue,
  onOpenIssue,
  onDeleted,
}: HtmlDocumentViewerProps) {
  const [title, setTitle] = useState(document.title);
  const [rawContent, setRawContent] = useState<string>("");
  const [editedHtml, setEditedHtml] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [allowScripts, setAllowScripts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [issueToLink, setIssueToLink] = useState("");
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const isHtml = document.format === "html";
  const titleDirty = title.trim() !== document.title;
  const htmlDirty = isHtml && editedHtml !== rawContent;
  const dirty = titleDirty || htmlDirty;

  useEffect(() => {
    setTitle(document.title);
  }, [document.title]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);

      try {
        const content = await getDocumentContent(document.id);

        if (cancelled) return;

        setRawContent(content);
        setEditedHtml(content);
        setLoading(false);
      } catch (error) {
        if (cancelled) return;

        const message = error instanceof Error ? error.message : String(error);

        setLoadError(message);
        setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [document.id, document.revision]);

  const renderedHtml = useMemo(() => {
    if (loading || loadError !== null) return "";

    const sourceHtml = document.format === "mhtml" ? parseMhtmlToHtml(rawContent) : editedHtml;

    return prepareSandboxedHtml(sourceHtml, allowScripts);
  }, [loading, loadError, document.format, rawContent, editedHtml, allowScripts]);

  async function handleSave() {
    setSaving(true);
    setSaveMessage(null);

    if (titleDirty && title.trim().length > 0) {
      const updated = await updateDocument(document.id, {
        title: title.trim(),
        revision: document.revision,
      });

      if (updated === null) {
        setSaving(false);
        setSaveMessage(getState().error ?? "Failed to save title.");

        return;
      }
    }

    if (htmlDirty) {
      const updated = await replaceDocumentContent(document.id, editedHtml);

      if (updated === null) {
        setSaving(false);
        setSaveMessage(getState().error ?? "Failed to save HTML.");

        return;
      }

      setRawContent(editedHtml);
    }

    setSaving(false);
    setSaveMessage("Saved");
  }

  async function handleReplaceFile(file: File) {
    setSaving(true);
    setSaveMessage(null);

    const updated = await replaceDocumentContent(document.id, file);

    setSaving(false);

    if (updated === null) {
      setSaveMessage(getState().error ?? "Failed to replace file.");

      return;
    }

    setSaveMessage("File replaced");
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

  const sizeLabel = formatByteSize(document.byteSize);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setSaveMessage(null);
            }}
            aria-label="Document title"
            className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-1 text-[16px] font-semibold tracking-tight text-fg outline-none transition-colors hover:border-line focus:border-accent focus:bg-input"
          />

          {saveMessage !== null && <span className="text-[10.5px] text-muted">{saveMessage}</span>}

          {dirty && (
            <button
              type="button"
              className="btn btn-primary h-7 px-2.5 text-[11px]"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              <Save size={12} />
              {saving ? "Saving…" : "Save"}
            </button>
          )}

          <input
            ref={replaceInputRef}
            type="file"
            accept=".html,.htm,.mhtml,.mht"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];

              if (file !== undefined) void handleReplaceFile(file);

              event.target.value = "";
            }}
          />

          <button
            type="button"
            className="btn btn-secondary h-7 px-2 text-[11px]"
            onClick={() => replaceInputRef.current?.click()}
            disabled={saving}
            title="Replace stored HTML/MHTML file"
          >
            <Upload size={12} />
            Replace
          </button>

          <a
            href={`/api/documents/${encodeURIComponent(document.id)}/content?download=1`}
            className="btn btn-secondary h-7 px-2 text-[11px]"
            title="Download original file"
          >
            <Download size={12} />
            Download
          </a>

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
          <span className="rounded border border-line bg-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-accent">
            {document.format}
          </span>
          <span className="font-mono text-[10.5px] text-dim">/{document.slug}</span>
          {sizeLabel.length > 0 && <span className="text-[10.5px] text-dim">{sizeLabel}</span>}

          <div className="flex items-center rounded-md border border-line bg-elevated p-0.5">
            <button
              type="button"
              onClick={() => setMode("preview")}
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors ${
                mode === "preview" ? "bg-active text-fg" : "text-muted hover:text-fg"
              }`}
            >
              <Eye size={11} />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setMode("source")}
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors ${
                mode === "source" ? "bg-active text-fg" : "text-muted hover:text-fg"
              }`}
            >
              <Code2 size={11} />
              {isHtml ? "Source" : "Extracted HTML"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAllowScripts((previous) => !previous)}
            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
              allowScripts
                ? "border-warning/50 bg-warning/10 text-warning"
                : "border-line bg-elevated text-muted hover:text-fg"
            }`}
            title={
              allowScripts
                ? "Scripts enabled in isolated null-origin sandbox with network access blocked"
                : "Scripts disabled (static sandbox). Click to allow isolated inline scripts."
            }
          >
            {allowScripts ? <ShieldAlert size={11} /> : <Shield size={11} />}
            {allowScripts ? "Scripts: Sandbox" : "Scripts: Off"}
          </button>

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

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-xs text-muted">
          Loading document from R2…
        </div>
      ) : loadError !== null ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-danger">
          Failed to load document content: {loadError}
        </div>
      ) : mode === "preview" ? (
        <div className="min-h-0 flex-1 bg-white">
          <iframe
            key={`${document.id}-${document.revision}-${allowScripts ? "js" : "static"}`}
            title={document.title}
            sandbox={allowScripts ? "allow-scripts" : ""}
            srcDoc={renderedHtml}
            className="h-full w-full border-0 bg-white"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <textarea
            value={isHtml ? editedHtml : renderedHtml}
            readOnly={!isHtml}
            onChange={(event) => {
              if (!isHtml) return;

              setEditedHtml(event.target.value);
              setSaveMessage(null);
            }}
            className="min-h-[240px] flex-1 resize-none rounded-lg border border-line bg-input p-3 font-mono text-[12px] leading-relaxed text-fg outline-none focus:border-accent"
          />
        </div>
      )}
    </div>
  );
}
