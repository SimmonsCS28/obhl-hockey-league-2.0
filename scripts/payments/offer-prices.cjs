// Run against the feature-enabled production build. All API traffic is intercepted in this browser.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:18373';
const dist = path.resolve(__dirname, '../../frontend/dist');
const evidence = process.argv[2] && path.resolve(process.argv[2]);
const fonts = process.env.OBHL_REVIEW_FONTS_DIR;
const user = { id: 101, username: 'fixture', firstName: 'Demo', roles: ['PLAYER'] };
const claims = Buffer.from(JSON.stringify({ sub: String(user.id), exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url');
const bearer = ['local', claims, randomUUID()].join('.');
const id = '10230000-0000-4000-8000-000000000001';
const reserved = { id, offer: 'winter', label: 'Winter registration · C League · Winter practice season',
    cents: 22500, currency: 'usd', createdAt: '2026-12-11T14:00:00Z' };
const ice = { code: 'ice', label: 'Extra ice', kind: 'fee', league: 'C', season: 'Winter practice season', cents: 2200 };
const dropIn = { ...ice, code: 'drop-in', label: 'Drop-in skate', cents: 1450 };
let paid = false;
const writes = [];

function account() {
    const registration = { ...ice, code: 'winter', label: 'Revised registration', kind: 'registration', season: 'Updated season name', cents: paid ? 17500 : 27500 };
    return { provider: 'mock', offers: [registration, ice, dropIn], attempts: [
        { ...reserved, state: paid ? 'paid' : 'pending', registration: paid ? 'confirmed' : 'awaiting_payment' },
        { ...reserved, id: '10230000-0000-4000-8000-000000000002', offer: 'ice', label: 'Old ice fee · C League · Winter practice season', cents: 1800, state: 'expired', registration: null },
    ] };
}

async function routeFixture(route) {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/v1/payments')) {
        assert(request.headers().authorization === 'Bearer ' + bearer, 'Expected the signed-in test member');
        if (request.method() === 'POST') {
            writes.push(url.pathname);
            assert.equal(url.pathname, '/api/v1/payments/' + id + '/simulate/paid');
            paid = true;
            return route.fulfill({ json: account().attempts[0] });
        }
        assert.equal(request.method(), 'GET');
        assert.equal(url.pathname, '/api/v1/payments');
        return route.fulfill({ json: account() });
    }
    if (url.pathname.startsWith('/api/')) {
        return route.fulfill({ json: url.pathname.endsWith('/holiday-theme') ? { mode: 'off', overrides: {} } : [] });
    }
    if (url.pathname === '/account/payments') {
        let body = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
        if (fonts) body = body.replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'<>]+/, '/review-fonts/fonts.css');
        return route.fulfill({ body, contentType: 'text/html' });
    }
    if (fonts && /^\/review-fonts\/(fonts\.css|Saira(?:Condensed)?_[0-9]+[A-Za-z]+\.ttf)$/.test(url.pathname)) {
        return route.fulfill({ path: path.join(fonts, path.basename(url.pathname)) });
    }
    const file = path.resolve(dist, '.' + url.pathname);
    if (file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    return route.fulfill({ status: 404, body: '' });
}

async function run() {
    assert(fs.existsSync(path.join(dist, 'index.html')), 'Build the feature-enabled frontend first');
    if (evidence) fs.mkdirSync(evidence, { recursive: true });
    const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1'] });
    try {
        const size = { width: 390, height: 844 };
        const ctx = await browser.newContext({ viewport: size, serviceWorkers: 'block', recordVideo: evidence ? { dir: evidence, size } : undefined });
        await ctx.route('**/*', routeFixture);
        await ctx.addInitScript(({ user, bearer }) => {
            localStorage.setItem('user', JSON.stringify(user));
            localStorage.setItem('token', bearer);
        }, { user, bearer });
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        await page.goto(origin + '/account/payments');
        const offers = page.locator('.pay-columns section').first();
        const card = offers.locator('article').first();
        const iceCard = offers.locator('article').nth(1);
        const dropInCard = offers.locator('article').nth(2);
        const receipt = page.locator('#payment-' + id);
        async function capture(name, target) {
            if (!evidence) return;
            await target.evaluate(el => el.scrollIntoView({ block: 'center' }));
            await page.waitForTimeout(1100);
            await page.screenshot({ path: path.join(evidence, name + '.png') });
        }
        for (const state of ['pending', 'paid']) {
            const link = card.getByRole('link', { name: state === 'pending' ? /Resume checkout/ : /View receipt/ });
            await link.waitFor();
            if (fonts) {
                await page.evaluate(() => document.fonts.ready);
                assert(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Saira') && font.status === 'loaded')));
            }
            assert.equal(await card.locator('strong').textContent(), '$225.00');
            assert.equal(await card.locator('h3').textContent(), 'Winter registration');
            assert.equal(await card.locator('small').textContent(), 'C League · Winter practice season');
            assert.equal(await link.getAttribute('href'), '#payment-' + id);
            assert.equal(await iceCard.locator('strong').textContent(), '$22.00');
            await iceCard.getByRole('button', { name: 'Review fee' }).waitFor();
            assert.equal(await dropInCard.locator('strong').textContent(), '$14.50');
            await dropInCard.getByRole('button', { name: 'Review fee' }).waitFor();
            await capture(state + '-offer', card);
            await link.click();
            assert.equal(new URL(page.url()).hash, '#payment-' + id);
            assert.equal(await receipt.locator('strong').textContent(), '$225.00');
            await receipt.getByText(state === 'pending' ? 'Waiting for payment' : 'Practice registration confirmed').waitFor();
            await capture(state + '-receipt', receipt);
            if (state === 'pending') await receipt.getByRole('button', { name: 'Simulate payment', exact: true }).click();
        }
        assert.deepEqual(writes, ['/api/v1/payments/' + id + '/simulate/paid']);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const video = page.video();
        await ctx.close();
        if (evidence) console.log('Phone capture:', await video.path());
        console.log('PASS saved checkout and receipt use $225 after catalog changes to $275 and $175; expired $18 fee uses current $22, one simulated payment');
    } finally { await browser.close(); }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
