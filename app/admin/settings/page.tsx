import { Button } from "@/components/ui/button";
import { hasMapbox, hasOzow, hasStripe, hasSupabase } from "@/lib/env";

function Status({ ok, readyLabel = "Connected", waitLabel = "Not configured" }: {
  ok: boolean;
  readyLabel?: string;
  waitLabel?: string;
}) {
  return (
    <span className={ok ? "text-primary" : "text-yellow-400"}>
      {ok ? readyLabel : waitLabel}
    </span>
  );
}

export default function AdminSettingsPage() {
  const supabase = hasSupabase();
  const stripe = hasStripe();
  const ozow = hasOzow();
  const mapbox = hasMapbox();
  const grok = Boolean(process.env.XAI_API_KEY);
  const db = Boolean(process.env.DATABASE_URL);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-gray-400">
          Integration status from server environment.
        </p>
      </div>

      <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <h2 className="font-semibold">Organization</h2>
        <label className="block space-y-2 text-sm">
          <span className="text-gray-400">Display name</span>
          <input
            defaultValue="nowww Enterprise"
            className="h-11 w-full rounded-lg border border-white/15 bg-black/50 px-3 outline-none focus:border-primary"
          />
        </label>
        <label className="block space-y-2 text-sm">
          <span className="text-gray-400">Primary region</span>
          <select className="h-11 w-full rounded-lg border border-white/15 bg-black/50 px-3 outline-none focus:border-primary">
            <option>South Africa</option>
            <option>Expanding soon</option>
          </select>
        </label>
        <Button>Save changes</Button>
      </section>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <h2 className="font-semibold">Integrations</h2>
        <ul className="space-y-3 text-sm text-gray-400">
          <li className="flex justify-between border-b border-white/5 pb-3">
            <span>Grok / SpaceXAI</span>
            <Status ok={grok} readyLabel="Live" waitLabel="Missing XAI_API_KEY" />
          </li>
          <li className="flex justify-between border-b border-white/5 pb-3">
            <span>Supabase Auth</span>
            <Status ok={supabase} readyLabel="Live" waitLabel="Add URL + anon key" />
          </li>
          <li className="flex justify-between border-b border-white/5 pb-3">
            <span>Prisma / PostgreSQL</span>
            <Status ok={db} readyLabel="DATABASE_URL set" />
          </li>
          <li className="flex justify-between border-b border-white/5 pb-3">
            <span>Stripe (cards)</span>
            <Status
              ok={stripe}
              readyLabel="Live"
              waitLabel="Add STRIPE_SECRET_KEY"
            />
          </li>
          <li className="flex justify-between border-b border-white/5 pb-3">
            <span>Ozow Instant EFT</span>
            <Status
              ok={ozow}
              readyLabel="Live"
              waitLabel="Add OZOW_SITE_CODE + PRIVATE_KEY"
            />
          </li>
          <li className="flex justify-between">
            <span>Mapbox Live Map</span>
            <Status ok={mapbox} readyLabel="Live" waitLabel="Add public token" />
          </li>
        </ul>
        <p className="pt-2 text-xs text-gray-600">
          Configure secrets in <code className="text-gray-400">.env</code>. See{" "}
          <code className="text-gray-400">.env.example</code>.
        </p>
      </section>
    </div>
  );
}
