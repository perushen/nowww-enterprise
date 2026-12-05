"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { MAX_REFERENCE_BYTES, REFERENCE_TTL_MS, referenceImageInfo } from "@/lib/noah/reference-image";
import styles from "./noah-conversation.module.css";

async function localThumbnail(file: File): Promise<Blob> {
  if (file.size>MAX_REFERENCE_BYTES||!["image/jpeg","image/png"].includes(file.type))
    throw new Error("Choose one JPG or PNG photo up to 5 MB.");
  if (!referenceImageInfo(new Uint8Array(await file.arrayBuffer()),file.type))
    throw new Error("That image couldn’t be opened or is too large. Try a smaller JPG or PNG.");
  let bitmap:ImageBitmap|undefined;
  try {
    bitmap=await createImageBitmap(file);
    if (bitmap.width>4096||bitmap.height>4096||bitmap.width*bitmap.height>12_000_000) throw new Error();
    const scale=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext("2d",{alpha:false});
    if (!ctx) throw new Error();
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    // Re-encoding keeps image metadata out of the temporary preview.
    const preview=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.84));
    if (!preview) throw new Error();
    return preview;
  } catch { throw new Error("Couldn’t preview that picture. You can keep shopping without a photo."); }
  finally { bitmap?.close(); }
}

export function ReferencePhoto({ busy=false }: { busy?:boolean }) {
  const inputId=useId(), statusId=useId();
  const input=useRef<HTMLInputElement>(null);
  const epoch=useRef(0), objectUrl=useRef<string|null>(null);
  const timer=useRef<number|null>(null);
  const [preview,setPreview]=useState<string|null>(null);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");

  const release=useCallback(()=>{
    epoch.current++;
    if (timer.current!==null) window.clearTimeout(timer.current);
    timer.current=null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current=null;
  },[]);
  useEffect(()=>{
    const onPageHide=()=>{release();setPreview(null);setPending(false);setStatus("");setError("");};
    window.addEventListener("pagehide",onPageHide);
    return ()=>{window.removeEventListener("pagehide",onPageHide);release();};
  },[release]);

  async function pick(file:File) {
    release();const ticket=epoch.current;
    setPreview(null);setError("");setStatus("");setPending(true);
    try {
      const thumb=await localThumbnail(file);
      if (epoch.current!==ticket) return;
      const url=URL.createObjectURL(thumb);
      objectUrl.current=url;setPreview(url);setStatus("Photo ready. It stays in this browser tab.");
      timer.current=window.setTimeout(()=>{
        release();setPreview(null);setStatus("Reference photo expired and was removed.");
      },REFERENCE_TTL_MS);
    } catch (err) {
      if (epoch.current===ticket) setError(err instanceof Error?err.message:"Couldn’t preview the photo.");
    } finally { if (epoch.current===ticket) setPending(false); }
  }
  function remove() {
    release();setPreview(null);setPending(false);setError("");setStatus("Reference photo removed.");
    input.current?.focus();
  }

  return <details className={styles.referencePhoto}>
    <summary><ImagePlus size={16} aria-hidden /> Reference photo <small>Optional</small></summary>
    <div className={styles.referenceContents}>
      <p>Keep a picture beside this brief. It stays in this tab, expires after 10 minutes, and doesn’t change search results yet.</p>
      {preview && <figure>
        {/* A short-lived local object URL, never a remote Next.js image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview} alt="Your local shopping reference" />
      </figure>}
      <label htmlFor={inputId}>{preview?"Replace reference photo":"Choose a reference photo"}</label>
      <input ref={input} id={inputId} type="file" accept="image/jpeg,image/png" disabled={busy}
        aria-describedby={statusId} onChange={event=>{
          const file=event.currentTarget.files?.[0];event.currentTarget.value="";
          if (file&&!busy) void pick(file);
        }} />
      <small id={statusId}>JPG or PNG, up to 5 MB. Avoid faces and documents.</small>
      {(preview||pending) && <button type="button" className="action-secondary" onClick={remove}>
        {preview?"Remove photo":"Cancel preview"}
      </button>}
      {pending && <p role="status">Preparing preview…</p>}
      {!!status && <p role="status">{status}</p>}
      {!!error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
