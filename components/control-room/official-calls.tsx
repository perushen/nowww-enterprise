import { Phone, Siren } from "lucide-react";
import { safetyResponse, type SafetyAction } from "@/lib/safety";

/**
 * The official emergency numbers, as large Call buttons.
 *
 * On every Control Room screen, at every state, because the directive's first
 * rule is that nothing -- sign-in, verification, payment, a responder who has
 * not accepted -- may stand between somebody and 10111. Rendered from the
 * bundle with no request, so it is there with no signal too.
 */
export function OfficialCalls({ lead = false, id = "official-calls-title" }: { lead?: boolean; id?: string }) {
  const calls = safetyResponse("emergency").actions.filter(
    (a): a is Extract<SafetyAction, { kind: "call" }> => a.kind === "call",
  );
  return (
    <section className={"official-help" + (lead ? " is-leading" : "")} aria-labelledby={id}>
      <h2 id={id}><Siren size={18} aria-hidden /> {lead ? "Call for help first" : "Official emergency services"}</h2>
      <p>Free, answered by the services themselves, and never behind NOWWW. Call these first if anyone is in danger.</p>
      <div className="safety-actions">
        {calls.map((call) => (
          <a key={call.number} className="safety-action" href={"tel:" + call.number}>
            <Phone size={20} aria-hidden />
            <span>
              <b>{call.label}</b>
              <small>{call.number} · {call.detail}</small>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
