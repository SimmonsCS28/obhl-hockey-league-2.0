// Optional screenshot for StripeGatewayTest. No network route can reach the hosted checkout.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const password = process.env.PAYMENTS_DEMO_PASSWORD;
assert(password, 'Run this browser exercise via offline-stripe.sh');
const origin = 'http://127.0.0.1:18374';
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true,
        args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
        let intercepted = false;
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === origin) return route.continue();
            if (url.origin === 'https://checkout.stripe.com' && url.pathname.startsWith('/c/pay/cs_test_')) {
                intercepted = true;
                return route.fulfill({ status: 200, contentType: 'text/plain', body: 'Offline fixture intercepted checkout' });
            }
            return route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(origin + '/rules');
        await page.getByRole('button',{name:'Maybe Later'}).click();
        await page.getByRole('button',{name:'Log In',exact:true}).first().click();
        await page.getByPlaceholder('Enter your email or username').fill('skater');
        // Playwright errors can include the fill argument. Never print a credential in diagnostics.
        await page.locator('input[type=password][placeholder="Enter your password"]').fill(password)
            .catch(() => { throw new Error('Could not fill the masked practice password field'); });
        await page.getByRole('button',{name:'Sign In',exact:true}).click();
        await page.waitForURL('**/dashboard');
        await page.goto(origin + '/account/payments?return=success');
        const open = page.getByRole('button',{name:'Open Stripe test checkout'});
        await open.waitFor();
        await page.getByText('Waiting for payment',{exact:true}).waitFor();
        assert.equal(await page.getByText('Simulate payment').count(),0);
        await page.screenshot({path:process.env.OBHL_STRIPE_SCREENSHOT || 'stripe-fixture.png'});
        await open.click();
        await page.getByText('Offline fixture intercepted checkout').waitFor();
        assert(intercepted);
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
