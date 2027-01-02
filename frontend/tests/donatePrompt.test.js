import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { showsDonatePrompt } from '../src/utils/donatePrompt.js';

test('the donate prompt stays off pages people open to do one thing', () => {
    for (const page of ['/pay-confirm', '/pay-confirm/', '/shift-confirm', '/reset-password', '/forgot-password', '/how-to/first-sign-in', '/attendance', '/attendance/reminders', '/privacy']) {
        assert.equal(showsDonatePrompt(page), false, page);
    }
});

test('it still shows on the rest of the site', () => {
    for (const page of ['/', '/schedule', '/standings', '/teams/12', '/game/5/preview', '/rules']) {
        assert.equal(showsDonatePrompt(page), true, page);
    }
});

test('every link we email that carries a private code opens without it', () => {
    const services = new URL('../../backend/api-gateway/src/main/java/com/obhl/gateway/service/', import.meta.url);
    const links = readdirSync(services).filter((f) => f.endsWith('.java'))
        .flatMap((f) => [...readFileSync(new URL(f, services), 'utf8').matchAll(/frontendUrl \+ "(\/[a-z-]+)\?[^;]*token=/g)].map((m) => m[1]));
    assert.ok(links.includes('/pay-confirm') && links.includes('/shift-confirm') && links.includes('/reset-password'), links.join());
    for (const link of links) {
        assert.equal(showsDonatePrompt(link), false, link);
    }
});
