import assert from "node:assert/strict";
import test from "node:test";

/**
 * The car a rider is about to get into.
 *
 * Onboarding has always collected make, model, year, plate and colour. It joined
 * them into one display string for Driver.vehicle and filed the parts under
 * User.address.onboarding.declarations -- a JSON blob, on the wrong row, that no
 * query reaches and the approval queue never selects. So the registration
 * existed and was useless: a rider could not be told which car was coming, and
 * an operator could not search for it afterwards.
 */
const v = await import("../lib/vehicle.js");

test("two people typing the same registration produce the same value", () => {
  // The whole point. If these differ, a search after an incident finds nothing.
  const same = ["CA 123-456", "ca123456", "CA.123.456", " Ca 123 456 ", "CA-123-456"];
  const normalised = same.map((p) => v.normalisePlate(p));
  assert.equal(new Set(normalised).size, 1, `these did not agree: ${JSON.stringify(normalised)}`);
  assert.equal(normalised[0], "CA123456");
});

test("real South African formats survive, because refusing a real driver is worse", () => {
  // Registrations differ by province and personalised plates are legal. A
  // pattern tight enough to be worth having would refuse actual cars.
  for (const [input, expected] of [
    ["CA 123-456", "CA123456"],        // Cape Town
    ["ND 123-456", "ND123456"],        // Durban
    ["BB 12 BB GP", "BB12BBGP"],       // Gauteng
    ["NUJ 12345", "NUJ12345"],         // KwaZulu-Natal
    ["FS 123 456", "FS123456"],        // Free State
    ["THANDI GP", "THANDIGP"],         // personalised
    ["1 GP", "1GP"],                   // short personalised
  ] as const) {
    assert.equal(v.normalisePlate(input), expected, `refused or mangled ${input}`);
  }
});

test("something that is not a registration is refused rather than stored", () => {
  for (const bad of ["", "   ", "CA 123/456", "plate: CA123456", "CA123456;drop", "<script>", null, undefined, 42, {}]) {
    assert.equal(v.normalisePlate(bad), null, `accepted ${JSON.stringify(bad)}`);
  }
});

test("a plate is bounded, so a pasted essay is not a registration", () => {
  const long = v.normalisePlate("A".repeat(200));
  assert.ok(long && long.length <= 16, `length was ${long?.length}`);
});

test("the year must be a year, and next year's models are sold this year", () => {
  const thisYear = new Date().getFullYear();
  assert.equal(v.readVehicleIdentity({ year: "2019" }).vehicleYear, 2019);
  assert.equal(v.readVehicleIdentity({ year: thisYear + 1 }).vehicleYear, thisYear + 1);
  for (const bad of [thisYear + 2, 1899, "nineteen", "", null, 2019.5]) {
    assert.equal(v.readVehicleIdentity({ year: bad }).vehicleYear, null, `accepted year ${JSON.stringify(bad)}`);
  }
});

test("what onboarding actually sends is read, in the shape it sends it", () => {
  // Exactly the object components/onboarding/driver-onboarding.tsx posts.
  const identity = v.readVehicleIdentity({
    type: "driver", vehicleType: "go",
    make: "Toyota", model: "Corolla", year: "2019", plate: "CA 123-456", color: "White",
    documents: { id: true }, safety: true,
  });
  assert.deepEqual(identity, {
    plate: "CA123456", vehicleMake: "Toyota", vehicleModel: "Corolla",
    vehicleYear: 2019, vehicleColour: "White",
  });
});

test("an unreadable field is blank, not an error, because this runs inside sign-up", () => {
  // Refusing to create a driver's account over an odd model name is the wrong
  // trade. What is known is stored; what is not is blank, and blank is honest.
  assert.doesNotThrow(() => v.readVehicleIdentity(null));
  assert.doesNotThrow(() => v.readVehicleIdentity("not an object"));
  assert.doesNotThrow(() => v.readVehicleIdentity([1, 2, 3]));
  assert.deepEqual(v.readVehicleIdentity(undefined), {
    plate: null, vehicleMake: null, vehicleModel: null, vehicleYear: null, vehicleColour: null,
  });
});

test("a different car is a different car", () => {
  const before = { plate: "CA123456", vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleYear: 2019, vehicleColour: "White" };
  const same = v.readVehicleIdentity({ plate: "ca 123 456", make: "Toyota", model: "Corolla", year: 2019, color: "White" });
  assert.equal(v.vehicleChanged(before, same), false, "the same car, typed differently, read as a change");

  // Each field on its own must trip it. The plate is the one that matters most:
  // before this, a driver approved on one car could swap the registration and
  // stay approved, because only the display string was compared.
  for (const change of [
    { plate: "ND999999" },
    { make: "Honda" },
    { model: "Civic" },
    { year: 2020 },
    { color: "Blue" },
  ]) {
    const after = v.readVehicleIdentity({ plate: "CA123456", make: "Toyota", model: "Corolla", year: 2019, color: "White", ...change });
    assert.equal(v.vehicleChanged(before, after), true, `did not notice ${JSON.stringify(change)}`);
  }
});

test("a driver who has never had these fields is not treated as unchanged", () => {
  // Every existing row is null, so the first submission that carries a plate is
  // a change and must return an approved driver to review.
  const existing = { plate: null, vehicleMake: null, vehicleModel: null, vehicleYear: null, vehicleColour: null };
  const submitted = v.readVehicleIdentity({ plate: "CA123456", make: "Toyota" });
  assert.equal(v.vehicleChanged(existing, submitted), true);
  // And two blanks are still not a change, so nothing churns on its own.
  assert.equal(v.vehicleChanged(existing, v.readVehicleIdentity({})), false);
});
