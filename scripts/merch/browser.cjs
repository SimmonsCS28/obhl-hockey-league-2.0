// Optional end-to-end check. Run against a fresh scripts/merch/demo.sh instance only.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = 'http://127.0.0.1:18473';
const output = process.env.MERCH_EVIDENCE || 'merch-evidence';
const password = process.env.MERCH_DEMO_PASSWORD;
assert(password, 'Set MERCH_DEMO_PASSWORD to the temporary password printed by demo.sh');
fs.mkdirSync(output, { recursive: true });

async function run() {
    const browser = await chromium.launch({ channel: 'chrome' });
    const errors = [];
    try {
        async function session(username, width, record = false) {
            const viewport = { width, height: width < 500 ? 844 : 900 };
            const context = await browser.newContext({
                viewport, ...(record ? { recordVideo: { dir: output, size: viewport } } : {}),
            });
            // Keep evidence self-contained, including on machines that can reach external font servers.
            await context.route('**/*', route => new URL(route.request().url()).origin === base
                ? route.continue() : route.abort());
            const login = await context.request.post(base + '/api/v1/auth/login', {
                data: { usernameOrEmail: username, password },
            });
            assert.equal(login.status(), 200, 'Demo login');
            const { token, user } = await login.json();
            await context.addInitScript(({ token, user }) => {
                localStorage.setItem('token', token);
                localStorage.setItem('user', JSON.stringify(user));
            }, { token, user });
            const page = await context.newPage();
            page.setDefaultTimeout(9000);
            page.on('pageerror', err => errors.push(err.message));
            page.on('response', res => {
                if (res.url().includes('/merch/') && res.status() >= 400) errors.push(res.status() + ' ' + res.url());
            });
            return page;
        }
        const member = await session('skater', 1440, true);
        const counter = await session('counter', 1440);
        const button = (page, name) => page.getByRole('button', { name, exact: true });
        const shot = (page, name) => page.screenshot({ path: path.join(output, name + '.png') });
        await member.goto(base + '/account');
        await member.getByRole('link', { name: /League store & pickup/ }).click();
        await member.getByLabel('Rink crewneck size').selectOption('L');
        assert(await member.getByLabel('League tee size').locator('option[value="2XL"]').isDisabled());
        await button(member, 'Add to cart').first().click();
        await member.waitForTimeout(650);
        await button(member, 'Add to cart').last().click();
        await member.getByText('$60.00', { exact: true }).first().waitFor();
        await shot(member, 'cart');
        await member.waitForTimeout(1100);
        await button(member, 'Place mock order').click();
        await member.locator('#orders').getByText('Mock paid', { exact: true }).first().waitFor();
        await member.getByRole('link', { name: 'My orders' }).click();
        await member.waitForTimeout(1200);
        await counter.goto(base + '/account/store');
        await button(counter, 'Mark ready').first().click();
        await button(counter, 'Mark collected').first().waitFor();
        await shot(counter, 'counter');
        await member.reload();
        await member.locator('#orders').getByText(/Ready for pickup/).first().waitFor();
        await member.waitForTimeout(1500);
        await button(counter, 'Mark collected').first().click();
        await counter.getByText('No pickups waiting.').waitFor();
        await member.reload();
        await member.locator('#orders').getByText(/Collected/).first().waitFor();
        await member.waitForTimeout(1400);
        await member.context().close();
        await counter.context().close();

        const mobile = await session('skater', 390);
        await mobile.goto(base + '/account/store');
        await button(mobile, 'Add to cart').first().waitFor();
        await mobile.waitForTimeout(450);
        await shot(mobile, 'mobile');
        for (const width of [320, 768, 1440, 390]) {
            await mobile.setViewportSize({ width, height: 844 });
            assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
        }
        await button(mobile, 'Add to cart').nth(1).click();
        await mobile.getByLabel('Simulate a decline').check();
        await button(mobile, 'Place mock order').click();
        await mobile.locator('#orders').getByText('Mock declined', { exact: true }).first().waitFor();
        await mobile.getByRole('link', { name: 'My orders' }).click();
        await mobile.waitForTimeout(450);
        await shot(mobile, 'history');
        await mobile.context().close();
        assert.deepEqual(errors, []);
        console.log('PASS account link, $60 cart, mock checkout, admin ready/collect, member reload, mobile decline and width');
    } finally {
        await browser.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
