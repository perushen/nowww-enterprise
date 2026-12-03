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
  // The only mount effect retires callbacks on account change/unmount. It
  // must not request links or call the explicit document-loading action.
  const effects = [...panel.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\}, \[\]\)/g)];
  assert.equal(effects.length, 1, "only the lifecycle retirement effect is expected");
  assert.equal((panel.match(/useEffect\(/g) ?? []).length, effects.length, "no additional mount effects may load private documents");
  assert.doesNotMatch(effects[0][1], /apiFetch|fetch\(|open\(/, "private links are requested only by an explicit operator action");
  assert.match(panel, /onClick=\{\(\) => void open\(\)\}/, "an explicit button opens private documents");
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

/**
 * The payouts screen, and the four numbers it must not collapse into one.
 *
 * "Owed" is what the ledger allocated, "in progress" is money for orders not yet
 * delivered, "moving" is a transfer with the bank whose outcome is unknown, and
 * "ready" is the only one an operator may act on. A screen showing a single
 * figure is how somebody pays for an order that never arrived, or pays twice
 * because they refreshed.
 */
const payoutsScreen = code(read("app/admin/payouts/page.tsx"));

test("the payouts screen shows what is ready separately from what is owed", () => {
  for (const field of ["readyCents", "owedCents", "unsettledCents", "inFlightCents", "paidCents"]) {
    assert.match(payoutsScreen, new RegExp(`balance\\.${field}`), field);
  }
});

test("a transfer cannot be started while one is already moving", () => {
  // The server refuses this too. Both, because a disabled button is the thing
  // that stops a second press and the server is what makes it true.
  assert.match(payoutsScreen, /balance\.inFlightCents > 0/);
});

test("the screen never keeps an account number after posting it", () => {
  // There is no reason for one to sit in a browser tab once the provider has it.
  assert.match(payoutsScreen, /setAccountNumber\(""\)/);
  assert.ok(!/localStorage|sessionStorage/.test(payoutsScreen), "bank details must not be persisted in the browser");
});

test("the screen says plainly that a recorded EFT is not confirmed by anything", () => {
  assert.match(payoutsScreen, /cannot confirm a manual EFT|Nothing here can confirm/i);
});

test("a provider waiting for a one-time pin is not shown as a payment in progress", () => {
  // It will never move on its own, and the remedy is a provider setting.
  assert.match(payoutsScreen, /needsProviderOtp/);
  assert.match(payoutsScreen, /one-time pin/i);
});

test("test mode is stated on the screen rather than left to be assumed", () => {
  assert.match(payoutsScreen, /test mode/i);
});

test("the payout card opens the bank letter itself, and only that letter", () => {
  // Sending an operator to Approvals to read an account number means opening a
  // page that signs links to the applicant's ID and licence too.
  assert.match(payoutsScreen, /kind=bank/);
  assert.match(payoutsScreen, /Open bank letter/);
});

test("and says so when there is no letter to read", () => {
  assert.match(payoutsScreen, /bankLetterAt/);
  assert.match(payoutsScreen, /not uploaded a bank confirmation letter/i);
});

test("the payouts screen asks for the one-time pin rather than sending the operator away", () => {
  // Keeping Transfers OTP on is a deliberate defence: the secret key alone
  // cannot empty the balance. That only survives if the flow is usable here.
  assert.match(payoutsScreen, /payouts\/finalize/);
  assert.match(payoutsScreen, /Release payment/);
  assert.match(payoutsScreen, /Send a new pin/);
});

test("the pin is cleared on every outcome and never persisted", () => {
  // A second factor sitting in a browser tab beside a signed-in admin session
  // is not a second factor.
  assert.match(payoutsScreen, /setPin\(""\)/);
  assert.ok(!/localStorage|sessionStorage/.test(payoutsScreen));
});

/**
 * Sign-up must not lose somebody at the last button.
 *
 * The server requires a valid South African phone and refuses with a message
 * naming five possible causes at once. All three flows now check on the step
 * where the value is typed, using the server's own rule.
 */
const flows = {
  customer: code(read("components/onboarding/customer-onboarding.tsx")),
  driver: code(read("components/onboarding/driver-onboarding.tsx")),
  merchant: code(read("components/onboarding/merchant-onboarding.tsx")),
};

test("every flow checks the phone before the final step", () => {
  for (const [name, source] of Object.entries(flows)) {
    assert.match(source, /phoneProblem\(phone\)/, `${name} does not check the phone`);
  }
});

test("every flow sends a normalised number, not what was typed", () => {
  // 082 123 4567 is what people write and +27821234567 is what the server takes.
  for (const [name, source] of Object.entries(flows)) {
    assert.match(source, /normaliseSouthAfricanPhone\(phone\)/, `${name} sends the raw string`);
  }
});

test("no flow restates the phone rule instead of importing it", () => {
  // A client check that disagrees with the server either blocks a valid number
  // or promises one that will be refused.
  for (const [name, source] of Object.entries(flows)) {
    assert.ok(!/\\\+27\[1-9\]|\+27\[1-9\]/.test(source), `${name} has its own phone regex`);
  }
});

test("an error is announced rather than only rendered", () => {
  for (const [name, source] of Object.entries(flows)) {
    assert.match(source, /role="alert"/, `${name} error is silent to a screen reader`);
  }
});

test("the customer welcome screen does not name the wrong payment provider", () => {
  // It said "SA-ready Stripe card payments". The provider is Paystack.
  assert.ok(!/Stripe/i.test(flows.customer), "the customer flow still mentions Stripe");
});
