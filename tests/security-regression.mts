import assert from 'node:assert/strict';
import test from 'node:test';

// A deliberately isolated adapter: these tests never connect to any database or provider.
Object.assign(process.env, { NODE_ENV: 'production', ENTERPRISE_DEMO: 'true' });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.VERCEL_ENV;
const users: Record<string, object> = {
  owner: { id: 'owner', email: 'owner@test.invalid', name: 'Owner', phone: '1', role: 'USER' },
  other: { id: 'other', email: 'other@test.invalid', name: 'Other', phone: '2', role: 'USER' },
  driver: { id: 'driver', email: 'driver@test.invalid', name: 'General', phone: '3', role: 'DRIVER' },
};
let writes = 0;
let reads = 0;
const booking = { id: 'booking', userId: 'owner', status: 'ASSIGNED', paymentStatus: 'UNPAID',
  total: 249.99, currency: 'zar', orderLines: [], otpCode: '1234', otpVerified: false, stripeSessionId: 'session',
  driver: { id: 'general', userId: 'driver', currentLat: -29.7, currentLng: 31.1, user: { name: 'General' } } };
const fake = {
  user: {
    findUnique: async ({ where }: { where: { id?: string } }) => { reads++; return users[where.id || ''] || null; },
    create: async () => { writes++; throw new Error('Unexpected account write'); },
  },
  booking: {
    findUnique: async () => { reads++; return booking; },
    update: async () => { writes++; return booking; },
    updateMany: async () => { writes++; return { count: 0 }; },
    findFirst: async () => booking,
  },
};
Object.assign(globalThis, { prisma: fake });
const { isLocalDemoAllowed } = await import('../lib/auth/demo-policy');
const { resolveIdentity } = await import('../lib/auth/identity');
const { isPublicAdminAllowed, adminEmails } = await import('../lib/auth/admin');
// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
const transactionFake = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
const counters = new Map<string, {count:number;windowEnd:Date}>();
transactionFake.$queryRaw = async (sql: TemplateStringsArray, id: string, windowEnd: Date) => {
  if (sql.join("?").includes('"RateLimitCounter"')) {
    const previous = counters.get(id);
    const row = !previous || previous.windowEnd <= new Date() ? {count:1,windowEnd} : {...previous,count:previous.count+1};
    counters.set(id,row);return [row];
  }
  assert.match(sql.join("?"), /FOR UPDATE/);
  return id === booking.id ? [{ paymentStatus: booking.paymentStatus }] : [];
};
transactionFake.$transaction = async (fn: (tx: typeof transactionFake) => Promise<unknown>) => fn(transactionFake);
const detail = await import('../app/api/bookings/[id]/route');
const cancel = await import('../app/api/bookings/[id]/cancel/route');
const otp = await import('../app/api/bookings/[id]/otp/route');
const checkout = await import('../app/api/checkout/route');
const register = await import('../app/api/auth/register/route');
const tracking = await import('../app/api/drivers/live/route');
const payments = await import('../lib/payments');
const agent = await import('../app/api/agent/order/route');
const ctx = { params: Promise.resolve({ id: 'booking' }) };
const request = (actor?: string, body?: object, url = 'https://example.invalid/api/test') => new Request(url, {
  method: body ? 'POST' : 'GET',
  headers: { ...(actor ? { 'x-nowww-user-id': actor } : {}), 'content-type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
test('production cannot enable demo identities or public admin even with demo flag', async () => {
  assert.equal(isLocalDemoAllowed(), false);
  assert.equal(isPublicAdminAllowed(), false);
  assert.equal(await resolveIdentity(request('owner')), null);
  assert.equal(reads, 0);
});
test('empty admin allowlist does not supply a default account', () => {
  delete process.env.ADMIN_EMAILS;
  assert.deepEqual(adminEmails(), []);
});
test('preview cannot enable demo mode', () => {
  Object.assign(process.env, { NODE_ENV: 'development', VERCEL_ENV: 'preview' });
  assert.equal(isLocalDemoAllowed(), false);
  delete process.env.VERCEL_ENV;
  Object.assign(process.env, { NODE_ENV: 'production' });
});
test('anonymous booking read is denied before database access', async () => {
  const before = reads;
  assert.equal((await detail.GET(request(), ctx)).status, 401);
  assert.equal(reads, before);
});
test('direct payment and lifecycle edits are disabled', async () => {
  assert.equal((await detail.PATCH()).status, 405);
  assert.equal(writes, 0);
});
test('anonymous cancellation, OTP actions, tracking and checkout are denied', async () => {
  assert.equal((await cancel.POST(request(), ctx)).status, 401);
  assert.equal((await otp.POST(request(undefined, { action: 'resend' }), ctx)).status, 401);
  assert.equal((await tracking.GET(request())).status, 401);
  assert.equal((await checkout.POST(request(undefined, { bookingId: 'booking', provider: 'demo' }))).status, 401);
  assert.equal(writes, 0);
});
test('missing auth config cannot register a demo account in production', async () => {
  const response = await register.POST(request(undefined, { email: 'owner@test.invalid', name: 'Overwrite' }));
  assert.equal(response.status, 503);
  assert.equal(writes, 0);
});
test('production payment providers fail closed', async () => {
  assert.deepEqual(payments.availablePaymentProviders(), []);
  assert.throws(() => payments.resolveProvider('demo'));
  assert.throws(() => payments.resolveProvider('auto'));
  await assert.rejects(payments.markBookingPaid({ bookingId: 'booking', mode: 'demo' }));
  assert.equal(writes, 0);
});
test('completed checkout with unpaid async payment never settles', async () => {
  const event = { type: 'checkout.session.completed', data: { object: {
    id: 'session', status: 'complete', payment_status: 'unpaid', metadata: { bookingId: 'booking' },
  } } };
  const result = await payments.handleStripeEvent(event as never);
  assert.equal(result.status, 'IGNORED');
  assert.equal(writes, 0);
});
test('provider settlement rejects incorrect amount, currency, owner or session', async () => {
  const session = { id: 'session', payment_status: 'paid', amount_total: 24999, currency: 'zar',
    metadata: { bookingId: 'booking', userId: 'owner' } };
  assert.equal((await payments.validatePaidSession(session as never, 'booking')).id, 'booking');
  for (const patch of [{ amount_total: 1 }, { currency: 'usd' }, { id: 'different' },
    { metadata: { bookingId: 'booking', userId: 'other' } }]) {
    await assert.rejects(payments.validatePaidSession({ ...session, ...patch } as never, 'booking'));
  }
});
test('late paid events never resurrect refunded bookings', async () => {
  booking.paymentStatus = 'REFUNDED';
  await payments.markBookingPaid({ bookingId: 'booking', mode: 'webhook' });
  assert.equal(writes, 0);
  booking.paymentStatus = 'UNPAID';
});
test('partial refund is not recorded as full refund and is queued for an operator', async () => {
  const result = await payments.handleStripeEvent({ type: 'charge.refunded', data: { object: {
    payment_intent: 'pi', refunded: false, amount_refunded: 5000,
  } } } as never);
  assert.equal(result.status, 'NEEDS_REVIEW');
  assert.match(String(result.detail), /5000 cents/);
  assert.equal(writes, 0);
});
test('Noah fallback proposes actions without creating bookings', async () => {
  delete process.env.GOOGLE_CLOUD_PROJECT;
  const res = await agent.POST(request(undefined, { message: 'Get groceries' }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.bookingIds, []);
  assert.ok(body.actions.every((action: { createBooking: boolean }) => !action.createBooking));
  assert.equal(writes, 0);
});
test('local isolated actors cannot access another customer booking', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', ENTERPRISE_DEMO: 'true' });
  assert.equal((await detail.GET(request('other'), ctx)).status, 404);
  assert.equal((await cancel.POST(request('other'), ctx)).status, 404);
  assert.equal((await otp.POST(request('other', { action: 'resend' }), ctx)).status, 404);
  assert.equal((await checkout.POST(request('other', { bookingId: 'booking' }))).status, 404);
  assert.equal((await tracking.GET(request('other', undefined, 'https://example.invalid/api/drivers/live?bookingId=booking'))).status, 404);
  assert.equal(writes, 0);
});
test('owner sees OTP, assigned General cannot read or regenerate it', async () => {
  const owner = await (await detail.GET(request('owner'), ctx)).json();
  assert.equal(owner.booking.otpCode, '1234');
  const general = await (await detail.GET(request('driver'), ctx)).json();
  assert.equal(general.booking.otpCode, undefined);
  assert.equal((await otp.POST(request('driver', { action: 'resend' }), ctx)).status, 403);
  assert.equal((await otp.POST(request('owner', { action: 'verify', code: '1234' }), ctx)).status, 403);
  assert.equal(writes, 0);
});
test('tracking is accurate stored telemetry, has no OTP, and stops after completion', async () => {
  const url = 'https://example.invalid/api/drivers/live?bookingId=booking';
  const active = await (await tracking.GET(request('owner', undefined, url))).json();
  assert.equal(active.simulated, false);
  assert.equal(active.drivers[0].currentLat, -29.7);
  assert.equal(active.booking.otpCode, undefined);
  booking.status = 'COMPLETED';
  const closed = await (await tracking.GET(request('owner', undefined, url))).json();
  assert.deepEqual(closed.drivers, []);
  booking.status = 'ASSIGNED';
});
