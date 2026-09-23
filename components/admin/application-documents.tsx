"use client";

import { useState } from "react";
import { ExternalLink, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

/**
 * The documents behind one application, opened on demand.
 *
 * Not loaded with the queue, and that is the design rather than laziness. Each
 * link is minted per request and dies in two minutes, so a queue that fetched
 * them for every applicant would leave a page of live links to strangers'
 * identity documents in a browser cache, in a screenshot, and in the history of
 * whichever machine the operator happened to be on.
 *
 * The distinction this panel has to carry is the one the whole path exists for:
 * a tick is something the applicant typed about themselves, an upload is a file
 * that exists, and neither is verification. `notice` comes from the server so it
 * cannot be softened here.
 */

export type UploadedItem = {
  id: string;
  label: string;
  required: boolean;
  uploaded: boolean;
  uploadedAt: string | null;
};

export type Uploads = {
  items: UploadedItem[];
  missingRequired: string[];
  requiredUploaded: number;
  requiredTotal: number;
};

type Document = {
  id: string;
  kind: string;
  label: string;
  contentType: string;
  sizeBytes: number;
  originalName: string | null;
  uploadedAt: string;
  url: string | null;
  expiresInSeconds: number | null;
  previouslyIssuedAt: string | null;
};

function sizeOf(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function ApplicationDocuments({
  actor,
  id,
  uploads,
}: {
  actor: "DRIVER" | "MERCHANT";
  id: string;
  uploads: Uploads | null | undefined;
}) {
  const [documents, setDocuments] = useState<Document[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remedy, setRemedy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = uploads ?? { items: [], missingRequired: [], requiredUploaded: 0, requiredTotal: 0 };
  const nothingYet = summary.requiredUploaded === 0 && !summary.items.some((i) => i.uploaded);

  async function open() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/approvals/documents?actor=${actor}&id=${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "The documents could not be opened");
      setDocuments(data.documents ?? []);
      setNotice(typeof data.notice === "string" ? data.notice : null);
      setRemedy(typeof data.remedy === "string" ? data.remedy : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The documents could not be opened");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-foreground/10 bg-foreground/[0.02] p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground">Uploaded documents</p>
          <p className="mt-1 text-[11px] text-muted">
            {summary.requiredUploaded} of {summary.requiredTotal} required document
            {summary.requiredTotal === 1 ? "" : "s"} sent.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={loading || nothingYet} onClick={() => void open()}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          {documents ? "Refresh links" : "Open"}
        </Button>
      </div>

      <ul className="mt-2 space-y-1">
        {summary.items.map((item) => (
          <li key={item.id} className="flex items-start gap-2 text-xs">
            <span aria-hidden className={item.uploaded ? "text-primary" : "text-muted"}>
              {item.uploaded ? "▣" : "▢"}
            </span>
            <span className={item.uploaded ? "" : "text-muted"}>
              {item.label}
              {item.required && !item.uploaded && <strong className="text-danger"> — required, nothing uploaded</strong>}
              <span className="sr-only">{item.uploaded ? ": a file was uploaded" : ": no file"}</span>
            </span>
          </li>
        ))}
      </ul>

      {nothingYet && (
        <p className="mt-2 text-xs text-warning">
          This applicant has uploaded nothing. Anything ticked above was typed by them.
        </p>
      )}

      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}

      {remedy && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {remedy}
        </p>
      )}

      {documents && (
        <div className="mt-3 space-y-2 border-t border-foreground/10 pt-3">
          {notice && <p className="text-[11px] text-warning">{notice}</p>}
          {documents.length === 0 && <p className="text-xs text-muted">Nothing has been uploaded.</p>}
          {documents.map((doc) => (
            <div key={doc.id} className="flex items-start justify-between gap-3 text-xs">
              <span>
                <span className="font-medium">{doc.label}</span>
                <span className="text-muted">
                  {" · "}
                  {sizeOf(doc.sizeBytes)} · {new Date(doc.uploadedAt).toLocaleString("en-ZA")}
                </span>
                {doc.originalName && <span className="block text-muted">{doc.originalName}</span>}
              </span>
              {doc.url ? (
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex shrink-0 items-center gap-1 text-primary underline"
                >
                  View <ExternalLink className="h-3 w-3" />
                  <span className="sr-only">
                    {doc.label}, link expires in {doc.expiresInSeconds} seconds
                  </span>
                </a>
              ) : (
                <span className="shrink-0 text-danger">Refused</span>
              )}
            </div>
          ))}
          {documents.some((d) => d.url) && (
            <p className="text-[11px] text-muted">
              These links stop working in {documents.find((d) => d.expiresInSeconds)?.expiresInSeconds ?? 120} seconds.
              Press Open again for new ones.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
