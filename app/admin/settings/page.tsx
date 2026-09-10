import { Button } from "@/components/ui/button";
import { hasMapbox, hasStripe, hasSupabase } from "@/lib/env";
import { credentialSource, vertexConfigured } from "@/lib/ai/vertex";

function Status({ ok, readyLabel = "Connected", waitLabel = "Not configured" }: {
  ok: boolean;
  readyLabel?: string;
  waitLabel?: string;
}) {
  return (
    <span className={ok ? "text-primary" : "text-warning"}>
      {ok ? readyLabel : waitLabel}
    </span>
  );
}

export default function AdminSettingsPage() {
  const supabase = hasSupabase();
  const stripe = hasStripe();
  const mapbox = hasMapbox();
  const vertex = vertexConfigured();
  const vertexAuth = credentialSource();
  const db = Boolean(process.env.DATABASE_URL);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-muted">
          Integration status from server environment.
        </p>
      </div>

      <section className="space-y-4 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6">
        <h2 className="font-semibold">Organization</h2>
        <label className="block space-y-2 text-sm">
          <span className="text-muted">Display name</span>
          <input
            defaultValue="nowww Enterprise"
            className="h-11 w-full rounded-lg border border-foreground/15 bg-background/50 px-3 outline-none focus:border-primary"
          />
        </label>
        <label className="block space-y-2 text-sm">
          <span className="text-muted">Primary region</span>
          <select className="h-11 w-full rounded-lg border border-foreground/15 bg-background/50 px-3 outline-none focus:border-primary">
            <option>South Africa</option>
            <option>Expanding soon</option>
          </select>
        </label>
        <Button>Save changes</Button>
      </section>

      <section className="space-y-3 rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6">
        <h2 className="font-semibold">Integrations</h2>
        <ul className="space-y-3 text-sm text-muted">
          <li className="flex justify-between border-b border-foreground/5 pb-3">
            <span>Vertex AI ({vertexAuth})</span>
            <Status ok={vertex} readyLabel="Configured" waitLabel="Set GOOGLE_CLOUD_PROJECT + ADC" />
          </li>
          <li className="flex justify-between border-b border-foreground/5 pb-3">
            <span>Supabase Auth</span>
            <Status ok={supabase} readyLabel="Live" waitLabel="Add URL + anon key" />
          </li>
          <li className="flex justify-between border-b border-foreground/5 pb-3">
            <span>Prisma / PostgreSQL</span>
            <Status ok={db} readyLabel="DATABASE_URL set" />
          </li>
          <li className="flex justify-between border-b border-foreground/5 pb-3">
            <span>Stripe (cards · ZAR)</span>
            <Status
              ok={stripe}
              readyLabel="Live"
              waitLabel="Add STRIPE_SECRET_KEY"
            />
          </li>
          <li className="flex justify-between">
            <span>Mapbox Live Map</span>
            <Status ok={mapbox} readyLabel="Live" waitLabel="Add public token" />
          </li>
        </ul>
        <p className="pt-2 text-xs text-muted">
          Configure secrets in <code className="text-muted">.env</code>. See{" "}
          <code className="text-muted">.env.example</code>.
        </p>
      </section>
    </div>
  );
}
