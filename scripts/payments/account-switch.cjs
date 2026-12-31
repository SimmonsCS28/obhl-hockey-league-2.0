// Run inside the offline walkthrough, after skater has a pending registration.
// Keep the main recording and ledger intact by using separate browser storage.
const assert = require('node:assert/strict');

module.exports = async function accountSwitch(browser, storageState, app) {
    const context = await browser.newContext({ storageState, serviceWorkers: 'block' });
    const attempts = [];
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let checkoutReady;
    const ready = new Promise(resolve => { checkoutReady = resolve; });
    try {
        context.setDefaultTimeout(12000);
        await context.exposeBinding('practiceDriver', () => ({}));
        await context.route('**/*', async route => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.origin !== app) {
                if (req.isNavigationRequest()) attempts.push('stale checkout navigation');
                return route.abort();
            }
            if (req.method() === 'POST' && url.pathname === '/api/v1/payments') {
                attempts.push('stale fee creation');
                return route.abort();
            }
            if (url.pathname.endsWith('/checkout')) {
                const response = await route.fetch();
                checkoutReady(response.status());
                await held;
                // A correctly invalidated tab may already have aborted its request.
                return route.fulfill({ response }).catch(() => {});
            }
            return route.continue();
        });
        const checkout = await context.newPage();
        const stale = await context.newPage();
        // Model a background tab whose storage event has not been delivered before a click.
        await stale.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
        const path = app + '/account/payments';
        await checkout.goto(path);
        await stale.goto(path);
        await stale.getByRole('button', { name: 'Review fee' }).waitFor();
        await checkout.getByRole('button', { name: 'Open Stripe test checkout' }).click();
        let timer;
        try {
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('No checkout response to hold')), 12000);
            });
            assert.equal(await Promise.race([ready, timeout]), 200);
        } finally { clearTimeout(timer); }

        // A real login in another tab replaces the same two records as AuthContext.login.
        const next = await context.newPage();
        await next.goto(app + '/rules');
        await next.evaluate(async password => {
            const response = await fetch('/api/v1/auth/login', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ usernameOrEmail: 'teammate', password }),
            });
            if (!response.ok) throw new Error('Second synthetic login failed');
            const { token, user } = await response.json();
            localStorage.setItem('token', token);
            localStorage.setItem('user', JSON.stringify(user));
        }, process.env.PAYMENTS_DEMO_PASSWORD);
        await checkout.getByRole('button', { name: 'Reload account' }).waitFor();
        release();
        await stale.getByRole('button', { name: 'Review fee' }).click();
        await stale.getByRole('button', { name: 'Reload account' }).waitFor();
        for (const tab of [checkout, stale]) {
            assert.equal(await tab.getByText('Payment history', { exact: true }).count(), 0);
            assert.equal(tab.url(), path);
        }
        await checkout.getByRole('button', { name: 'Reload account' }).click();
        await checkout.getByRole('button', { name: 'Start registration' }).waitFor();
        assert.equal(await checkout.getByRole('button', { name: 'Open Stripe test checkout' }).count(), 0);
        assert.deepEqual(attempts, []);
        console.log('PASS cross-tab account switch hides receipts, blocks stale fee creation and cancels delayed checkout');
    } finally {
        release();
        await context.close();
    }
};
