import assert from "node:assert/strict";
import test from "node:test";
import { dashboardPoll } from "../mobile/src/dashboard-poll";
import { awaitWithSignal, requestSignal, throwIfCancelled } from "../mobile/src/request-signal";

const deferred = () => {
  let resolve!: () => void;
  return { promise: new Promise<void>((done) => { resolve = done; }), resolve: () => resolve() };
};

test("native dashboard joins simultaneous refreshes rather than overlapping reads", async () => {
  const pending = deferred(); let reads = 0;
  const poll = dashboardPoll(async () => { reads++; await pending.promise; });
  const initial = poll.start();
  assert.equal(poll.refresh(), initial);
  await Promise.resolve(); assert.equal(reads, 1);
  pending.resolve(); await initial; poll.stop();
});

test("a pending read cannot overwrite an action, and polls resume after it", async () => {
  const old = deferred(); const written: number[] = []; let reads = 0;
  const poll = dashboardPoll(async (signal, current) => {
    const value = ++reads;
    if (value === 1) await old.promise;
    if (current()) written.push(value);
    if (value === 1) assert.equal(signal.aborted, true);
  });
  const initial = poll.start(); await Promise.resolve();
  const action = poll.beginAction(); assert.notEqual(action, null);
  await poll.refresh(); assert.equal(reads, 1);
  old.resolve(); await initial; assert.deepEqual(written, []);
  await poll.finishAction(action!); assert.deepEqual(written, [2]); poll.stop();
});

test("blur and account replacement invalidate late reads and action completions", async () => {
  const old = deferred(); let written = false;
  const poll = dashboardPoll(async (_signal, current) => { await old.promise; if (current()) written = true; });
  const initial = poll.start(); await Promise.resolve();
  const action = poll.beginAction()!; poll.stop();
  assert.equal(poll.isCurrent(action), false);
  await poll.finishAction(action); old.resolve(); await initial;
  assert.equal(written, false);
});

test("caller cancellation and timeout both abort native HTTP reads", async () => {
  const caller = new AbortController(); const combined = requestSignal(caller.signal);
  caller.abort(); assert.equal(combined.signal.aborted, true); combined.dispose();
  assert.throws(() => throwIfCancelled(caller.signal), { name: "AbortError" });
  const timeout = requestSignal(undefined, 5);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(timeout.signal.aborted, true); timeout.dispose();
});


test("a stalled session/token read is bounded by caller cancellation", async () => {
  const controller = new AbortController();
  const waiting = awaitWithSignal(new Promise<string>(() => {}), controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});

test("a token-refresh event cannot restart polling during an action", async () => {
  let reads = 0;
  const poll = dashboardPoll(async () => { reads++; });
  await poll.start(); const action = poll.beginAction()!;
  await poll.start(); assert.equal(reads, 1);
  await poll.finishAction(action); assert.equal(reads, 2); poll.stop();
});


test("account/focus scopes retire pending GPS and notification work", async () => {
  const poll = dashboardPoll(async () => {});
  await poll.start(); const previous = poll.capture();
  const action = poll.beginAction()!;
  assert.equal(previous.current(), false); assert.equal(previous.signal.aborted, true);
  const current = poll.capture(); assert.equal(current.current(), true);
  await poll.finishAction(action); assert.equal(current.current(), true);
  poll.stop(); assert.equal(current.current(), false); assert.equal(current.signal.aborted, true);
});
