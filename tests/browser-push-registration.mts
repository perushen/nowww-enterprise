import test from 'node:test';
import assert from 'node:assert/strict';
import { enableBrowserPush } from '../lib/push/browser';

function browser(permission = 'granted', saved = true) {
  const calls: string[] = [];
  const subscription = { endpoint: 'https://fcm.googleapis.com/test', toJSON: () => ({ keys: { p256dh: 'key', auth: 'secret' } }), unsubscribe: async () => { calls.push('unsubscribe'); return true; } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { isSecureContext: true, PushManager: {}, Notification: {} } });
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: { requestPermission: async () => permission } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { register: async () => { calls.push('register'); return { active: {}, pushManager: { getSubscription: async () => null, subscribe: async () => subscription } }; } } } });
  const request = async (_: string, init?: RequestInit) => {
    if (init?.method === 'POST') { calls.push('save'); const data = JSON.parse(String(init.body)); assert.equal(data.token, subscription.endpoint); return new Response('{}', { status: saved ? 200 : 500 }); }
    calls.push('config'); return Response.json({ webPush: { configured: true, publicKey: 'AQID' } });
  };
  return { calls, request };
}
test('enabling push registers worker, subscribes and saves device', async () => {
  const { calls, request } = browser();
  assert.match(await enableBrowserPush(request), /enabled/);
  assert.deepEqual(calls, ['config', 'register', 'save']);
});
test('denied permission leaves in-app alerts usable without a subscription', async () => {
  const { calls, request } = browser('denied');
  assert.match(await enableBrowserPush(request), /still read alerts/);
  assert.deepEqual(calls, []);
});
test('failed registration unsubscribes the orphan browser subscription', async () => {
  const { calls, request } = browser('granted', false);
  await assert.rejects(enableBrowserPush(request), /Could not save/);
  assert.equal(calls.at(-1), 'unsubscribe');
});
