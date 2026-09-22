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

Object.assign(globalThis, {
  vertexClient: {
    models: {
      generateContent: async ({ contents, config }: { contents: string; config?: { systemInstruction?: string } }) => {
        sent.push([config?.systemInstruction ?? "", contents].join("\n"));
        if (fail) throw new Error("Permission denied on project nowww-pilot-test; grant roles/aiplatform.user");
        return { text: reply };
      },
    },
  },
});

const { resetRateLimits } = await import("../lib/rate-limit");
const order = await import("../app/api/agent/order/route");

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

test("a complaint is not keyword-searched against the catalogue", async () => {
  // This is the path the pilot runs, because reasoning is off by default. A
  // person reporting a double charge was being told "I couldn't find a matching
  // product. Try a product name, groceries, beauty or fashion."
  await withReasoning(false, async () => {
    for (const grievance of ["You charged me twice for last night's order",
      "Where is my order, I have been waiting an hour",
      "This is unacceptable, the driver was rude"]) {
      const payload = await (await order.POST(req(grievance))).json();
      assert.equal(payload.mode, "concern", grievance);
      assert.doesNotMatch(payload.reply, /matching product|groceries, beauty or fashion/,
        `answered a grievance with a shopping prompt: ${payload.reply}`);
      assert.match(payload.reply, /nowww\.co\.za\/support/, grievance);
      assert.deepEqual(payload.products, [], "a grievance is not a shopping request");
    }
  });
});

test("nor is it sent to a third-party model, which could not help with it", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({ reply: "Here is some dinner.", picks: [], needsClarification: false });
    const payload = await (await order.POST(req("You charged me twice and I want my money back"))).json();
    assert.equal(payload.mode, "concern");
    assert.deepEqual(sent, [],
      "a billing complaint left the platform for a model that cannot see a payment");
  });
});

test("a person who is grieving is acknowledged and still shown what they asked for", async () => {
  // The distinction that matters: a complaint is not a shopping request, but
  // somebody who mentioned a funeral and then asked for catering still wants it.
  await withReasoning(false, async () => {
    const payload = await (await order.POST(req("My father passed away, I need a burger for Saturday"))).json();
    assert.notEqual(payload.mode, "concern", "grief must not be routed to a support desk");
    assert.match(payload.reply, /sorry for your loss/);
    assert.ok(payload.products.length, "they still asked for a burger");
    assert.doesNotMatch(payload.reply, /support/, "there is nothing honest to route a bereavement to");
  });
});

test("the reasoning path is told about the moment instead of apologising twice", async () => {
  await withReasoning(true, async () => {
    reply = JSON.stringify({
      reply: "I am sorry to hear that. These are on the menu for Saturday.",
      picks: [{ productId: "p_burger", quantity: 12 }], needsClarification: false,
    });
    const payload = await (await order.POST(req("My father passed away, I need a burger for Saturday"))).json();
    // The model was told the context, in its own instructions.
    assert.equal(sent.length, 1);
    assert.match(sent[0], /THIS TURN: The customer has mentioned a death/);
    assert.match(sent[0], /Drop all humour/);
    // And the server did not prepend a second apology on top of the model's.
    assert.equal(payload.reply, "I am sorry to hear that. These are on the menu for Saturday.");
    assert.doesNotMatch(payload.reply, /sorry for your loss/);
  });
});

test("without the model, a plural still finds the product", async () => {
  // The path the pilot runs. "I need a burger" found the burger and "I need
  // burgers" found nothing, which is an empty shelf for anybody buying more
  // than one of something.
  await withReasoning(false, async () => {
    const payload = await (await order.POST(req("I need burgers for Saturday"))).json();
    assert.ok(payload.products.some((p: Row) => p.name === "Beef Snack Burger"),
      `a plural found nothing: ${payload.reply}`);
  });
});
