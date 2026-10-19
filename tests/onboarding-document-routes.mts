import assert from "node:assert/strict";
import test from "node:test";

/**
 * Uploading an identity document, end to end through the routes.
 *
 * Before this the platform asked an applicant to tick "SA ID or passport" and
 * an operator approved a driver to carry passengers on the strength of that
 * tick. These routes are the evidence path, so every way of subverting them is
 * worth a test: claiming somebody else's folder, reporting a kind the path does
 * not carry, reporting an upload that never happened.
 *
 * Isolated: no database, no Supabase, no network. The storage seam stands in for
 * the bucket, and the bucket's own policies are proved separately against a real
 * PostgreSQL by `npm run verify:rls`.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
});
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const DRIVER_SB = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER_SB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

let users: Row[];
let documents: Row[];
let stored: Set<string>;
let lockedDriver: string | null = null;

function reset() {
  users = [
    { id: "driver", email: "driver@test.invalid", name: "General", phone: "+27821111111", role: "DRIVER", supabaseId: DRIVER_SB },
    { id: "merchant", email: "shop@test.invalid", name: "Shop", phone: "+27821111112", role: "VENDOR", supabaseId: OTHER_SB },
    { id: "customer", email: "cust@test.invalid", name: "Cust", phone: "+27821111113", role: "USER", supabaseId: "cccccccc-cccc-cccc-cccc-cccccccccccc" },
    { id: "ghost", email: "ghost@test.invalid", name: "Ghost", phone: "+27821111114", role: "DRIVER", supabaseId: null },
  ];
  documents = [];
  stored = new Set();
  resetRateLimits();
}

Object.assign(globalThis, {
  prisma: {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const snapshot = documents.map((document) => ({ ...document }));
      lockedDriver = null;
      try { return await work((globalThis as unknown as { prisma: unknown }).prisma); }
      catch (error) { documents = snapshot; throw error; }
      finally { lockedDriver = null; }
    },
    driver: {
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        assert.equal(data.userId, where.userId, "the driver-row lock must be a no-op");
        const driver = users.find((user) => user.id === where.userId && user.role === "DRIVER");
        lockedDriver = driver ? String(driver.id) : null;
        return { count: driver ? 1 : 0 };
      },
    },
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
      findFirst: async ({ where }: { where: Row }) =>
        users.find((u) => u.supabaseId === where.supabaseId) ?? null,
    },
    onboardingDocument: {
      findMany: async ({ where }: { where: Row }) =>
        documents
          .filter((d) => d.userId === where.userId)
          .sort((a, b) => Number(b.uploadedAt) - Number(a.uploadedAt)),
      findUnique: async ({ where }: { where: Row }) =>
        documents.find((d) => d.storagePath === where.storagePath) ?? null,
      create: async ({ data }: { data: Row }) => {
        if (users.some((user) => user.id === data.userId && user.role === "DRIVER")) {
          assert.equal(lockedDriver, data.userId, "recording a driver document requires the shared eligibility lock");
        }
        const row = { id: `doc${documents.length + 1}`, uploadedAt: new Date(), reviewedAt: null, ...data };
        documents.push(row);

        return row;
      },
    },
  },
  // The bucket. `exists` answers only for objects this test says were uploaded,
  // which is what makes "reported an upload that never happened" testable.
  nowwwOnboardingStorage: async () => ({
    signedReadUrl: async (path: string) => (stored.has(path) ? `https://storage.invalid/${path}?token=x` : null),
    exists: async (path: string) => stored.has(path),
  }),
});

const target = await import("../app/api/onboarding/documents/target/route");
const documentsRoute = await import("../app/api/onboarding/documents/route");
// The limiter is real and shared across these tests: twenty document calls per
// five minutes is a deliberately tight policy, and without this the later tests
// would fail with a 429 that is the limiter working rather than a defect.
const { resetRateLimits } = await import("../lib/rate-limit");

const asUser = (id: string) => ({ "content-type": "application/json", "x-nowww-user-id": id });

const targetRequest = (id: string, body: unknown) =>
  new Request("https://nowww.invalid/api/onboarding/documents/target", {
    method: "POST", headers: asUser(id), body: JSON.stringify(body),
  });

const reportRequest = (id: string, body: unknown) =>
  new Request("https://nowww.invalid/api/onboarding/documents", {
    method: "POST", headers: asUser(id), body: JSON.stringify(body),
  });

const listRequest = (id: string) =>
  new Request("https://nowww.invalid/api/onboarding/documents", { headers: asUser(id) });

const json = async (res: Response) => (await res.json()) as Record<string, never>;

/** Ask for a path the way a client would, then say the file arrived. */
async function issueAndUpload(userId: string, kind: string, contentType = "image/jpeg") {
  const res = await target.POST(targetRequest(userId, { kind, contentType, sizeBytes: 2048 }));
  assert.equal(res.status, 200, `issuing a path for ${kind}`);
  const { storagePath } = (await res.json()) as { storagePath: string };
  stored.add(storagePath);
  return storagePath;
}

test("nobody signed in is asked to sign in, not handed a path", async () => {
  reset();
  const res = await target.POST(
    new Request("https://nowww.invalid/api/onboarding/documents/target", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "id", contentType: "image/jpeg", sizeBytes: 100 }),
    }),
  );
  assert.equal(res.status, 401);
  assert.equal((await json(res)).storagePath, undefined);
});

test("a customer may upload their ID and a selfie for Control Room, and nothing an applicant uploads", async () => {
  // Control Room help needs an operator to confirm identity (docs/CONTROL_ROOM.md),
  // so a customer is given a path for exactly those two, in their own folder.
  reset();
  for (const kind of ["id", "selfie"]) {
    const res = await target.POST(targetRequest("customer", { kind, contentType: "image/jpeg", sizeBytes: 100 }));
    assert.equal(res.status, 200, kind);
    assert.match(String((await json(res)).storagePath), new RegExp(`^cccccccc-cccc-cccc-cccc-cccccccccccc/${kind}/`));
  }
  for (const kind of ["license", "registration", "bank", "cipc"]) {
    const res = await target.POST(targetRequest("customer", { kind, contentType: "image/jpeg", sizeBytes: 100 }));
    assert.equal(res.status, 400, `a customer was given a path for ${kind}`);
  }
});

test("an account the auth service does not know cannot be given a folder", async () => {
  reset();
  // The prefix has to be auth.uid() or no policy will ever match it, so the
  // honest answer is to refuse rather than to issue a path nobody can read.
  const res = await target.POST(targetRequest("ghost", { kind: "id", contentType: "image/jpeg", sizeBytes: 100 }));
  assert.equal(res.status, 409);
  assert.equal((await json(res)).storagePath, undefined);
});

test("the path begins with the auth id, never with our own account id", async () => {
  reset();
  const path = await issueAndUpload("driver", "id");
  assert.ok(path.startsWith(`${DRIVER_SB}/`), path);
  assert.ok(!path.includes("driver/"), path);
  assert.match(path, /^[0-9a-f-]{36}\/id\/[0-9a-f-]{36}\.jpg$/);
});

test("the extension comes from the content type, not from any filename", async () => {
  reset();
  const res = await target.POST(targetRequest("driver", { kind: "id", contentType: "application/pdf", sizeBytes: 100 }));
  const { storagePath } = (await res.json()) as { storagePath: string };
  assert.ok(storagePath.endsWith(".pdf"), storagePath);
});

test("a document the application does not ask for is refused", async () => {
  reset();
  // "cipc" is a merchant document; a driver asking for it is asking for a folder
  // their checklist has no use for.
  for (const kind of ["cipc", "passport", "../../etc", ""]) {
    const res = await target.POST(targetRequest("driver", { kind, contentType: "image/jpeg", sizeBytes: 100 }));
    assert.equal(res.status, 400, `kind ${JSON.stringify(kind)}`);
  }
});

test("an SVG is refused although it is an image", async () => {
  reset();
  // It can carry script, and an operator opening one from a signed URL would be
  // running an applicant's code.
  const res = await target.POST(targetRequest("driver", { kind: "id", contentType: "image/svg+xml", sizeBytes: 100 }));
  assert.equal(res.status, 400);
});

test("a file larger than the limit is refused before it is uploaded", async () => {
  reset();
  const res = await target.POST(targetRequest("driver", { kind: "id", contentType: "image/jpeg", sizeBytes: 11 * 1024 * 1024 }));
  assert.equal(res.status, 400);
  assert.match((await json(res)).error as unknown as string, /10MB/);
});

test("an upload that arrived is recorded once, and a retry does not double it", async () => {
  reset();
  const path = await issueAndUpload("driver", "id");
  const first = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path, originalName: "my id.jpg",
  }));
  assert.equal(first.status, 201);
  assert.equal((await json(first)).recorded as unknown as string, "new");

  const again = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path,
  }));
  assert.equal(again.status, 200);
  assert.equal((await json(again)).recorded as unknown as string, "already");
  assert.equal(documents.length, 1);
});

test("a filename is kept for the operator to read but never shapes the path", async () => {
  reset();
  const path = await issueAndUpload("driver", "license");
  await documentsRoute.POST(reportRequest("driver", {
    kind: "license", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path,
    originalName: "../../etc/passwd\u0000.jpg",
  }));
  const row = documents[0];
  assert.equal(row.storagePath, path);
  assert.equal(row.originalName, ".. .. etc passwd.jpg");
});

test("an upload that never happened cannot complete a checklist", async () => {
  reset();
  const res = await target.POST(targetRequest("driver", { kind: "id", contentType: "image/jpeg", sizeBytes: 2048 }));
  const { storagePath } = (await res.json()) as { storagePath: string };
  // Deliberately not added to `stored`: the path was issued, the file was not sent.
  const reported = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath,
  }));
  assert.equal(reported.status, 409);
  assert.equal(documents.length, 0);
});

test("another applicant's folder cannot be claimed", async () => {
  reset();
  const theirs = await issueAndUpload("merchant", "cipc");
  const res = await documentsRoute.POST(reportRequest("driver", {
    kind: "cipc", contentType: "image/jpeg", sizeBytes: 2048, storagePath: theirs,
  }));
  assert.ok(res.status === 400 || res.status === 409, String(res.status));
  assert.equal(documents.length, 0);
});

test("an id that merely prefixes another's is not the same owner", async () => {
  reset();
  // "abc" prefixes "abcd", so a prefix match without the separator would let one
  // applicant claim another's documents.
  const path = await issueAndUpload("driver", "id");
  const neighbour = path.replace(DRIVER_SB, `${DRIVER_SB}x`);
  stored.add(neighbour);
  const res = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: neighbour,
  }));
  assert.equal(res.status, 400);
  assert.equal(documents.length, 0);
});

test("the reported kind has to be the kind the path carries", async () => {
  reset();
  const path = await issueAndUpload("driver", "photo");
  const res = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path,
  }));
  assert.equal(res.status, 400);
  assert.equal(documents.length, 0);
});

test("the reported content type has to match the extension the path carries", async () => {
  reset();
  const path = await issueAndUpload("driver", "id", "image/jpeg");
  const res = await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "application/pdf", sizeBytes: 2048, storagePath: path,
  }));
  assert.equal(res.status, 400);
  assert.equal(documents.length, 0);
});

test("a malformed body is a 400 rather than a 500", async () => {
  reset();
  const res = await documentsRoute.POST(new Request("https://nowww.invalid/api/onboarding/documents", {
    method: "POST", headers: asUser("driver"), body: "not json",
  }));
  assert.equal(res.status, 400);
});

test("the list says what is still outstanding and never hands out a storage path", async () => {
  reset();
  const path = await issueAndUpload("driver", "id");
  await documentsRoute.POST(reportRequest("driver", {
    kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path, originalName: "id.jpg",
  }));

  const res = await documentsRoute.GET(listRequest("driver"));
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.ok(!body.includes(path), "a storage path reached the applicant's list");

  const parsed = JSON.parse(body) as {
    checklist: Array<{ id: string; uploaded: boolean; required: boolean; linkIssuedAt: string | null }>;
    outstanding: string[];
    documents: Array<Record<string, unknown>>;
  };
  assert.equal(parsed.checklist.find((c) => c.id === "id")?.uploaded, true);
  assert.equal(parsed.checklist.find((c) => c.id === "license")?.uploaded, false);
  // The optional one is not outstanding; the required ones that are missing are.
  assert.ok(!parsed.outstanding.some((label) => /optional/i.test(label)));
  assert.ok(parsed.outstanding.length >= 3, parsed.outstanding.join(", "));
  assert.equal(parsed.documents[0].storagePath, undefined);
  // Nobody has been issued a link, so nothing claims anybody has looked.
  assert.equal(parsed.checklist.find((c) => c.id === "id")?.linkIssuedAt, null);
});

test("one applicant's list is only their own", async () => {
  reset();
  const mine = await issueAndUpload("driver", "id");
  await documentsRoute.POST(reportRequest("driver", { kind: "id", contentType: "image/jpeg", sizeBytes: 2048, storagePath: mine }));
  const theirs = await issueAndUpload("merchant", "cipc");
  await documentsRoute.POST(reportRequest("merchant", { kind: "cipc", contentType: "image/jpeg", sizeBytes: 2048, storagePath: theirs }));

  const res = await documentsRoute.GET(listRequest("merchant"));
  const parsed = (await res.json()) as { documents: Array<{ kind: string }> };
  assert.deepEqual(parsed.documents.map((d) => d.kind), ["cipc"]);
});

test("a re-upload leaves the first in place and the newest is what the checklist counts", async () => {
  reset();
  const first = await issueAndUpload("driver", "license");
  await documentsRoute.POST(reportRequest("driver", { kind: "license", contentType: "image/jpeg", sizeBytes: 2048, storagePath: first, originalName: "blurry.jpg" }));
  // A second upload of the same kind, a moment later.
  const second = await issueAndUpload("driver", "license");
  documents[0].uploadedAt = new Date(Date.now() - 60_000);
  await documentsRoute.POST(reportRequest("driver", { kind: "license", contentType: "image/jpeg", sizeBytes: 2048, storagePath: second, originalName: "clear.jpg" }));

  assert.equal(documents.length, 2, "the earlier upload is evidence and must not be replaced");
  const res = await documentsRoute.GET(listRequest("driver"));
  const parsed = (await res.json()) as { checklist: Array<{ id: string; originalName: string | null }> };
  assert.equal(parsed.checklist.find((c) => c.id === "license")?.originalName, "clear.jpg");
});

test("a null body is a 400, not a 500", async () => {
  reset();
  // `null` is valid JSON, so req.json() returns it without throwing and the
  // catch never runs. Reaching body.kind on null is a TypeError, which observed()
  // turns into a 500 with a reference number for something the caller could have
  // been told plainly. tests/referral-route.mts exists because of this exact bug.
  for (const route of [target.POST, documentsRoute.POST]) {
    const res = await route(new Request("https://nowww.invalid/api/onboarding/documents", {
      method: "POST", headers: asUser("driver"), body: "null",
    }));
    assert.equal(res.status, 400, `got ${res.status}`);
  }
});
