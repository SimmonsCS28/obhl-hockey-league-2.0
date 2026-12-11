// Optional evidence capture. Run from the repository root against a fresh local demo.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const password = fs.readFileSync(require('node:path').join(__dirname, '.env'), 'utf8')
    .match(/^PAYMENTS_DEMO_PASSWORD=([a-f0-9]{64})$/m)?.[1];
assert(password, 'Generate the mock environment before running the browser exercise');
const origin = 'http://127.0.0.1:18373';
const out = process.argv[2] || 'payment-evidence';
fs.mkdirSync(out, { recursive: true });

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const size = { width: 1440, height: 920 };
        const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
        await context.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('response', r => {
            if (r.url().includes('/api/v1/payments') && !r.ok()) errors.push(r.url() + ' ' + r.status());
        });
        const button = name => page.getByRole('button', { name, exact: true }).first().click();
        const see = text => page.getByText(text, { exact: true }).first().waitFor();
        const pause = () => page.waitForTimeout(1200); // leave transitions visible in the recording
        await page.goto(origin + '/rules');
        await button('Maybe Later');
        await button('Log In');
        await page.getByPlaceholder('Enter your email or username').fill('skater');
        // Playwright errors can include the fill argument. Never print a credential in diagnostics.
        await page.locator('input[type=password][placeholder="Enter your password"]').fill(password)
            .catch(() => { throw new Error('Could not fill the masked practice password field'); });
        await button('Sign In');
        await page.waitForURL('**/dashboard');
        await page.goto(origin + '/account');
        await page.getByRole('link', { name: /Registration & fees/ }).click();
        await see('Start registration');
        await pause();
        await page.screenshot({ path: out + '/offers.png' });
        await button('Start registration');
        await see('Waiting for payment');
        await pause();
        await button('Simulate payment');
        await see('Practice registration confirmed');
        await pause();
        await button('Review fee');
        await page.getByText('Test a missing notification').click();
        await pause();
        await button('Skip notification');
        await see('Notification skipped. Check status to retrieve the provider result.');
        await pause();
        await button('Check status');
        await see('$243.00 paid · USD');
        await page.reload();
        await see('Practice registration confirmed');
        await see('$243.00 paid · USD');
        await pause();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: out + '/receipts.png' });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.reload();
        await see('Practice registration confirmed');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: out + '/mobile.png', fullPage: true });
        await pause();
        assert.deepEqual(errors, []);
        await context.close();
        console.log('PASS sign-in, account navigation, registration, missing notification recovery, persisted receipts, 390px width');
        console.log(await page.video().path());
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
