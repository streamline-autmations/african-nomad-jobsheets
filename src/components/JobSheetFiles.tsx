import { useEffect, useState } from "react";
import { AttachmentChip } from "./AttachmentChip";
import {
  deleteJobSheetFile,
  fetchJobSheetFiles,
  getJobSheetFileDownloadUrl,
  uploadJobSheetFile,
} from "../lib/jobSheets";
import { errorMessage } from "../lib/errors";
import type { JobSheetFile } from "../types";

interface JobSheetFilesProps {
  /** Unset until the sheet has been saved once — files hang off its id. */
  jobSheetId?: string;
}

/**
 * Files for the job as a whole (delivery notes, the client's PO, signed
 * paperwork), as opposed to a line's own photos and quotes. Uploads and
 * deletes take effect immediately; they aren't part of the Save.
 */
export function JobSheetFiles({ jobSheetId }: JobSheetFilesProps) {
  const [files, setFiles] = useState<JobSheetFile[]>([]);
  const [uploading, setUploading] = useState(false);
  // Uploads wait for the first list, so a slow fetch can't overwrite them.
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFiles([]);
    setError(null);
    setLoaded(false);
    if (!jobSheetId) return;
    let cancelled = false;
    fetchJobSheetFiles(jobSheetId)
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        setLoaded(true);
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [jobSheetId]);

  async function handleFiles(fileList: FileList | null) {
    if (!jobSheetId || !loaded || !fileList || fileList.length === 0) return;
    setUploading(true);
    setError(null);
    const results = await Promise.allSettled(
      Array.from(fileList).map((file) => uploadJobSheetFile(jobSheetId, file)),
    );
    // Keep whatever did upload even if another file in the batch failed.
    const uploaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const failure = results.find((r) => r.status === "rejected");
    setFiles((current) => [...uploaded, ...current]);
    if (failure) setError(errorMessage(failure.reason));
    setUploading(false);
  }

  async function handleRemove(file: JobSheetFile) {
    if (!window.confirm(`Delete "${file.fileName}"? This can't be undone.`)) return;
    setError(null);
    try {
      await deleteJobSheetFile(file.id, file.storagePath);
      setFiles((current) => current.filter((f) => f.id !== file.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="job-sheet-files" aria-labelledby="job-sheet-files-heading">
      <h3 id="job-sheet-files-heading">Job attachments</h3>
      {jobSheetId ? (
        <div className="sheet-row-photos">
          {files.map((file) => (
            <AttachmentChip
              key={file.id}
              fileName={file.fileName}
              getUrl={() => getJobSheetFileDownloadUrl(file.storagePath)}
              onRemove={() => handleRemove(file)}
            />
          ))}
          <label className="sheet-photo-upload">
            {!loaded ? "Loading…" : uploading ? "Uploading…" : "+ Attach file"}
            <input
              type="file"
              multiple
              className="visually-hidden"
              disabled={uploading || !loaded}
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {error && <span className="sheet-photo-error">{error}</span>}
        </div>
      ) : (
        <p className="field-note">
          Files for the whole job can be attached once the draft is saved and reopened. A
          supplier quote for one item goes on its line instead (📎).
        </p>
      )}
    </section>
  );
}
