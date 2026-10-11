"use client";
import { useState } from "react";
import { apiFetch, useSession } from "@/lib/store";
import { validateCustomerProfile, readProfileOperation, type ProfileLearningCandidate } from "@/lib/noah-customer-profile";
export function NoahMemorySuggestion({ candidate }: { candidate: ProfileLearningCandidate }) {
  const userId = useSession(s => s.userId), role = useSession(s => s.role);
  return userId && role === "USER" ? <Suggestion key={userId} candidate={candidate} owner={userId} /> : null;
}
function Suggestion({ candidate, owner }: { candidate: ProfileLearningCandidate; owner: string }) {
  const [state, setState] = useState(""), [busy, setBusy] = useState(false);
  async function remember() {
    if (busy || owner !== useSession.getState().userId) return; setBusy(true);
    try {
      const r = await apiFetch("/api/noah/preferences", { cache: "no-store" }); const d = await r.json(); const p = validateCustomerProfile(d.profile);
      if (!r.ok || !p?.enabled || d.customerId !== owner) { setState("Enable Noah’s optional memory in your profile first."); return; }
      const operation = readProfileOperation({ op: "update", answers: { [candidate.questionId]: candidate.value } });
      if (!operation || owner !== useSession.getState().userId) return;
      const saved = await apiFetch("/api/noah/preferences", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: owner, operation, expectedUpdatedAt: p.updatedAt }) });
      setState(saved.ok ? "Remembered. You can edit or delete this in your profile." : "Could not save. Review your preferences in your profile before trying again.");
    } catch { setState("Could not save. Your existing preferences are unchanged."); } finally { setBusy(false); }
  }
  if (state === "dismissed") return null;
  return <aside className="card-surface mt-3 rounded-xl p-3 text-sm" aria-label="Review a suggested preference">{state ? <p role="status">{state}</p> : <><p>{candidate.prompt}</p><div className="mt-2 flex gap-4"><button type="button" disabled={busy} className="underline" onClick={() => void remember()}>{busy ? "Saving…" : "Yes, remember"}</button><button type="button" disabled={busy} onClick={() => setState("dismissed")}>Not now</button></div></>}</aside>;
}
