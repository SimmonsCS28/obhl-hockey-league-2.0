import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openAccountSession } from '../src/utils/accountSession.js';

function tab(t) {
    const storage = new Map();
    const events = new EventTarget();
    const calls = [];
    const sessions = [];
    t.after(() => sessions.forEach(s => s.close()));
    function replace(key, value) {
        const old = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (old) Object.defineProperty(globalThis, key, old);
            else delete globalThis[key];
        });
    }
    replace('window', events);
    replace('localStorage', { getItem: key => storage.get(key) ?? null });
    replace('fetch', async (url, options) => {
        calls.push({ url, options });
        return { ok: true, json: async () => ({ attempts: [] }) };
    });
    function login(id) {
        const payload = Buffer.from(JSON.stringify({ sub: String(id) })).toString('base64url');
        storage.set('user', JSON.stringify({ id }));
        storage.set('token', 'fixture.' + payload + '.unsigned');
    }
    login(1);
    let invalidations = 0;
    const active = openAccountSession(1, 'payments', () => { invalidations++; });
    sessions.push(active);
    return { storage, events, calls, login, active, sessions, invalidations: () => invalidations };
}

test('account view pins its bearer and rejects a click before the account-switch event arrives', async t => {
    const { storage, calls, login, active, invalidations } = tab(t);
    await active.request();
    assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + storage.get('token'));
    login(2);
    await assert.rejects(active.request('', { method: 'POST' }), /session changed/);
    assert.equal(calls.length, 1);
    assert.equal(invalidations(), 1);
    login(1);
    assert.equal(active.current(), false);
});

test('a delayed account response is discarded after logout or another login', async t => {
    const { storage, events, calls, active, invalidations } = tab(t);
    const result = active.request('/attempt/checkout', { method: 'POST' });
    storage.clear();
    events.dispatchEvent(Object.assign(new Event('storage'), { key: null, storageArea: localStorage }));
    await assert.rejects(result, /session changed/);
    assert.equal(calls[0].options.signal.aborted, true);
    assert.equal(invalidations(), 1);
});

test('a stale account page cannot load orders under the replacement bearer', async t => {
    const { storage, calls, login, sessions } = tab(t);
    login(2);
    // During a login the shared token and cached display identity may disagree.
    storage.set('user', JSON.stringify({ id: 1 }));
    const stale = openAccountSession(1, 'merch', () => {});
    sessions.push(stale);
    await assert.rejects(stale.request(), /session changed/);
    assert.equal(calls.length, 0);
});

test('leaving the route discards a late response', async t => {
    const { active, invalidations } = tab(t);
    const result = active.request('/attempt/checkout', { method: 'POST' });
    active.close();
    await assert.rejects(result, /session changed/);
    assert.equal(active.current(), false);
    assert.equal(invalidations(), 0);
});

test('browser Back reloads fresh history only when the original login still matches', async t => {
    const { events, calls, active, invalidations } = tab(t);
    let reloads = 0;
    events.location = { reload: () => { reloads++; } };
    const show = persisted => events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    show(false);
    assert.equal(reloads, 0);

    const pending = active.request('/account-action', { method: 'POST' });
    events.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
    await assert.rejects(pending, /session changed/);
    assert.equal(calls[0].options.signal.aborted, true);
    show(true);
    assert.equal(reloads, 1);
    assert.equal(invalidations(), 1);
    await assert.rejects(active.request(), /session changed/);
    assert.equal(calls.length, 1);

    active.close();
    show(true);
    assert.equal(reloads, 1);
});

test('browser Back after a changed or removed login leaves the retired account blocked', async t => {
    const { events, calls, storage, login, active } = tab(t);
    let reloads = 0;
    events.location = { reload: () => { reloads++; } };
    events.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
    login(2);
    events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    storage.clear();
    events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    assert.equal(reloads, 0);
    await assert.rejects(active.request(), /session changed/);
    assert.equal(calls.length, 0);
});
