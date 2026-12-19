import { useCallback } from "react";
import type { ClipboardEvent, DragEvent } from "react";
import { uploadAttachment } from "./api";

export interface ImagePasteDropHandlers {
  readonly onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  readonly onDragOver: (event: DragEvent<HTMLTextAreaElement>) => void;
  readonly onDrop: (event: DragEvent<HTMLTextAreaElement>) => void;
}

interface ImagePasteDropInsertion {
  readonly files: readonly File[];
  readonly textarea: HTMLTextAreaElement;
  readonly value: string;
  readonly onValueChange: (next: string) => void;
  readonly onError?: (message: string | null) => void;
}

function isImageFile(file: File): boolean {
  return file.type.toLowerCase().startsWith("image/");
}

function filesFromClipboard(data: DataTransfer): File[] {
  const files: File[] = Array.from(data.files);

  if (files.length > 0) return files;

  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue;

    const file = item.getAsFile();

    if (file !== null) files.push(file);
  }

  return files;
}

function filesFromDataTransfer(data: DataTransfer): File[] {
  return Array.from(data.files);
}

export async function handleImagePasteOrDrop(input: ImagePasteDropInsertion): Promise<void> {
  const imageFiles = input.files.filter(isImageFile);

  if (imageFiles.length === 0) return;

  const selectionStart = input.textarea.selectionStart;
  const selectionEnd = input.textarea.selectionEnd;

  input.onError?.(null);

  try {
    const uploads = await Promise.all(imageFiles.map((file) => uploadAttachment(file)));
    const insertion = uploads.map((upload) => `![${upload.filename}](${upload.url})`).join("\n");
    const nextValue = `${input.value.slice(0, selectionStart)}${insertion}${input.value.slice(selectionEnd)}`;
    const cursor = selectionStart + insertion.length;

    input.onValueChange(nextValue);
    window.requestAnimationFrame(() => {
      if (!input.textarea.isConnected) return;

      input.textarea.focus();
      input.textarea.setSelectionRange(cursor, cursor);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    input.onError?.(message);
  }
}

export function useImagePasteDrop(
  value: string,
  onValueChange: (next: string) => void,
  onError?: (message: string | null) => void,
): ImagePasteDropHandlers {
  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = filesFromClipboard(event.clipboardData).filter(isImageFile);

      if (files.length === 0) return;

      event.preventDefault();
      void handleImagePasteOrDrop({
        files,
        textarea: event.currentTarget,
        value,
        onValueChange,
        onError,
      });
    },
    [value, onValueChange, onError],
  );

  const onDragOver = useCallback((event: DragEvent<HTMLTextAreaElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;

    event.preventDefault();
    event.stopPropagation();
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLTextAreaElement>) => {
      const files = filesFromDataTransfer(event.dataTransfer).filter(isImageFile);

      if (files.length === 0) return;

      event.preventDefault();
      event.stopPropagation();
      void handleImagePasteOrDrop({
        files,
        textarea: event.currentTarget,
        value,
        onValueChange,
        onError,
      });
    },
    [value, onValueChange, onError],
  );

  return { onPaste, onDragOver, onDrop };
}
