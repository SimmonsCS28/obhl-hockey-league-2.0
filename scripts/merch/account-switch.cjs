// Disposable demo only. Exercise shared storage and real logins without recording credentials.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:18473';
const password = process.env.MERCH_DEMO_PASSWORD;
assert(password, 'Set MERCH_DEMO_PASSWORD from demo.sh');

async function run() {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        context.setDefaultTimeout(10000);
        const writes = [];
        await context.route('**/*', route => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.origin !== base) return route.abort();
            if (req.method() === 'POST' && url.pathname.startsWith('/api/v1/merch/')) writes.push(url.pathname);
            return route.continue();
        });
        const loginTab = await context.newPage();
        await loginTab.goto(base + '/rules');
        async function login(usernameOrEmail) {
            const response = await context.request.post(base + '/api/v1/auth/login', {
                data: { usernameOrEmail, password },
            });
            assert.equal(response.status(), 200);
            const { token, user } = await response.json();
            await loginTab.evaluate(({ token, user }) => {
                localStorage.setItem('token', token);
                localStorage.setItem('user', JSON.stringify(user));
            }, { token, user });
        }
        await login('skater');
        const normal = await context.newPage();
        const delayed = await context.newPage();
        // Simulate a suspended tab where the click arrives before the storage notification.
        await delayed.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
        for (const tab of [normal, delayed]) {
            await tab.goto(base + '/account/store');
            await tab.getByRole('button', { name: 'Add to cart' }).first().click();
        }
        await login('counter');
        await delayed.getByRole('button', { name: 'Place mock order' }).click();
        for (const tab of [normal, delayed]) {
            await tab.getByRole('button', { name: 'Reload account' }).waitFor();
            assert.equal(await tab.getByText('My orders', { exact: true }).count(), 0);
            assert.equal(await tab.getByRole('button', { name: 'Place mock order' }).count(), 0);
        }
        assert.deepEqual(writes, []);
        await normal.getByRole('button', { name: 'Reload account' }).click();
        await normal.getByRole('heading', { name: 'Pickup queue' }).waitFor();
        await login('skater');
        await normal.getByRole('button', { name: 'Reload account' }).waitFor();
        assert.equal(await normal.getByRole('heading', { name: 'Pickup queue' }).count(), 0);
        console.log('PASS cross-tab login changes hide member history and admin queue, block stale checkout and require reload');
    } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
