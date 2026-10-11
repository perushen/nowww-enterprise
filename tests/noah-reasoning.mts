import assert from "node:assert/strict";
import test from "node:test";

// Isolated: the model is stubbed, so nothing leaves this machine.
//
// Noah's reasoning runs on a third-party model. The model PROPOSES and the
// server AUTHORISES: it may answer only with product ids, every id is checked
// against the catalogue we loaded, and every price comes from our own row. These
// assert a confused or hostile model cannot conjure a product, set a price, or
// smuggle a customer's details out.
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  GOOGLE_CLOUD_PROJECT: "nowww-pilot-test",
  GOOGLE_APPLICATION_CREDENTIALS_JSON: JSON.stringify({
    client_email: "vertex@nowww-pilot-test.iam.gserviceaccount.com",
    private_key: "not-a-real-key",
  }),
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const VENDOR = "v_freshstop";
const OTHER_VENDOR = "v_elsewhere";

const products: Row[] = [
  { id: "p_burger", name: "Beef Snack Burger", price: 24.99, category: "grocery", available: true, servedHot: true, priceConfirmed: false, vendorId: VENDOR },
  { id: "p_chips", name: "Small Chips", price: 9.99, category: "grocery", available: true, servedHot: true, priceConfirmed: false, vendorId: VENDOR },
  { id: "p_other", name: "Something Else", price: 15.0, category: "grocery", available: true, servedHot: false, priceConfirmed: true, vendorId: OTHER_VENDOR },
];

const vendorFor = (id: string) => ({
  id,
  businessName: id === VENDOR ? "FreshStop at Astron Umkomaas" : "Another Shop",
  services: ["GROCERY"],
  approvalStatus: "APPROVED",
  proposalOnly: id === VENDOR,
});

Object.assign(globalThis, {
  prisma: {
    product: {
      findMany: async () => products.map((p) => ({ ...p, vendor: vendorFor(String(p.vendorId)) })),
    },
  },
});

/** Everything sent to the model, so "no customer data left" is checked not assumed. */
let sent: string[] = [];
let reply = "";
let fail = false;
let lastConfig: Record<string, unknown> | undefined;

Object.assign(globalThis, {
  vertexClient: {
    models: {
      generateContent: async ({ contents, config }: { contents: string; config?: { systemInstruction?: string } }) => {
        lastConfig = config;
        sent.push([config?.systemInstruction ?? "", contents].join("\n"));
        if (fail) throw new Error("Permission denied on project nowww-pilot-test; grant roles/aiplatform.user");
        return { text: reply };
      },
    },
  },
});

const { resetRateLimits } = await import("../lib/rate-limit");
const order = await import("../app/api/agent/order/route");
const { boundedNoahCall, noahProviderFailure, NOAH_MODEL_TIMEOUT_MS, NOAH_MODEL_MAX_OUTPUT_TOKENS } = await import("../lib/ai/noah");

test("a stalled model call is bounded and aborted without waiting for its provider", async () => {
  let signal: AbortSignal | undefined;
  await assert.rejects(boundedNoahCall(s => { signal = s; return new Promise(() => {}); }, 5), { name: "NoahTimeoutError" });
  assert.equal(signal?.aborted, true);
});

test("model errors are classified without provider text or credentials in logs", async () => {
  assert.equal(noahProviderFailure(Object.assign(new Error("sk_live_PRIVATE_TOKEN +27820000001 customer@example.com"), { status: 403 })), "provider_auth");
  assert.equal(noahProviderFailure({ status: 429, message: "private" }), "provider_rate_limit");
  assert.equal(noahProviderFailure(new Error("sensitive provider details")), "provider_failure");
  const logs: string[] = [];
  const original = console.log;
  console.log = line => { logs.push(String(line)); };
  try {
    await withReasoning(true, async () => {
      fail = true;
      await order.POST(req("find chips"));
    });
  } finally { console.log = original; }
  assert.ok(logs.some(line => line.includes("noah_provider_failed")));
  assert.ok(logs.every(line => !line.includes("nowww-pilot-test") && !line.includes("aiplatform") && !line.includes("Permission denied")));
});

test("model generation receives a finite output cap, abort signal and no automatic retries", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "Here is an option.", picks: [{ productId: "p_chips", quantity: 1 }], needsClarification: false });
    await order.POST(req("find chips"));
    assert.equal(lastConfig?.maxOutputTokens, NOAH_MODEL_MAX_OUTPUT_TOKENS);
    assert.deepEqual(lastConfig?.httpOptions, { timeout: NOAH_MODEL_TIMEOUT_MS, retryOptions: { attempts: 1 } });
    assert.ok(lastConfig?.abortSignal instanceof AbortSignal);
  });
});

const req = (message: string) =>
  new Request("https://nowww.invalid/api/agent/order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });

function withReasoning(enabled: boolean, run: () => Promise<void>) {
  const previous = process.env.NOWWW_ALLOW_EXTERNAL_AI;
  if (enabled) process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
  else delete process.env.NOWWW_ALLOW_EXTERNAL_AI;
  resetRateLimits();
  sent = [];
  fail = false;
  return run().finally(() => {
    if (previous === undefined) delete process.env.NOWWW_ALLOW_EXTERNAL_AI;
    else process.env.NOWWW_ALLOW_EXTERNAL_AI = previous;
  });
}

test("model prose cannot approve an over-budget selection at catalogue prices", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "This is within your budget and ready to pay.",
      picks: [{ productId: "p_burger", quantity: 2 }], needsClarification: false });
    const payload = await (await order.POST(req("something hot under R30"))).json();
    assert.deepEqual(payload.products, []);
    assert.deepEqual(payload.picks, []);
    assert.equal(payload.needsClarification, true);
    assert.match(payload.reply, /matched items alone cost/);
    assert.doesNotMatch(payload.reply, /ready to pay/);
  });
});

test("a model cannot replace a specifically requested merchant", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "I found this at Missing Shop.",
      picks: [{ productId: "p_burger", quantity: 1 }], needsClarification: false });
    const payload = await (await order.POST(req("a burger from Missing Shop"))).json();
    assert.deepEqual(payload.products, []);
    assert.match(payload.reply, /haven't substituted another merchant/);
  });
});

test("repeated model product ids cannot hide a second quantity from the budget check", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "One burger.",
      picks: [{ productId: "p_burger", quantity: 1 }, { productId: "p_burger", quantity: 20 }], needsClarification: false });
    const payload = await (await order.POST(req("one burger under R30"))).json();
    assert.deepEqual(payload.picks, [{ productId: "p_burger", quantity: 1 }]);
  });
});

test("a product the model invents is discarded", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "Try our famous Double Bacon Deluxe.",
      picks: [{ productId: "p_imaginary", quantity: 1 }, { productId: "p_burger", quantity: 2 }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("something hot"))).json();
    assert.deepEqual(payload.products.map((p: Row) => p.id), ["p_burger"], "only a real id survives");
    assert.deepEqual(payload.picks, [{ productId: "p_burger", quantity: 2 }]);
  });
});

test("the price is ours, never the model's", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "Here is a burger.",
      picks: [{ productId: "p_burger", quantity: 1 }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("a burger"))).json();
    assert.equal(payload.products[0].priceCents, 2499, "the catalogue row decides the price");
    assert.equal(payload.products[0].proposalOnly, true, "and it still carries its own warnings");
  });
});

test("a basket the model spreads across merchants is trimmed to one", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "A bit from each shop.",
      picks: [{ productId: "p_burger", quantity: 1 }, { productId: "p_other", quantity: 1 }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("anything"))).json();
    const vendors = new Set(payload.products.map((p: Row) => p.vendorId));
    assert.equal(vendors.size, 1, "checkout holds one merchant at a time");
    assert.equal(payload.products[0].vendorId, VENDOR);
  });
});

test("nonsense from the model falls back to search rather than an apology", async () => {
  await withReasoning(true, async () => {
    reply = "I am not JSON at all.";
    const payload = await (await order.POST(req("chips"))).json();
    assert.equal(payload.model, "catalogue-search", "the local path answered");
    assert.ok(payload.products.length, "the customer still gets a usable answer");
  });
});

test("a provider failure is invisible to the customer", async () => {
  await withReasoning(true, async () => {
    fail = true;
    const res = await order.POST(req("chips"));
    const payload = await res.json();
    assert.equal(res.status, 200);
    assert.equal(payload.model, "catalogue-search");
    assert.equal(/nowww-pilot-test|aiplatform|roles\//i.test(JSON.stringify(payload)), false);
  });
});

test("with the transfer off, the catalogue never leaves the platform", async () => {
  await withReasoning(false, async () => {
    const payload = await (await order.POST(req("chips"))).json();
    assert.deepEqual(sent, [], "no call may be made at all");
    assert.equal(payload.model, "catalogue-search");
  });
});

test("only the catalogue and the customer's own words are sent", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "ok", picks: [], needsClarification: true });
    await order.POST(req("chips for tonight"));
    const body = sent.join("\n");
    assert.match(body, /Beef Snack Burger/, "the catalogue is what it reasons over");
    assert.match(body, /chips for tonight/, "and the customer's own words");
    // Nothing about who is asking.
    for (const leak of ["@", "+27", "supabaseId", "userId"]) {
      assert.equal(body.includes(leak), false, leak + " must never be sent to a third party");
    }
  });
});

test("a dietary request is refused rather than guessed", async () => {
  await withReasoning(true, async () => {
    // The model is told to return no picks for these; this asserts the app
    // carries that through instead of quietly showing near-misses.
    reply = JSON.stringify({
      reply: "The catalogue has no verified allergen information. Please confirm with the merchant.",
      picks: [],
      needsClarification: true,
    });
    const payload = await (await order.POST(req("anything gluten-free?"))).json();
    assert.deepEqual(payload.products, []);
    assert.equal(payload.needsClarification, true);
    assert.match(payload.reply, /confirm with the merchant/i);
  });
});

test("a shopping list becomes a basket, with quantities", () => testMultiItem());

async function testMultiItem() {
  await withReasoning(true, async () => {
    // A paragraph naming several different items, one of them repeated, plus one
    // the catalogue does not stock. Verified against the real model before this
    // was written down; the stub reproduces what it returned.
    reply = JSON.stringify({
      reply: "I can help you with a Beef Snack Burger and four Small Chips. I could not find any cappuccinos in the catalogue.",
      picks: [
        { productId: "p_burger", quantity: 2 },
        { productId: "p_chips", quantity: 4 },
        { productId: "p_cappuccino", quantity: 2 },
      ],
      needsClarification: false,
    });
    const payload = await (await order.POST(req(
      "two beef burgers, four small chips and a couple of cappuccinos please",
    ))).json();

    assert.deepEqual(payload.picks, [
      { productId: "p_burger", quantity: 2 },
      { productId: "p_chips", quantity: 4 },
    ], "every stocked line is filled with its own quantity, and the rest is dropped");
    assert.equal(payload.products.length, 2);

    // The total the customer will be charged is ours, computed from our rows.
    const total = payload.picks.reduce((sum: number, pick: { productId: string; quantity: number }) => {
      const product = payload.products.find((p: Row) => p.id === pick.productId);
      return sum + Number(product.priceCents) * pick.quantity;
    }, 0);
    assert.equal(total, 2 * 2499 + 4 * 999);
  });
}

test("a reply never shows a product id to the customer", async () => {
  await withReasoning(true, async () => {
    // The model was told to use ids in picks and names in the reply. It once put
    // the id in the reply, and a customer read "two fs_g2g_quarter_chicken".
    reply = JSON.stringify({
      reply: "I can get you two orders of Beef Snack Burger.",
      picks: [{ productId: "p_burger", quantity: 2 }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("two burgers"))).json();
    for (const product of payload.products) {
      assert.equal(String(payload.reply).includes(product.id), false, "the id belongs in picks, not in prose");
    }
  });
});

test("Noah covers a whole errand, not only the shopping", async () => {
  await withReasoning(true, async () => {
    // Verified against the real model first: dinner plus a ride comes back as a
    // basket AND a service, which the keyword path could never do.
    reply = JSON.stringify({
      reply: "Dinner sorted, and I have suggested a ride.",
      picks: [{ productId: "p_burger", quantity: 2 }],
      services: [{ type: "RIDE", title: "Ride to King Shaka Airport", notes: "Confirm pickup and time." }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("dinner for two and a lift to the airport at six"))).json();
    assert.equal(payload.products.length, 1);
    assert.equal(payload.actions.length, 1);
    assert.equal(payload.actions[0].type, "RIDE");
    assert.match(payload.actions[0].title, /King Shaka/);
  });
});

test("a service Noah invents is discarded", async () => {
  await withReasoning(true, async () => {
    // Only what the platform can actually price and dispatch may be offered.
    reply = JSON.stringify({
      reply: "I have booked your flight and a hotel.",
      picks: [],
      services: [
        { type: "FLIGHT", title: "Flight to Cape Town" },
        { type: "HOTEL", title: "Two nights" },
        { type: "RIDE", title: "Ride to the airport" },
      ],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("get me to cape town"))).json();
    assert.deepEqual(payload.actions.map((a: Row) => a.type), ["RIDE"]);
  });
});

test("nothing Noah suggests may create a booking", async () => {
  await withReasoning(true, async () => {
    // The model is not trusted with this: the server sets it. A suggestion that
    // booked a trip would be a trip nobody agreed to.
    reply = JSON.stringify({
      reply: "Booking that now.",
      picks: [],
      services: [{ type: "RIDE", title: "Ride", createBooking: true }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("book me a ride now"))).json();
    assert.equal(payload.actions[0].createBooking, false);
    assert.equal(payload.bookingId, null);
    assert.deepEqual(payload.bookingIds, []);
  });
});

test("a vague request gets a question rather than a guess", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "What kind of food are you in the mood for, or what service do you need today?",
      picks: [],
      services: [],
      needsClarification: true,
    });
    const payload = await (await order.POST(req("sort me out"))).json();
    assert.equal(payload.needsClarification, true);
    assert.deepEqual(payload.products, []);
    assert.match(payload.reply, /\?$/, "a clarifying turn should actually ask something");
  });
});

test("the catalogue cap never silently hides a merchant", async () => {
  const { CATALOGUE_LIMIT, catalogueForModel } = await import("../lib/ai/noah");

  // The catalogue is ordered by name, so a cap that bites deletes the end of the
  // alphabet rather than thinning the shelf evenly. At 120 with five merchants
  // listed, a customer asking for a Zinger got nothing.
  const many = Array.from({ length: CATALOGUE_LIMIT + 50 }, (_, i) => ({
    id: "p" + i,
    name: "Item " + i,
    priceCents: 1000,
    vendorId: i % 2 ? "v1" : "v2",
    merchant: i % 2 ? "First Shop" : "Second Shop",
    category: "grocery",
    proposalOnly: false,
    servedHot: false,
    priceConfirmed: true,
  }));

  const shown = catalogueForModel(many);
  assert.equal(shown.length, CATALOGUE_LIMIT, "the cap still applies");
  assert.equal(new Set(shown.map((p) => p.merchant)).size, 2, "no merchant may vanish entirely");
});

test("past the cap, what the customer asked for is shown, not the start of the alphabet", async () => {
  const { CATALOGUE_LIMIT, catalogueForModel } = await import("../lib/ai/noah");
  const many = Array.from({ length: CATALOGUE_LIMIT + 50 }, (_, i) => ({
    id: "p" + i, name: "Aisle item " + String(i).padStart(4, "0"), priceCents: 1000, vendorId: "v1", merchant: "Big Shop",
    category: "grocery", proposalOnly: false, servedHot: false, priceConfirmed: true,
  }));
  many.push({ ...many[0], id: "zinger", name: "Zinger Burger" });
  assert.equal(catalogueForModel(many).some((p) => p.id === "zinger"), false, "the fixture no longer pushes the item past the cap");
  const shown = catalogueForModel(many, "can I get a zinger burger");
  assert.equal(shown.length, CATALOGUE_LIMIT);
  assert.equal(shown[0].id, "zinger", "the product the customer named was cut by the alphabet");
});

test("today's catalogue fits inside the cap", async () => {
  const { CATALOGUE_LIMIT } = await import("../lib/ai/noah");
  // A tripwire, not a rule: when the real catalogue outgrows this, the answer is
  // retrieval rather than a bigger slice, and this is where that gets noticed.
  assert.ok(CATALOGUE_LIMIT >= 200, "the pilot catalogue is already 175 products");
});

test("a sentence never lands in an address field", async () => {
  await withReasoning(true, async () => {
    // The failure this replaces: a customer asked to go "to the airport
    // tomorrow at 6am" and the destination box was filled with exactly that.
    reply = JSON.stringify({
      reply: "A ride to King Shaka.",
      picks: [],
      services: [{
        type: "RIDE",
        title: "Ride to the airport",
        notes: "Pickup tomorrow at 6am.",
        destinationQuery: "the airport tomorrow at 6am",
      }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("take me to the airport tomorrow at 6am"))).json();
    assert.equal(payload.actions[0].destinationQuery, undefined, "a place carrying a time is not a place");
  });
});

test("a resolved place is carried to the form", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "A ride to King Shaka.",
      picks: [],
      services: [{
        type: "RIDE",
        title: "Ride to the airport",
        notes: "Pickup tomorrow at 6am.",
        pickupQuery: "Umkomaas",
        destinationQuery: "King Shaka International Airport, Durban",
      }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("take me to the airport tomorrow at 6am"))).json();
    assert.equal(payload.actions[0].destinationQuery, "King Shaka International Airport, Durban");
    assert.equal(payload.actions[0].pickupQuery, "Umkomaas");
    assert.equal(payload.actions[0].createBooking, false, "a suggestion still books nothing");
  });
});

test("a clock time is rejected as a place", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "Booked.",
      picks: [],
      services: [{ type: "RIDE", title: "Ride", destinationQuery: "Gateway 18h00" }],
      needsClarification: false,
    });
    const payload = await (await order.POST(req("gateway at 18h00"))).json();
    assert.equal(payload.actions[0].destinationQuery, undefined);
  });
});

test("a request for help skips the catalogue and the model entirely", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "Here is some dinner.", picks: [{ productId: "p_burger", quantity: 1 }], needsClarification: false });
    const payload = await (await order.POST(req("I need help, someone's following me"))).json();
    assert.equal(payload.mode, "safety");
    assert.deepEqual(sent, [], "a person in danger must not wait on, or be sent to, a third-party model");
    assert.deepEqual(payload.products, [], "never offer products to someone asking for help");
    assert.ok(payload.safety.actions.some((a: Row) => a.number === "10111"));
  });
});

test("without the model, a ride sentence still never lands in an address box", async () => {
  await withReasoning(false, async () => {
    const payload = await (await order.POST(req("take me to the airport tomorrow at 6am"))).json();
    const ride = payload.actions.find((a: Row) => a.type === "RIDE");
    assert.ok(ride, "the ride is still offered");
    assert.equal(ride.destinationQuery, undefined, "a place still carrying a time is dropped");
  });
});

// ---- directive §6 and §7: what Noah knows, apart from what NOWWW has ------

test("Noah is told who he is, that he has no web, and what he must never joke about or claim", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "Here you go.", picks: [], needsClarification: true });
    await order.POST(req("hello"));
    const system = sent[0];
    assert.match(system, /NO web access and NO live information/);
    assert.match(system, /Never claim to have searched, browsed, looked up or\s+checked anything/);
    assert.match(system, /never pretend to be human/i);
    assert.match(system, /Never make a joke[\s\S]*emergency[\s\S]*payment problem[\s\S]*grief[\s\S]*delayed order/);
    assert.match(system, /never say "done", "ordered" or "booked"/);
    assert.match(system, /Something you know\s+about is not something NOWWW sells/);
  });
});

test("a recipe from general knowledge comes back labelled, and does not become a product search", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "Of what you'd need, NOWWW has chips listed near you; the lamb and spices aren't listed.",
      knowledge: "Beef Wellington: sear the fillet, coat with mushroom duxelles, wrap in pastry, bake 40 minutes.",
      picks: [{ productId: "p_chips", quantity: 1 }],
      needsClarification: false,
    });
    // A dish outside Noah's own recipe library, so the model's answer is the one given.
    const payload = await (await order.POST(req("how do I make beef wellington?"))).json();
    assert.match(payload.knowledge, /^Beef Wellington:/);
    assert.match(payload.knowledgeNote, /not a NOWWW listing, and not checked on the web/);
    assert.deepEqual(payload.products.map((p: Row) => p.id), ["p_chips"]);
    assert.notEqual(payload.model, "catalogue-search", "a knowledge answer fell through to keyword search");
  });
});

test("a knowledge-only answer, with nothing to pick, is still an answer", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "Want me to find you something to eat while you think of a better one?",
      knowledge: "Why did the braai master go to school? To improve his grill-ammar.",
      picks: [], needsClarification: false,
    });
    const payload = await (await order.POST(req("tell me a joke"))).json();
    assert.match(payload.knowledge, /grill-ammar/);
    assert.deepEqual(payload.products, []);
    assert.doesNotMatch(payload.reply, /couldn.t find a matching product/);
  });
});

test("asking for the weather is answered with the server's own words about having no live information", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "I can help you get home dry with a ride.", liveInfoRequested: true, picks: [], needsClarification: false });
    const payload = await (await order.POST(req("will it rain in Durban tomorrow?"))).json();
    assert.match(payload.reply, /^I can’t check live information like the weather/);
    assert.match(payload.reply, /get home dry/);
  });
});

test("a knowledge answer is bounded, so one reply cannot become a page", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "Here.", knowledge: "x".repeat(5000), picks: [], needsClarification: false });
    const payload = await (await order.POST(req("tell me everything"))).json();
    assert.equal(payload.knowledge.length, 1500);
  });
});

test("without reasoning, a general or live question gets an honest limit rather than 'no matching product'", async () => {
  await withReasoning(false, async () => {
    const weather = await (await order.POST(req("what's the weather tomorrow"))).json();
    assert.match(weather.reply, /can’t check live information/);
    // A recipe Noah doesn't have: say which dishes it can plan, not "no matching product".
    const recipe = await (await order.POST(req("how do I make beef wellington"))).json();
    assert.match(recipe.reply, /I don't have that recipe yet/);
    assert.match(recipe.reply, /bobotie/, "the dishes Noah can plan were not named");
    assert.doesNotMatch(recipe.reply, /matching product/);
    assert.deepEqual(recipe.products, [], "a recipe question was answered with whatever beef is on the shelf");
    const general = await (await order.POST(req("who painted the mona lisa"))).json();
    assert.match(general.reply, /can’t answer that one/);
    // A dish in the library is planned without any model: method and basket.
    const planned = await (await order.POST(req("how do I make bobotie"))).json();
    assert.equal(planned.model, "meal-plan");
    assert.ok(planned.plan.recipes[0].steps.length >= 4, "the method came back without its steps");
  });
});
