"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isExpiringDriverDocumentKind } from "@/lib/document-expiry-contract";
import { useSession, apiFetch } from "@/lib/store";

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
  declaredExpiryDate?: string | null;
  verifiedExpiryDate?: string | null;
  expiryDecision?: "VERIFIED" | "REJECTED" | null;
  expiryReviewedAt?: string | null;
  expiryReviewVersion?: number;

};

function sizeOf(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type Props = { actor: "DRIVER" | "MERCHANT"; id: string; uploads: Uploads | null | undefined; onReviewed?: () => void };
export function ApplicationDocuments(props: Props) {
  const owner = useSession(s => s.userId);
  const role = useSession(s => s.role);
  return <OwnedApplicationDocuments key={`${owner}:${role}:${props.actor}:${props.id}`} {...props} owner={owner} role={role} />;
}
function OwnedApplicationDocuments({
  actor,
  id,
  uploads, onReviewed, owner, role,
}: Props & { owner: string | null; role: string }) {
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = useCallback(() => active.current && useSession.getState().userId === owner && useSession.getState().role === role, [owner, role]);
  const [review, setReview] = useState<Record<string, { expiryDate: string; reason: string }>>({});
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<Record<string, string>>({});
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [documents, setDocuments] = useState<Document[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remedy, setRemedy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = uploads ?? { items: [], missingRequired: [], requiredUploaded: 0, requiredTotal: 0 };
  const nothingYet = summary.requiredUploaded === 0 && !summary.items.some((i) => i.uploaded);

  async function open() {
    if (!current()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/admin/approvals/documents?actor=${actor}&id=${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!current()) return;
      if (!res.ok) throw new Error(data.error || "The documents could not be opened");
      setDocuments(data.documents ?? []);
      setNotice(typeof data.notice === "string" ? data.notice : null);
      setRemedy(typeof data.remedy === "string" ? data.remedy : null);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : "The documents could not be opened");
    } finally {
      if (current()) setLoading(false);
    }
  }

  async function decide(doc: Document, decision: "VERIFIED" | "REJECTED") {
    if (!current() || reviewBusy || loading || actor !== "DRIVER") return;
    const draft = review[doc.id];
    if (!draft || draft.reason.trim().length < 10) {
      setReviewError(errors => ({ ...errors, [doc.id]: "Give a review reason of at least 10 characters." })); return;
    }
    if (decision === "VERIFIED" && !draft.expiryDate) {
      setReviewError(errors => ({ ...errors, [doc.id]: "Enter the expiry date you checked on the document." })); return;
    }
    setReviewBusy(doc.id); setReviewNotice(null);
    setReviewError(errors => ({ ...errors, [doc.id]: "" }));
    try {
      const res = await apiFetch("/api/admin/approvals/documents", { method: "POST", body: JSON.stringify({ actor, id,
        documentId: doc.id, decision, ...(decision === "VERIFIED" ? { expiryDate: draft.expiryDate } : {}),
        expectedVersion: doc.expiryReviewVersion, reason: draft.reason.trim() }) });
      const body = await res.json();
      if (!current()) return;
      if (res.status === 409) {
        setReview({});
        await open();
        if (current()) setError("This document changed during review. Fresh details have been loaded. Open the file and review it again.");
        return;
      }
      if (!res.ok) throw new Error(body.error || "The expiry review could not be saved.");
      setReview({}); await open();
      if (current()) { setReviewNotice("Expiry review saved. Document validity and application approval are separate decisions."); onReviewed?.(); }
    } catch (e) { if (current()) setReviewError(errors => ({ ...errors, [doc.id]: e instanceof Error ? e.message : "The expiry review could not be saved." })); }
    finally { if (current()) setReviewBusy(null); }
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
        <Button variant="outline" size="sm" disabled={loading || reviewBusy !== null || nothingYet} onClick={() => void open()}>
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
          {reviewNotice && <p role="status" className="text-xs text-primary">{reviewNotice}</p>}
          {documents.map((doc) => (
            <div key={doc.id} className="rounded-lg border border-foreground/10 p-3 text-xs">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{doc.label}</span>
                  <span className="text-muted"> · {sizeOf(doc.sizeBytes)} · {new Date(doc.uploadedAt).toLocaleString("en-ZA")}</span>
                  {doc.originalName && <span className="block text-muted">{doc.originalName}</span>}
                </span>
                {doc.url ? (
                  <a href={doc.url} target="_blank" rel="noreferrer noopener" className="inline-flex shrink-0 items-center gap-1 text-primary underline">
                    View <ExternalLink className="h-3 w-3" />
                    <span className="sr-only">{doc.label}, link expires in {doc.expiresInSeconds} seconds</span>
                  </a>
                ) : <span className="shrink-0 text-danger">Refused</span>}
              </div>
              {actor === "DRIVER" && isExpiringDriverDocumentKind(doc.kind) && (
                <div className="mt-3 space-y-2 border-t border-foreground/10 pt-3">
                  <p>Applicant-entered expiry: <strong>{doc.declaredExpiryDate?.slice(0, 10) || "not supplied"}</strong></p>
                  <p>Review: <strong>{doc.expiryDecision === "VERIFIED" ? `expiry checked: ${doc.verifiedExpiryDate?.slice(0, 10) || "unknown"}` : doc.expiryDecision === "REJECTED" ? "rejected" : "awaiting operator review"}</strong></p>
                  {doc.expiryReviewedAt && <p className="text-muted">Reviewed {new Date(doc.expiryReviewedAt).toLocaleString("en-ZA")}</p>}
                  <p className="text-muted">Open the private file and check its printed date before recording your decision. Requesting a link does not verify a document. Dates are valid through the printed date in South Africa; this is an operator review, not a check against an external register.</p>
                  <label className="block font-medium" htmlFor={`review-date-${doc.id}`}>Expiry date checked on {doc.label}</label>
                  <input id={`review-date-${doc.id}`} type="date" value={review[doc.id]?.expiryDate ?? ""} disabled={loading || reviewBusy !== null || !doc.url}
                    onChange={e => setReview(drafts => ({ ...drafts, [doc.id]: { reason: drafts[doc.id]?.reason ?? "", expiryDate: e.target.value } }))}
                    className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground focus:border-primary" />
                  <label className="block font-medium" htmlFor={`review-reason-${doc.id}`}>Review reason for {doc.label}</label>
                  <textarea id={`review-reason-${doc.id}`} rows={2} minLength={10} value={review[doc.id]?.reason ?? ""} disabled={loading || reviewBusy !== null || !doc.url}
                    onChange={e => setReview(drafts => ({ ...drafts, [doc.id]: { expiryDate: drafts[doc.id]?.expiryDate ?? "", reason: e.target.value } }))}
                    className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground focus:border-primary" />
                  <p className="text-muted">At least 10 characters. Record the check performed or why this copy cannot be accepted.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={loading || reviewBusy !== null || !doc.url || doc.expiryReviewVersion === undefined} onClick={() => void decide(doc, "VERIFIED")}>
                      {reviewBusy === doc.id && <Loader2 className="h-3 w-3 animate-spin" />} Verify expiry
                    </Button>
                    <Button size="sm" variant="outline" disabled={loading || reviewBusy !== null || !doc.url || doc.expiryReviewVersion === undefined} onClick={() => void decide(doc, "REJECTED")}>Reject expiry review</Button>
                  </div>
                  {reviewError[doc.id] && <p className="text-danger" role="alert">{reviewError[doc.id]}</p>}
                </div>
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
