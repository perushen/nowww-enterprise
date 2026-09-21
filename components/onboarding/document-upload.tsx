"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Upload } from "lucide-react";
import { apiFetch } from "@/lib/store";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * Where an applicant actually sends their documents.
 *
 * Three steps per file, and the order is the point:
 *
 *   1. ask this server for a path. The path is derived from the signed-in
 *      person, never from anything the browser chose, because it is the only
 *      thing the bucket's policies can match on.
 *   2. upload straight to storage with the applicant's own Supabase session, so
 *      the bucket's insert policy authorises the write and a 10MB phone photo
 *      never passes through a serverless function.
 *   3. tell this server it arrived. The server reads the object back before it
 *      writes a row, so a checklist cannot be completed by claiming an upload.
 *
 * A failure at step 2 or 3 leaves the checklist item exactly as it was. That is
 * the right way round: an applicant retrying is cheap, and an item that looks
 * done when no file exists is how somebody gets approved on nothing.
 */

type ChecklistItem = {
  id: string;
  label: string;
  required: boolean;
  uploaded: boolean;
  uploadedAt: string | null;
  originalName: string | null;
  linkIssuedAt: string | null;
};

type Loaded = {
  checklist: ChecklistItem[];
  outstanding: string[];
  accept: string[];
  maxBytes: number;
  bucket: string;
};

export function DocumentUpload({ onComplete }: { onComplete?: (outstanding: number) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Per-item, so one failing upload does not blank the others. */
  const [busy, setBusy] = useState<string | null>(null);
  const [itemError, setItemError] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    const res = await apiFetch("/api/onboarding/documents", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Your documents could not be loaded");
    return body as Loaded;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const body = await load();
        if (!cancelled) {
          setData(body);
          onComplete?.(body.outstanding.length);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Your documents could not be loaded");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // onComplete is a callback from the page; re-running on its identity would
    // refetch on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  async function send(item: ChecklistItem, file: File) {
    setBusy(item.id);
    setItemError((e) => ({ ...e, [item.id]: "" }));
    try {
      if (!isSupabaseConfigured()) {
        throw new Error("Document upload is not available on this deployment.");
      }
      if (data && file.size > data.maxBytes) {
        throw new Error(`That file is larger than ${Math.round(data.maxBytes / 1024 / 1024)}MB.`);
      }
      // The browser's guess at the type, which the server checks against its own
      // list and the bucket enforces again.
      const contentType = file.type || "application/octet-stream";

      const targetRes = await apiFetch("/api/onboarding/documents/target", {
        method: "POST",
        body: JSON.stringify({ kind: item.id, contentType, sizeBytes: file.size }),
      });
      const target = await targetRes.json();
      if (!targetRes.ok) throw new Error(target.error || "That upload could not be prepared.");

      const supabase = createClient();
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        throw new Error("Your session has expired. Sign in again and retry the upload.");
      }
      const { error: uploadError } = await supabase.storage
        .from(target.bucket as string)
        .upload(target.storagePath as string, file, { contentType, upsert: false });
      if (uploadError) {
        // The bucket refused it. Almost always the mime list or the size limit,
        // both of which it enforces itself rather than trusting our route.
        throw new Error("Storage would not accept that file. Try a photo or a PDF.");
      }

      const recordRes = await apiFetch("/api/onboarding/documents", {
        method: "POST",
        body: JSON.stringify({
          kind: item.id,
          contentType,
          sizeBytes: file.size,
          storagePath: target.storagePath,
          originalName: file.name,
        }),
      });
      const recorded = await recordRes.json();
      if (!recordRes.ok) throw new Error(recorded.error || "The upload was not recorded. Try again.");

      const fresh = await load();
      setData(fresh);
      onComplete?.(fresh.outstanding.length);
    } catch (e) {
      setItemError((prev) => ({
        ...prev,
        [item.id]: e instanceof Error ? e.message : "That upload did not work. Try again.",
      }));
    } finally {
      setBusy(null);
      const input = inputs.current[item.id];
      // Cleared so picking the same file again still fires a change event.
      if (input) input.value = "";
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <p className="text-sm text-danger" role="alert">
        {error || "Your documents could not be loaded"}
      </p>
    );
  }

  const accept = data.accept.join(",");

  return (
    <div className="space-y-3">
      {data.outstanding.length > 0 ? (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>
            Still needed: {data.outstanding.join(", ")}. Your application cannot be approved until these are
            uploaded.
          </span>
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-2xl border border-primary/25 bg-primary/10 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>Everything required has been uploaded. An operator will review it.</span>
        </p>
      )}

      {data.checklist.map((item) => (
        <div
          key={item.id}
          className="rounded-2xl border border-foreground/10 bg-foreground/[0.02] p-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {item.label}
                {item.required && !item.uploaded && (
                  <span className="ml-2 text-[10px] font-semibold uppercase text-warning">Required</span>
                )}
              </p>
              {item.uploaded ? (
                <p className="mt-0.5 truncate text-xs text-muted">
                  {item.originalName || "Uploaded"} ·{" "}
                  {item.uploadedAt ? new Date(item.uploadedAt).toLocaleDateString("en-ZA") : "sent"}
                  {item.linkIssuedAt && " · an operator has opened it"}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-muted">Photo or PDF, up to {Math.round(data.maxBytes / 1024 / 1024)}MB.</p>
              )}
            </div>
            <div className="shrink-0">
              <label
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-foreground/15 px-3 py-1.5 text-xs font-medium hover:border-primary/40"
              >
                {busy === item.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : item.uploaded ? (
                  <Upload className="h-3.5 w-3.5" />
                ) : (
                  <Upload className="h-3.5 w-3.5 text-primary" />
                )}
                {item.uploaded ? "Replace" : "Upload"}
                <input
                  ref={(el) => {
                    inputs.current[item.id] = el;
                  }}
                  type="file"
                  accept={accept}
                  className="sr-only"
                  disabled={busy !== null}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void send(item, file);
                  }}
                />
                <span className="sr-only">{item.label}</span>
              </label>
            </div>
          </div>
          {item.uploaded && (
            // Said out loud, because "Replace" reads like it overwrites.
            <p className="mt-1.5 text-[11px] text-muted">
              Uploading again adds a newer copy. Nothing you have sent is deleted.
            </p>
          )}
          {itemError[item.id] && (
            <p className="mt-1.5 text-xs text-danger" role="alert">
              {itemError[item.id]}
            </p>
          )}
        </div>
      ))}

      <p className="text-[11px] text-muted">
        Your documents are stored privately. Only you and a nowww operator reviewing your application can open
        them, and an operator&apos;s link expires after two minutes.
      </p>
    </div>
  );
}
