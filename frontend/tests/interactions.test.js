import test from 'node:test'
import assert from 'node:assert/strict'
import { countInteraction } from '../src/utils/interactions.js'

test('only fixed action names leave the browser, with no credentials or referrer', async () => {
    const calls = []
    for (const action of ['choose_league', 'view_schedule', 'view_standings']) {
        await countInteraction(action, 'true', {}, (...args) => calls.push(args))
    }
    assert.deepEqual(calls.map(([, opts]) => opts.body), ['choose_league', 'view_schedule', 'view_standings'])
    for (const [url, opts] of calls) {
        assert.equal(url, '/api/v1/telemetry/interaction')
        assert.deepEqual(opts, {
            method: 'POST', body: opts.body, credentials: 'omit', referrerPolicy: 'no-referrer',
            mode: 'same-origin', redirect: 'error', keepalive: true, cache: 'no-store',
        })
    }
})

test('off by default, respects DNT and GPC, drops unknown actions and transport failures', async () => {
    let attempts = 0
    const offline = () => { attempts++; throw new Error('offline') }
    await countInteraction('choose_league', undefined, {}, offline)
    await countInteraction('choose_league', 'false', {}, offline)
    await countInteraction('choose_league', 'true', { doNotTrack: '1' }, offline)
    await countInteraction('choose_league', 'true', { globalPrivacyControl: true }, offline)
    await countInteraction('member@example.test', 'true', {}, offline)
    assert.equal(attempts, 0)
    await countInteraction('choose_league', 'true', {}, offline)
    assert.equal(attempts, 1)
})
