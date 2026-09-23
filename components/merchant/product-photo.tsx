"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/store";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { reencodeForUpload } from "@/lib/reencode-image";

/**
 * One product's photo: add it, change it, take it off.
 *
 * Every photo is re-encoded in the browser before it leaves the phone
 * (lib/reencode-image.ts), which is what drops the location a camera writes
 * into it. The upload goes straight to storage with the merchant's own
 * session, to a path the server issued; the server then checks the object is
 * there before it writes the product's imageUrl. Nothing typed here becomes a
 * URL.
 */
export function ProductPhoto({
  productId,
  imageUrl,
  onChanged,
}: {
  productId: string;
  imageUrl?: string | null;
  onChanged: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const blob = await reencodeForUpload(file);
      const issued = await apiFetch("/api/vendors/products/image/target", {
        method: "POST",
        body: JSON.stringify({ productId, contentType: blob.type, sizeBytes: blob.size }),
      });
      const target = await issued.json();
      if (!issued.ok) throw new Error(target.error || "That photo could not be uploaded.");

      const { error: storageError } = await createClient()
        .storage.from(target.bucket)
        .upload(target.path, blob, { contentType: blob.type, upsert: false });
      if (storageError) throw new Error("That photo did not upload. Check your connection and try again.");

      const attached = await apiFetch("/api/vendors/products/image", {
        method: "POST",
        body: JSON.stringify({ productId, path: target.path }),
      });
      const result = await attached.json();
      if (!attached.ok) throw new Error(result.error || "That photo could not be added.");
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo could not be added.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/vendors/products/image", {
        method: "DELETE",
        body: JSON.stringify({ productId }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "That photo could not be removed.");
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That photo could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  // Without Supabase there is no storage to upload to and no account to own a
  // folder, so the control says so rather than failing after a file is chosen.
  if (!isSupabaseConfigured()) {
    return <p className="text-xs text-muted">Photos need sign-in to be configured.</p>;
  }

  return (
    <div className="flex items-center gap-3">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- the storefront uses <img> for these too
        <img src={imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
      ) : (
        <span aria-hidden className="grid h-12 w-12 place-items-center rounded-lg border border-dashed text-xs text-muted">
          No photo
        </span>
      )}
      <label className={`cursor-pointer text-sm underline ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? "Working…" : imageUrl ? "Change photo" : "Add photo"}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      {imageUrl && !busy && (
        <button type="button" className="text-sm underline" onClick={() => void remove()}>
          Remove
        </button>
      )}
      {error && <p role="alert" className="basis-full text-xs text-danger">{error}</p>}
    </div>
  );
}
