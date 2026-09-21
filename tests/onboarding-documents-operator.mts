import assert from "node:assert/strict";
import test from "node:test";

/**
 * What the person deciding on an application can actually see.
 *
 * The approval queue used to hand an operator a name, a phone number and a row
 * of ticks the applicant had made themselves. This is the other half: the
 * documents behind the application, reachable only by an operator, only through
 * a link that dies in two minutes, and never as a storage path.
 *
 * Isolated: no database, no Supabase, no network.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  // Without this the admin guard opens to everybody when Supabase is absent,
  // and every assertion below would be about nothing.
  ADMIN_REQUIRE_AUTH: "true",
});
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

let users: Row[];
let drivers: Row[];
let vendors: Row[];
let documents: Row[];
/** Paths the storage policies will sign for this operator. */
let readable: Set<string>;

function reset() {
  users = [
    { id: "op", email: "ops@nowww.invalid", name: "Operator", phone: "+27820000001", role: "ADMIN", supabaseId: "sb-op" },
    { id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111111", role: "DRIVER", supabaseId: "sb-driver" },
    { id: "nosy", email: "nosy@test.invalid", name: "Nosy", phone: "+27821111119", role: "USER", supabaseId: "sb-nosy" },
  ];
  drivers = [{ id: "drv1", userId: "driver" }];
  vendors = [{ id: "ven1", userId: "driver" }];
  documents = [
    { id: "d1", userId: "driver", kind: "id", storagePath: "sb-driver/id/11111111-1111-1111-1111-111111111111.jpg", contentType: "image/jpeg", sizeBytes: 2048, originalName: "id.jpg", uploadedAt: new Date(), reviewedAt: null, reviewedById: null },
    { id: "d2", userId: "driver", kind: "license", storagePath: "sb-driver/license/22222222-2222-2222-2222-222222222222.pdf", contentType: "application/pdf", sizeBytes: 4096, originalName: "licence.pdf", uploadedAt: new Date(), reviewedAt: null, reviewedById: null },
  ];
  readable = new Set(documents.map((d) => String(d.storagePath)));
  resetRateLimits();
}

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
      findFirst: async ({ where }: { where: Row }) =>
        users.find((u) => u.supabaseId === where.supabaseId) ?? null,
    },
    driver: { findUnique: async ({ where }: { where: Row }) => drivers.find((d) => d.id === where.id) ?? null },
    vendor: { findUnique: async ({ where }: { where: Row }) => vendors.find((v) => v.id === where.id) ?? null },
    onboardingDocument: {
      // Honours `kind`, because the route now narrows on it. A stub that ignored
      // the filter would pass a test asserting the narrowing works.
      findMany: async ({ where }: { where: Row }) =>
        documents.filter((d) => d.userId === where.userId && (!where.kind || d.kind === where.kind)),
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Row }) => {
        let count = 0;
        for (const row of documents) {
          if (where.id.in.includes(String(row.id))) { Object.assign(row, data); count++; }
        }
        return { count };
      },
    },
  },
  nowwwOnboardingStorage: async () => ({
    signedReadUrl: async (path: string) => (readable.has(path) ? `https://storage.invalid/${path}?token=live` : null),
    exists: async (path: string) => readable.has(path),
  }),
});

const route = await import("../app/api/admin/approvals/documents/route");
const { resetRateLimits } = await import("../lib/rate-limit");
reset();

const ask = (who: string | null, query: string) =>
  new Request(`https://nowww.invalid/api/admin/approvals/documents?${query}`, {
    headers: who ? { "x-nowww-user-id": who } : {},
  });

test("somebody who is not an operator is refused", async () => {
  reset();
  for (const who of [null, "nosy", "driver"]) {
    const res = await route.GET(ask(who, "actor=DRIVER&id=drv1"));
    assert.ok(res.status === 401 || res.status === 403, `${who}: ${res.status}`);
  }
});

test("an operator gets a live link per document and no storage path", async () => {
  reset();
  const res = await route.GET(ask("op", "actor=DRIVER&id=drv1"));
  assert.equal(res.status, 200);
  const text = await res.text();
  // The path is never a field of its own. It is inside the signed URL, which is
  // unavoidable and is also the point: the URL is the only way to reach the
  // object, and it stops working in two minutes.
  assert.ok(!text.includes(`"storagePath"`), "a storage path reached the operator as a field");
  const body = JSON.parse(text) as {
    documents: Array<{ id: string; label: string; url: string | null; expiresInSeconds: number | null }>;
    operatorStorageReady: boolean;
    notice: string;
    missingRequired: string[];
  };
  assert.equal(body.documents.length, 2);
  assert.ok(body.documents.every((d) => d.url?.startsWith("https://")));
  assert.ok(body.documents.every((d) => d.expiresInSeconds === 120));
  // Each link points at that document's own object, not at whichever was signed last.
  for (const row of documents) {
    const link = body.documents.find((d) => d.id === row.id)?.url;
    assert.ok(link?.includes(String(row.storagePath)), `link for ${row.id}`);
  }
  assert.equal(body.operatorStorageReady, true);
  // The label comes from the checklist, so an operator reads "SA ID or
  // passport" rather than the identifier "id".
  assert.equal(body.documents.find((d) => d.id === "d1")?.label, "SA ID or passport");
  // What is still missing is named, because an empty space is easy to miss.
  assert.deepEqual(body.missingRequired.sort(), ["Profile photo", "Vehicle registration (disc)"]);
  assert.match(body.notice, /has not been checked against Home Affairs, NaTIS or CIPC/i);
});

test("issuing a link is recorded, and is not called reading the document", async () => {
  reset();
  await route.GET(ask("op", "actor=DRIVER&id=drv1"));
  assert.ok(documents.every((d) => d.reviewedAt instanceof Date));
  assert.ok(documents.every((d) => d.reviewedById === "op"));
});

test("a database that refuses the operator says so instead of looking empty", async () => {
  reset();
  readable.clear();
  const res = await route.GET(ask("op", "actor=DRIVER&id=drv1"));
  const body = (await res.json()) as { documents: Array<{ url: string | null }>; operatorStorageReady: boolean; remedy: string | null };
  assert.equal(res.status, 200);
  assert.equal(body.documents.length, 2, "the documents exist; it is the links that were refused");
  assert.ok(body.documents.every((d) => d.url === null));
  assert.equal(body.operatorStorageReady, false);
  assert.match(String(body.remedy), /public\.profiles/);
  // Nothing was recorded as issued, because nothing was issued.
  assert.ok(documents.every((d) => d.reviewedAt === null));
});

test("an applicant with nothing uploaded is not a broken operator", async () => {
  reset();
  documents.length = 0;
  const res = await route.GET(ask("op", "actor=DRIVER&id=drv1"));
  const body = (await res.json()) as { operatorStorageReady: boolean; remedy: string | null; missingRequired: string[] };
  assert.equal(body.operatorStorageReady, true);
  assert.equal(body.remedy, null);
  assert.equal(body.missingRequired.length, 4);
});

test("a nonsense actor or a missing application is refused cleanly", async () => {
  reset();
  assert.equal((await route.GET(ask("op", "actor=PIRATE&id=drv1"))).status, 400);
  assert.equal((await route.GET(ask("op", "actor=DRIVER"))).status, 400);
  assert.equal((await route.GET(ask("op", "actor=DRIVER&id=nope"))).status, 404);
});

test("a merchant application reads the merchant checklist", async () => {
  reset();
  const res = await route.GET(ask("op", "actor=MERCHANT&id=ven1"));
  const body = (await res.json()) as { documents: Array<{ id: string; label: string }>; missingRequired: string[] };
  // "id" is on both checklists and keeps its own wording on each.
  assert.equal(body.documents.find((d) => d.id === "d1")?.label, "Owner SA ID");
  assert.ok(body.missingRequired.includes("CIPC / business registration"));
});

/**
 * Asking for one document, when that is all the task needs.
 *
 * Setting up a payout needs the bank letter. Signing links to somebody's ID and
 * licence as a side effect of paying them is more of their documents opened,
 * and more marked as looked at, than the job called for.
 */
test("an operator can ask for a single kind of document", async () => {
  reset();
  documents.push({
    id: "d3", userId: "driver", kind: "bank",
    storagePath: "sb-driver/bank/33333333-3333-3333-3333-333333333333.pdf",
    contentType: "application/pdf", sizeBytes: 1024, originalName: "letter.pdf",
    uploadedAt: new Date(), reviewedAt: null, reviewedById: null,
  });
  readable.add("sb-driver/bank/33333333-3333-3333-3333-333333333333.pdf");

  const res = await route.GET(ask("op", "actor=DRIVER&id=drv1&kind=bank"));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { documents: Array<{ kind: string }>; missingRequired: string[] };
  assert.deepEqual(body.documents.map((d) => d.kind), ["bank"]);
  // Nothing else was signed, so nothing else is marked as looked at.
  assert.equal(documents.find((d) => d.id === "d1")?.reviewedAt, null);
  assert.equal(documents.find((d) => d.id === "d2")?.reviewedAt, null);
  assert.ok(documents.find((d) => d.id === "d3")?.reviewedAt instanceof Date);
});

test("narrowed to one kind, it does not claim to know what else is missing", async () => {
  reset();
  const res = await route.GET(ask("op", "actor=DRIVER&id=drv1&kind=id"));
  const body = (await res.json()) as { missingRequired: string[] };
  // The rest of the checklist was not looked at, so saying it is complete or
  // incomplete would be a statement about data this request never read.
  assert.deepEqual(body.missingRequired, []);
});

test("a kind this application does not ask for is refused", async () => {
  reset();
  for (const kind of ["cipc", "passport", "../secrets", "BANK; drop table"]) {
    const res = await route.GET(ask("op", `actor=DRIVER&id=drv1&kind=${encodeURIComponent(kind)}`));
    assert.equal(res.status, 400, kind);
  }
});
