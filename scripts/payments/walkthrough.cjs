// Only the disposable JUnit fixture starts this browser. It keeps the actual app, adapter,
// signatures and receipt logic intact. The bottom strip belongs to the browser driver.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const frontend = path.resolve(__dirname, '../../frontend');
const checkout = new URL(process.env.OBHL_LOCAL_CHECKOUT);
assert.equal(checkout.hostname, '127.0.0.1');
assert.equal(checkout.protocol, 'http:');
const app = 'http://127.0.0.1:18373';
const mode = process.env.OBHL_STRIPE_WALKTHROUGH;
const recording = mode === 'record';
const output = process.env.OBHL_WALKTHROUGH_OUTPUT;
const size = { width: 1440, height: 900 };

async function run() {
    process.env.OBHL_API_PROXY_TARGET = 'http://127.0.0.1:18301';
    process.env.VITE_PAYMENT_DEMO = 'true';
    const { createServer } = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')));
    // Substitute only the last navigation step in this disposable Vite process.
    // Every browser served here gets the local-only implementation. A normal tab
    // without our driver fails closed, even if someone signs into it independently.
    const handoff = {
        name: 'offline-handoff',
        enforce: 'pre',
        resolveId(id) {
            if (id === '../utils/paymentHandoff') return '\0offline-handoff';
        },
        load(id) {
            if (id !== '\0offline-handoff') return;
            return `
                export const checkoutDescription = 'Offline walkthrough. The Stripe test handoff opens a local simulator. No card details are needed.';
                export function navigateToCheckout(validatedUrl) {
                    if (typeof window.practiceDriver !== 'function') throw new Error('Use the dedicated offline walkthrough window.');
                    const id = new URL(validatedUrl).pathname.split('/').pop();
                    if (!/^cs_test_[A-Za-z0-9]+$/.test(id)) throw new Error('Expected a test session.');
                    window.location.assign(${JSON.stringify(checkout.href)} + id);
                }
            `;
        },
    };
    const vite = await createServer({ root: frontend, plugins: [handoff], server: { host: '127.0.0.1', port: 18373, strictPort: true } });
    let browser;
    try {
        await vite.listen();
        browser = await chromium.launch({ channel: 'chrome', headless: mode !== 'interactive',
            args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        if (recording) fs.mkdirSync(output, { recursive: true });
        const context = await browser.newContext({ viewport: size, serviceWorkers: 'block',
            ...(recording ? { recordVideo: { dir: output, size } } : {}) });
        let latest = null;
        let deliveries = 0;
        let handoffs = 0;
        let status = 'Signed events are held until you deliver one.';
        const failures = [];
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin === app) {
                if (route.request().isNavigationRequest() && url.searchParams.get('return') === 'cancel')
                    status = 'Checkout closed. Check status to verify the result.';
                return route.continue();
            }
            if (url.origin === checkout.origin) {
                if (route.request().isNavigationRequest() && route.request().method() === 'GET'
                    && url.pathname.startsWith(checkout.pathname)) {
                    latest = url.pathname.slice(checkout.pathname.length);
                    assert.match(latest, /^cs_test_[a-zA-Z0-9]+$/);
                    handoffs++;
                    status = 'Delivery is paused. Send a signed event here or use Check status in OBHL.';
                }
                return route.continue();
            }
            if (route.request().isNavigationRequest()) failures.push('Unexpected external checkout navigation');
            return route.abort();
        });
        await context.exposeBinding('practiceDriver', async ({ frame }, action) => {
            if (new URL(frame.url()).origin !== app) throw new Error('Only the practice app may use this control');
            if (action === 'deliver' && latest) {
                const response = await fetch(new URL(latest + '?notify', checkout), {
                    method: 'POST', redirect: 'error', headers: { 'X-Local-Driver': 'walkthrough' },
                });
                if (response.status === 204) {
                    deliveries++;
                    status = 'Gateway accepted the signed event · HTTP 204';
                } else if (response.status === 409) {
                    status = 'The session is open. Finish or expire it before delivering an event.';
                } else {
                    status = 'Gateway rejected delivery · HTTP ' + response.status;
                }
                return { status, reload: response.status === 204, enabled: true };
            }
            return { status, enabled: Boolean(latest) };
        });
        await context.addInitScript(origin => {
            if (location.origin !== origin || window !== window.top) return;
            document.addEventListener('DOMContentLoaded', async () => {
                const driver = document.createElement('aside');
                driver.setAttribute('aria-label', 'Offline simulator controls');
                driver.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#e1f4f2;color:#123d39;border-top:3px solid #268275;padding:14px 24px;display:flex;align-items:center;justify-content:center;gap:20px;flex-wrap:wrap;font:16px/1.4 system-ui';
                driver.innerHTML = '<b>OFFLINE SIMULATOR · No Stripe connection</b><span role="status"></span><button type="button">Deliver signed event</button>';
                const label = driver.querySelector('span');
                const button = driver.querySelector('button');
                button.style.cssText = 'width:auto;padding:11px 18px;border:0;border-radius:7px;background:#125b54;color:white;cursor:pointer;font:650 15px system-ui';
                const show = result => {
                    label.textContent = result.status;
                    button.disabled = !result.enabled;
                    button.style.opacity = result.enabled ? '1' : '.55';
                };
                show(await window.practiceDriver('status'));
                button.onclick = async () => {
                    button.disabled = true;
                    const result = await window.practiceDriver('deliver');
                    show(result);
                    if (result.reload) location.reload();
                };
                document.body.append(driver);
                document.body.style.paddingBottom = '130px';
            });
        }, app);
        const page = await context.newPage();
        const started = Date.now();
        const cues = [];
        page.setDefaultTimeout(20000);
        page.on('pageerror', error => failures.push(error.message));
        page.on('response', response => {
            if (new URL(response.url()).origin === checkout.origin && response.status() >= 400)
                console.error('Offline simulator action failed with HTTP ' + response.status());
            if (response.url().startsWith(app + '/api/v1/payments') && !response.ok())
                failures.push(response.url() + ' ' + response.status());
        });
        const click = name => page.getByRole('button', { name, exact: true }).first().click();
        const see = text => page.getByText(text, { exact: true }).first().waitFor();
        async function mark(name, seconds = 3) {
            if (!recording) return;
            await page.waitForTimeout(250);
            cues.push([Math.round((Date.now() - started) / 100) / 10, name]);
            await page.screenshot({ path: path.join(output, name + '.png') });
            await page.waitForTimeout(seconds * 1000);
        }
        const open = async () => {
            await click('Open Stripe test checkout');
            await page.waitForURL(url => url.origin === checkout.origin);
            await see('OFFLINE SIMULATION');
            assert.equal(await page.locator('input').count(), 0);
        };
        await page.goto(app + '/rules');
        await click('Maybe Later');
        await click('Log In');
        await page.getByPlaceholder('Enter your email or username').fill('skater');
        assert(process.env.PAYMENTS_DEMO_PASSWORD, 'Missing generated practice password');
        await page.getByPlaceholder('Enter your password').fill(process.env.PAYMENTS_DEMO_PASSWORD)
            .catch(() => { throw new Error('Could not fill the generated practice login'); });
        await click('Sign In');
        await page.waitForURL('**/dashboard');
        await page.goto(app + '/account');
        await page.getByRole('link', { name: /Registration & fees/ }).click();
        await see('Start registration');
        if (mode === 'interactive') {
            await page.waitForEvent('close', { timeout: 0 }).catch(error => {
                if (browser.isConnected()) throw error;
            });
            return;
        }
        await mark('offers');
        await click('Start registration');
        await see('Open Stripe test checkout');
        assert.equal(await page.getByText('Simulate payment').count(), 0);
        if (!recording) {
            // A second browser without the dedicated binding must never visit Stripe.
            const plain = await browser.newContext({ storageState: await context.storageState(), serviceWorkers: 'block' });
            const external = [];
            await plain.route('**/*', route => {
                if (new URL(route.request().url()).origin === app) return route.continue();
                if (route.request().isNavigationRequest()) external.push('unexpected navigation');
                return route.abort();
            });
            const other = await plain.newPage();
            await other.goto(page.url());
            await other.getByRole('button', { name: 'Open Stripe test checkout' }).click();
            await other.getByText('Use the dedicated offline walkthrough window.').waitFor();
            assert.deepEqual(external, []);
            await plain.close();
            await require('./account-switch.cjs')(browser, await context.storageState(), app);
        }
        await mark('handoff', 4);
        await open();
        await mark('simulator', 5);
        await click('Simulate successful payment');
        await see('Waiting for payment');
        await see('$0.00 paid · USD');
        await mark('pending', 5);
        await click('Deliver signed event');
        await see('Gateway accepted the signed event · HTTP 204');
        await see('Practice registration confirmed');
        await see('$225.00 paid · USD');
        assert.equal(deliveries, 1);
        await mark('confirmed', 5);
        if (!recording) {
            await Promise.all([page.waitForEvent('load'), click('Deliver signed event')]);
            await see('$225.00 paid · USD');
            await click('Review fee');
            await open();
            await click('Expire session');
            await click('Deliver signed event');
            await see('expired');
            await see('$225.00 paid · USD');
        }
        await click('Review fee');
        await see('Open Stripe test checkout');
        await mark('fee');
        await open();
        await click('Decline');
        await see('Simulated decline. No payment was recorded. Retry or return to OBHL.');
        await mark('decline');
        await click('Cancel and return to OBHL');
        await see('You left checkout. Resume the same attempt or check its status.');
        await see('$225.00 paid · USD');
        await mark('cancelled');
        const existing = latest;
        await open();
        assert.equal(latest, existing);
        await mark('resumed');
        await click('Simulate successful payment');
        await see('Check status');
        await see('$225.00 paid · USD');
        await mark('missed', 4);
        await click('Check status');
        await see('$243.00 paid · USD');
        await page.reload();
        await see('Practice registration confirmed');
        await see('$243.00 paid · USD');
        assert.equal(deliveries, recording ? 1 : 3);
        assert.equal(handoffs, recording ? 3 : 4);
        assert.deepEqual(failures, []);
        await mark('reconciled', 5);
        await context.close();
        if (recording) fs.writeFileSync(path.join(output,'cues.json'), JSON.stringify(cues,null,2));
        console.log('PASS offline checkout, decline, cancellation, resumption, signed event and reconciliation');
    } finally {
        if (browser) await browser.close();
        await vite.close();
    }
}
run().catch(error => {
    const detail = String(error.stack || error);
    console.error(process.env.PAYMENTS_DEMO_PASSWORD ? detail.replaceAll(process.env.PAYMENTS_DEMO_PASSWORD, '[redacted]') : detail);
    process.exitCode = 1;
});
