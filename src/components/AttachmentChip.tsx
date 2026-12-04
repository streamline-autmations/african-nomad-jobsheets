import { useState } from "react";

interface AttachmentChipProps {
  fileName: string;
  /** Resolves a fresh signed URL — the bucket is private, and a URL fetched
   * when the sheet opened may have expired by the time someone clicks. */
  getUrl: () => Promise<string>;
  onRemove: () => void;
}

/** A non-image attachment (supplier quote, delivery note): its name, opened in a new tab. */
export function AttachmentChip({ fileName, getUrl, onRemove }: AttachmentChipProps) {
  const [failed, setFailed] = useState(false);

  function open() {
    setFailed(false);
    // Opened synchronously, inside the click, so popup blockers allow it; the
    // URL is filled in once it has been signed.
    const win = window.open("", "_blank");
    // Never fall back to this tab: it may hold unsaved edits.
    if (!win) {
      setFailed(true);
      return;
    }
    win.opener = null;
    getUrl()
      .then((url) => {
        win.location.href = url;
      })
      .catch(() => {
        win.close();
        setFailed(true);
      });
  }

  return (
    <span className="sheet-file-chip">
      <button type="button" className="sheet-file-open" title={fileName} onClick={open}>
        📄 {fileName}
      </button>
      {failed && <span className="sheet-photo-error">Couldn&apos;t open — allow pop-ups and retry</span>}
      <button type="button" className="sheet-file-remove" aria-label={`Remove ${fileName}`} onClick={onRemove}>
        ×
      </button>
    </span>
  );
}
