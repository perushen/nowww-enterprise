"use client";
import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, useSession } from "@/lib/store";
import { nextProfileQuestion, PROFILE_QUESTIONS, readProfileOperation, validateCustomerProfile, type CustomerProfile, type ProfileOperation, type ProfileQuestionId } from "@/lib/noah-customer-profile";

const label = (value: string) => ({ foodlovers: "Food Lover’s Market", freshstop: "FreshStop", no_preference: "No preference", topup: "Top-ups", south_african: "South African", ask: "Ask me each time", no: "No substitutions" }[value] ?? value.replaceAll("_", " ").replace(/^./, c => c.toUpperCase()));
export function NoahCustomerProfile({ autoInvite = false }: { autoInvite?: boolean }) {
  const id = useSession(s => s.userId), role = useSession(s => s.role);
  return id && role === "USER" ? <ProfileControls key={id} owner={id} autoInvite={autoInvite} /> : null;
}
function ProfileControls({ autoInvite, owner }: { autoInvite: boolean; owner: string }) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null), [open, setOpen] = useState(false), [consent, setConsent] = useState(false), [offers, setOffers] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<ProfileQuestionId | null>(null);
  const [draft, setDraft] = useState<{ id: string; value: string; pantry: string[] }>({ id: "", value: "", pantry: [] });
  useEffect(() => { const controller = new AbortController(); void apiFetch("/api/noah/preferences", { cache: "no-store", signal: controller.signal }).then(async r => { const d = await r.json(); if (!r.ok) return; const p = validateCustomerProfile(d.profile); if (p && d.customerId === owner && !controller.signal.aborted) { setProfile(p); setOffers(p.offersConsent); setOpen(autoInvite && p.updatedAt === null); } }).catch(() => {}); return () => controller.abort(); }, [autoInvite, owner]);
  const question = profile?.enabled ? (editing ? PROFILE_QUESTIONS.find(q => q.id === editing) : nextProfileQuestion(profile)) : null;
  const saved = question && profile?.answers[question.id];
  const value = draft.id === question?.id ? draft.value : typeof saved === "string" || typeof saved === "number" ? String(saved) : "";
  const pantry = draft.id === question?.id ? draft.pantry : Array.isArray(saved) ? saved : [];
  const setValue = (value: string) => setDraft({ id: question?.id ?? "", value, pantry });
  const setPantry = (pantry: string[]) => setDraft({ id: question?.id ?? "", value, pantry });
  async function mutate(operation: ProfileOperation) {
    if (!profile || busy || owner !== useSession.getState().userId) return; setBusy(true); setNotice("");
    try {
      const r = await apiFetch("/api/noah/preferences", { method: operation.op === "delete" ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: owner, ...(operation.op === "delete" ? {} : { operation }), expectedUpdatedAt: profile.updatedAt }) });
      const d = await r.json(); if (!r.ok) throw Error(d.error ?? "Could not save preferences."); const p = validateCustomerProfile(d.profile); if (!p) throw Error("Reload preferences before trying again."); setProfile(p); setOffers(p.offersConsent); setEditing(null); setDraft({ id: "", value: "", pantry: [] });
      if (operation.op === "disable" || operation.op === "delete") { setOpen(false); setConsent(false); setNotice("Saved preferences and offers consent cleared."); } else setNotice("Saved. You can change your mind anytime.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not save preferences."); const r = await apiFetch("/api/noah/preferences", { cache: "no-store" }).catch(() => null); if (r?.ok) { const d = await r.json(); const p = validateCustomerProfile(d.profile); if (p) setProfile(p); } }
    finally { setBusy(false); }
  }
  function answer(e: FormEvent) {
    e.preventDefault(); if (!question) return;
    const operation = readProfileOperation({ op: "update", answers: { [question.id]: question.type === "number" ? Number(value) : question.type === "multi_choice" ? pantry : value.trim() } });
    if (!operation) { setNotice("Please choose a valid answer, or skip this question."); return; } void mutate(operation);
  }
  if (!profile) return null;
  const answered = Object.keys(profile.answers).length;
  return <section id="noah-preferences" className="card-surface my-4 rounded-2xl p-4 text-left text-sm" aria-label="Noah’s memory">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">A little more you. A little less guesswork.</h2><p className="mt-1 text-muted">Noah’s optional memory</p></div><button type="button" className="rounded-lg border px-3 py-2" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Pause" : profile.enabled ? "Preferences" : "Get to know me"}</button></div>
    {open && !profile.enabled && <div className="mt-4 space-y-3"><p>I’m good with a shopping list. Even better when I know your style. Let’s start with one question at a time—you can skip any of them.</p><p className="text-muted">Save only what you choose. No street addresses, card details or automatic orders. You can review, edit, disable or delete this memory here.</p><label className="flex gap-3"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /><span>I agree to save these preferences for personalised suggestions.</span></label><label className="flex gap-3"><input type="checkbox" checked={offers} onChange={e => setOffers(e.target.checked)} /><span>Use my saved preferences to tailor in-app offers, when available. Optional; this does not subscribe me to email or WhatsApp.</span></label><div className="flex flex-wrap gap-3"><button disabled={!consent || busy} type="button" className="rounded-xl bg-primary px-4 py-2 text-primary-foreground disabled:opacity-40" onClick={() => void mutate({ op: "update", enabled: true, offersConsent: offers })}>Let’s do it</button><button type="button" disabled={busy} onClick={() => void mutate({ op: "disable" })}>Not now</button></div></div>}
    {open && profile.enabled && <div className="mt-4 space-y-4"><p className="text-muted">{answered} answers saved · {profile.skipped.length} skipped · {PROFILE_QUESTIONS.length} optional topics</p>
      {question ? <form onSubmit={answer} className="space-y-3"><label aria-live="polite" aria-atomic="true" className="block font-medium" htmlFor={`noah-pref-${question.id}`}>{question.prompt}</label>
        {question.type === "number" || question.type === "coarse_area" ? <input id={`noah-pref-${question.id}`} className="input-field" type={question.type === "number" ? "number" : "text"} min={question.min} max={question.type === "number" ? question.max : undefined} maxLength={question.type === "coarse_area" ? question.max : undefined} value={value} onChange={e => setValue(e.target.value)} /> : question.type === "choice" ? <select id={`noah-pref-${question.id}`} className="input-field" value={value} onChange={e => setValue(e.target.value)}><option value="">Choose, or skip</option>{question.choices?.map(choice => <option key={choice} value={choice}>{label(choice)}</option>)}</select> : <fieldset className="grid grid-cols-2 gap-2"><legend className="sr-only">Usual pantry basics; choose up to 12</legend>{question.choices?.map(choice => <label key={choice} className="flex gap-2"><input type="checkbox" checked={pantry.includes(choice)} disabled={!pantry.includes(choice) && pantry.length >= 12} onChange={e => setPantry(e.target.checked ? [...pantry, choice] : pantry.filter(item => item !== choice))} />{label(choice)}</label>)}</fieldset>}
        {question.id === "language" && <p className="text-xs text-muted">This saves your preference. Full language and voice support is still being evaluated.</p>}
        <div className="flex flex-wrap gap-4"><button type="submit" className="rounded-xl bg-primary px-4 py-2 text-primary-foreground disabled:opacity-40" disabled={busy}>{busy ? "Saving…" : "Save & continue"}</button><button type="button" disabled={busy} onClick={() => void mutate({ op: "update", skipped: [...new Set([...profile.skipped, question.id])] })}>Skip this question</button></div></form> : <p>That’s a useful start. You can adjust any answer below, or just tell me what you need today.</p>}
      <details><summary className="cursor-pointer py-2">Review or edit saved answers</summary><dl className="space-y-2">{PROFILE_QUESTIONS.filter(q => profile.answers[q.id] !== undefined).map(q => <div key={q.id} className="flex items-start justify-between gap-3"><div><dt className="text-muted">{label(q.id)}</dt><dd>{Array.isArray(profile.answers[q.id]) ? (profile.answers[q.id] as string[]).map(label).join(", ") : typeof profile.answers[q.id] === "string" ? label(String(profile.answers[q.id])) : String(profile.answers[q.id])}</dd></div><button type="button" className="underline" onClick={() => setEditing(q.id)}>Edit {label(q.id)}</button></div>)}</dl><label className="mt-3 block">Edit or revisit a topic<select className="input-field mt-2" value={editing ?? ""} onChange={e => setEditing(e.target.value ? e.target.value as ProfileQuestionId : null)}><option value="">Continue questions</option>{PROFILE_QUESTIONS.map(q => <option key={q.id} value={q.id}>{label(q.id)}</option>)}</select></label></details>
      <label className="flex gap-3"><input type="checkbox" checked={profile.offersConsent} disabled={busy} onChange={e => void mutate({ op: "update", offersConsent: e.target.checked })} /><span>Tailor in-app offers using my saved preferences, when available.</span></label><p className="text-xs text-muted">Saved budgets and dietary preferences guide suggestions; today’s request takes priority. Pantry quantities and purchases always need your confirmation. Merchant prices, stock and promotions still require verification.</p>
      <div className="flex flex-wrap gap-4"><button type="button" disabled={busy} className="underline" onClick={() => void mutate({ op: "disable" })}>Disable & forget preferences</button><button type="button" disabled={busy} className="underline" onClick={() => void mutate({ op: "delete" })}>Delete Noah’s memory</button></div>
    </div>}
    {notice && <p className="mt-3" role="status">{notice}</p>}
  </section>;
}
