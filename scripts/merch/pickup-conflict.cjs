// Run against a feature-enabled frontend build. Two local browser sessions share one synthetic order.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const frontend = path.resolve(__dirname, '../../frontend');

async function run() {
    const { preview } = await import(pathToFileURL(require.resolve('vite', { paths: [frontend] })).href);
    const server = await preview({ root: frontend, configFile: false, logLevel: 'error',
        preview: { host: '127.0.0.1', port: 0 } });
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    const prefix = '/api/v1/merch';
    const id = randomUUID();
    const product = { code: 'tee', name: 'League tee', color: 'Bone', sizes: ['M'], unavailable: [], unitCents: 2200 };
    const order = { id, createdAt: '2026-12-15T15:00:00Z', status: 'OPEN', payment: 'MOCK_PAID', fulfillment: 'QUEUED',
        totalCents: 2200, lines: [{ sku: 'tee-M', product: product.name, variant: 'M', unitCents: 2200, quantity: 1 }] };
    const writes = [];
    let browser;
    try {
        browser = await chromium.launch({ channel: 'chrome' });
        async function visit(accountId, role) {
            const page = await browser.newPage();
            page.setDefaultTimeout(8000);
            await page.addInitScript(({ accountId, role }) => {
                localStorage.setItem('user', JSON.stringify({ id: accountId, username: 'fixture', roles: [role] }));
                const claims = btoa(JSON.stringify({ sub: String(accountId), exp: Math.floor(Date.now() / 1000) + 900 }));
                localStorage.setItem('token', ['local', claims, crypto.randomUUID()].join('.'));
            }, { accountId, role });
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin !== origin) return route.abort();
                if (!url.pathname.startsWith('/api/')) return route.continue();
                if (route.request().method() === 'POST') {
                    writes.push(url.pathname);
                    const status = url.pathname.endsWith('/cancel') ? 404 : 409;
                    return route.fulfill({ status, json: { error: 'Order changed.' } });
                }
                let json = [];
                if (url.pathname === prefix + '/catalog') json = [product];
                if (url.pathname === prefix + '/orders' && role === 'PLAYER') json = [order];
                if (url.pathname === prefix + '/queue' && order.status === 'OPEN') json = [order];
                if (url.pathname.endsWith('/holiday-theme')) json = { mode: 'off', overrides: {} };
                return route.fulfill({ json });
            });
            await page.goto(origin + '/account/store');
            await page.getByRole('button', { name: 'Add to cart' }).waitFor();
            return page;
        }
        const member = await visit(101, 'PLAYER');
        const counter = await visit(102, 'ADMIN');
        await member.getByRole('button', { name: 'Add to cart' }).click();
        // A second staff window has already prepared the order.
        order.fulfillment = 'READY';
        await member.locator('#orders').getByRole('button', { name: 'Cancel mock order' }).click();
        await member.locator('#orders').getByText(/Ready for pickup/).waitFor();
        assert(await member.locator('#orders [role="alert"]').isVisible());
        assert.equal(await member.locator('#orders button').count(), 0);
        assert(await member.getByRole('link', { name: 'Cart (1)' }).isVisible());

        await counter.locator('#pickup').getByRole('button', { name: 'Mark ready' }).click();
        await counter.locator('#pickup').getByRole('button', { name: 'Mark collected' }).waitFor();
        order.status = 'COMPLETE';
        order.fulfillment = 'COLLECTED';
        await counter.locator('#pickup').getByRole('button', { name: 'Mark collected' }).click();
        await counter.getByText('No pickups waiting.').waitFor();
        assert(await counter.locator('#pickup [role="alert"]').isVisible());
        assert.deepEqual(writes, [prefix + '/orders/' + id + '/cancel', prefix + '/queue/' + id + '/READY',
            prefix + '/queue/' + id + '/COLLECT']);
        console.log('PASS stale cancellation, preparation, collection, cart preserved, three clicks and three writes');
    } finally {
        if (browser) await browser.close();
        await server.close();
    }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
