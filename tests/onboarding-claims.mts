import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * What the onboarding screens claim, and what is actually true.
 *
 * The driver's last step used to say "Documents checklist complete" and "Ready
 * to claim marketplace jobs". Neither was true: the checklist was four
 * tick-boxes nobody had looked at, and nothing dispatches until an operator
 * approves the account. The merchant's said the console was the next step, as
 * though the store were open.
 *
 * A screen is easy to soften back. This reads the sources and fails if the
 * claims return, or if the flow stops sending a new applicant to the page where
 * documents actually go.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Comments explain the history and mention the old wording on purpose. */
function code(source: string) {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const driver = code(read("components/onboarding/driver-onboarding.tsx"));
const merchant = code(read("components/onboarding/merchant-onboarding.tsx"));

test("no screen tells an applicant their document checklist is complete", () => {
  for (const [name, source] of [["driver", driver], ["merchant", merchant]] as const) {
    assert.ok(!/checklist complete/i.test(source), `${name} claims the checklist is complete`);
    assert.ok(!/documents (?:are )?(?:verified|approved|checked)/i.test(source), `${name} claims verification`);
  }
});

test("no screen tells an applicant they are ready to work before approval", () => {
  assert.ok(!/Ready to claim marketplace jobs/i.test(driver), "the driver is told they are ready to work");
});

test("both flows say a tick is not an upload", () => {
  assert.match(driver, /does not upload anything/i);
  assert.match(merchant, /does not upload anything/i);
});

test("both flows say an operator has to see the documents", () => {
  assert.match(driver, /operator has to see/i);
  assert.match(merchant, /operator has to see/i);
});

test("a new applicant lands on the page where documents actually go", () => {
  // Registration is the first moment a document can be stored, because only
  // then is there an auth.uid() to own the folder. An applicant dropped on a
  // dashboard has no reason to find this page, and their approval never unblocks.
  assert.match(driver, /router\.push\("\/driver\/documents"\)/);
  assert.match(merchant, /router\.push\("\/merchant\/documents"\)/);
});

test("the upload screens exist and use the shared component", () => {
  for (const path of ["app/driver/documents/page.tsx", "app/merchant/documents/page.tsx"]) {
    const page = read(path);
    assert.match(page, /DocumentUpload/, path);
    assert.match(page, /components\/onboarding\/document-upload/, path);
  }
});

test("the upload component never builds a storage path of its own", () => {
  // The path is the whole security surface: it is what the bucket's policies
  // match on. It is issued by the server and echoed back, never constructed here.
  const upload = code(read("components/onboarding/document-upload.tsx"));
  assert.ok(!/storagePath\s*[:=]\s*`/.test(upload), "the component interpolates a storage path");
  assert.ok(!/randomUUID|crypto\./.test(upload), "the component invents a filename");
  assert.match(upload, /target\.storagePath/, "the component should upload to the path it was issued");
});

test("the operator panel does not fetch documents with the queue", () => {
  // Each link lives two minutes. Loading them for every applicant in the queue
  // would leave a page of live links to strangers' identity documents behind.
  const panel = code(read("components/admin/application-documents.tsx"));
  assert.match(panel, /useState<Document\[\] \| null>\(null\)/, "documents should start unloaded");
  assert.ok(!/useEffect/.test(panel), "the panel loads on demand, not on mount");
});

/**
 * The gate has to be reachable from the screen, or it is just a wall.
 *
 * A 409 the operator cannot act on would send them looking for a way round it,
 * and the way round it -- approving with a recorded reason -- is deliberately
 * the easy path so that nobody needs one.
 */
test("the approvals screen can satisfy the document gate rather than only hit it", () => {
  const page = code(read("app/admin/approvals/page.tsx"));
  assert.match(page, /override: true/, "the screen can send an override");
  assert.match(page, /Approve without documents/, "the operator is offered the deliberate path");
  assert.match(page, /res\.status === 409/, "the block is handled as this applicant's state");
});

test("the block is per applicant, not one banner over the whole queue", () => {
  const page = code(read("app/admin/approvals/page.tsx"));
  // One blocked approval must not put a warning on every other card.
  assert.match(page, /Record<string, \{ message: string; canOverride: boolean \}>/);
});
