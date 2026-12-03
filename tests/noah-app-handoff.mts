import test from 'node:test';
import assert from 'node:assert/strict';
import { noahAppHandoff } from '../lib/noah/app-handoff';
import { actionHref } from '../lib/noah-links';

test('cancellation and refunds lead to review flows without executing writes', () => {
  const cancel = noahAppHandoff('Help me cancel my ride', 'USER');
  assert.equal(cancel?.actions[0].createBooking, false);
  assert.equal(actionHref(cancel!.actions[0]), '/orders');
  assert.match(cancel!.reply, /review any cancellation fee/);
  const refund = noahAppHandoff('Report a problem with my refund', 'USER');
  assert.equal(actionHref(refund!.actions[0]), '/support');
});
test('operator handoffs require role and ordinary conversation does not become an action', () => {
  assert.equal(noahAppHandoff('Open admin operations', 'USER'), null);
  assert.equal(noahAppHandoff('Show merchant dashboard', 'DRIVER'), null);
  assert.equal(actionHref(noahAppHandoff('Show merchant dashboard', 'VENDOR')!.actions[0]), '/merchant');
  assert.equal(noahAppHandoff('Tell me why rewards systems work'), null);
  assert.equal(noahAppHandoff('Hi Noah'), null);
});
