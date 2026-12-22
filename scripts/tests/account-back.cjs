// Build the feature-enabled frontend first. All HTTP data in this test is synthetic and local.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const feature = process.argv[2];
assert(['payments', 'merch'].includes(feature), 'Pass payments or merch');
const evidence = process.argv[3] && path.resolve(process.argv[3]);
const dist = path.resolve(__dirname, '../../frontend/dist');
const fonts = process.env.OBHL_REVIEW_FONTS_DIR && path.resolve(process.env.OBHL_REVIEW_FONTS_DIR);
const fontFiles = new Set(['fonts.css', 'Saira_400Regular.ttf', 'Saira_500Medium.ttf', 'Saira_600SemiBold.ttf',
    'Saira_700Bold.ttf', 'SairaCondensed_500Medium.ttf', 'SairaCondensed_600SemiBold.ttf',
    'SairaCondensed_700Bold.ttf', 'SairaCondensed_800ExtraBold.ttf', 'SairaCondensed_900Black.ttf']);
const payments = feature === 'payments';
const accountPath = payments ? '/account/payments' : '/account/store';
const initialStatus = payments ? 'Waiting for payment' : 'Awaiting pickup prep';
const freshStatus = payments ? 'Practice registration confirmed' : 'Ready for pickup';
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.html': 'text/html' };
const terms = { id: 101, username: 'fixture', firstName: 'Demo', roles: ['PLAYER'] };
const claims = Buffer.from(JSON.stringify({ sub: String(terms.id), exp: Math.floor(Date.now()/1000) + 900 })).toString('base64url');
const token = ['local', claims, randomUUID()].join('.');
let reads = 0;
let writes = 0;
let unexpectedMemberReads = 0;

function history() {
    const paid = ++reads > 1;
    const common = { id: '10230000-0000-4000-8000-000000000001', createdAt: '2026-12-11T14:00:00Z' };
    if (payments) return { provider: 'mock', offers: [], attempts: [{ ...common, offer: 'winter',
        label: 'Winter registration · C League · Winter practice season', cents: 22500, currency: 'usd',
        state: paid ? 'paid' : 'pending', registration: paid ? 'confirmed' : 'awaiting_payment' }] };
    return [{ ...common, status: 'OPEN', totalCents: 1800, payment: 'MOCK_PAID', fulfillment: paid ? 'READY' : 'QUEUED',
        lines: [{ sku: 'tee-M', quantity: 1, product: 'League tee', variant: 'M', unitCents: 1800 }] }];
}

function serve(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const route = url.pathname;
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
    if (req.method !== 'GET') { writes++; res.writeHead(405).end(); return; }
    if (route.startsWith('/review-fonts/')) {
        const name = route.slice('/review-fonts/'.length);
        if (!fonts || !fontFiles.has(name)) { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'Content-Type': name === 'fonts.css' ? 'text/css' : 'font/ttf' });
        fs.createReadStream(path.join(fonts,name)).pipe(res);
        return;
    }
    if (route === '/review-away') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<title>Local browser test</title><style>body{margin:50px;background:#0e1014;color:#eaeee2;font:18px system-ui}main{max-width:580px;margin:12vh auto}h1{font-size:34px}</style><main><h1>Local browser test</h1><p>This is a separate page. Browser Back returns to the account history.</p></main>');
        return;
    }
    if (route.startsWith('/api/')) {
        let value = [];
        if (route.startsWith('/api/v1/' + feature)) {
            if (req.headers.authorization !== 'Bearer ' + token) {
                unexpectedMemberReads++;
                res.writeHead(403).end();
                return;
            }
            value = route.endsWith('/catalog') ? [{ code: 'tee', name:'League tee', color:'Natural',
                sizes:['M'], unavailable:[], unitCents:1800 }] : history();
        } else if (route.endsWith('/holiday-theme')) value = { mode:'off', overrides:{} };
        res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(value));
        return;
    }
    const file = path.resolve(dist, '.' + route);
    const resource = file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist,'index.html');
    res.writeHead(200, { 'Content-Type': mime[path.extname(resource)] || 'application/octet-stream' });
    if (fonts && resource === path.join(dist,'index.html')) {
        const html = fs.readFileSync(resource,'utf8');
        res.end(html.replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'<>]+/, '/review-fonts/fonts.css'));
    } else {
        fs.createReadStream(resource).pipe(res);
    }
}

async function checkLocalFonts(page) {
    if (!fonts) return;
    const loaded = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family.replaceAll('"',''));
    });
    assert(loaded.includes('Saira'), 'Expected the locally supplied Saira body font');
    assert(loaded.includes('Saira Condensed'), 'Expected the locally supplied Saira Condensed display font');
}

async function run() {
    if (fonts) for (const name of fontFiles) {
        assert(fs.statSync(path.join(fonts,name)).isFile(), 'Missing review font asset: ' + name);
    }
    assert(fs.existsSync(path.join(dist,'index.html')), 'Build the feature-enabled frontend first');
    const server = http.createServer(serve);
    await new Promise(ok => server.listen(0,'127.0.0.1',ok));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const captureDir = fs.mkdtempSync(path.join(os.tmpdir(),'obhl-account-back-'));
    let browser;
    try {
        // Playwright disables bfcache by default. Let Chrome perform real history restoration.
        browser = await chromium.launch({ channel:'chrome', ignoreDefaultArgs:['--disable-back-forward-cache'],
            args:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1'] });
        const viewport = {width:1280,height:900};
        const ctx = await browser.newContext({viewport,recordVideo:evidence ? {dir:captureDir,size:viewport} : undefined});
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        await page.goto(origin + '/review-away');
        await page.evaluate(({user, bearer}) => {
            localStorage.setItem('user', JSON.stringify(user));
            localStorage.setItem('token', bearer);
        }, {user:terms, bearer:token});
        await page.goto(origin + accountPath);
        const firstStatus = page.getByText(initialStatus,{exact:false}).first();
        await firstStatus.waitFor();
        await checkLocalFonts(page);
        await firstStatus.evaluate(el => el.scrollIntoView({block:'center'}));
        assert.equal(reads,1);
        // sessionStorage survives a full reload, so it records the observed persisted event separately.
        const observe = () => window.addEventListener('pageshow', e => {
            if (e.persisted) sessionStorage.setItem('account-restored', 'yes');
        }, {once:true});
        await page.evaluate(observe);
        if (evidence) {
            fs.mkdirSync(evidence,{recursive:true});
            await page.screenshot({path:path.join(evidence,'before.png')});
            await page.waitForTimeout(1600);
        }
        await page.goto(origin + '/review-away');
        if (evidence) await page.waitForTimeout(1000);
        await page.evaluate(() => history.back());
        const refreshed = page.getByText(freshStatus,{exact:false}).first();
        await refreshed.waitFor();
        await checkLocalFonts(page);
        await refreshed.evaluate(el => el.scrollIntoView({block:'center'}));
        assert.equal(await page.evaluate(() => sessionStorage.getItem('account-restored')), 'yes');
        assert.equal(reads,2);
        assert.equal(unexpectedMemberReads,0);
        assert.equal(writes,0);
        if (evidence) {
            await page.screenshot({path:path.join(evidence,'restored.png')});
            await page.waitForTimeout(1400);
        }

        // A different account in the same origin while away must not be fetched or shown automatically.
        await page.evaluate(() => sessionStorage.removeItem('account-restored'));
        await page.evaluate(observe);
        await page.goto(origin + '/review-away');
        await page.evaluate(() => {
            localStorage.setItem('user', JSON.stringify({id:102, username:'teammate'}));
            const newClaims = btoa(JSON.stringify({sub:'102',exp:Math.floor(Date.now()/1000)+900}));
            localStorage.setItem('token', ['local',newClaims,crypto.randomUUID()].join('.'));
        });
        await page.evaluate(() => history.back());
        await page.getByRole('button',{name:/reload account/i}).waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.getItem('account-restored')), 'yes');
        assert.equal(await page.getByText(freshStatus,{exact:false}).count(),0);
        assert.equal(reads,2);
        assert.equal(unexpectedMemberReads,0);
        assert.equal(writes,0);
        if (evidence) {
            await page.screenshot({path:path.join(evidence,'changed-account.png')});
            await page.waitForTimeout(1000);
        }
        const video = page.video();
        await ctx.close();
        if (evidence) execFileSync('ffmpeg',['-v','error','-y','-i',await video.path(),'-an','-c:v','libx264',
            '-pix_fmt','yuv420p','-movflags','+faststart',path.join(evidence,'back-navigation.mp4')]);
        console.log('PASS ' + feature + ': real bfcache restore, fresh GET for the same login, changed login blocked, zero writes');
    } finally {
        if (browser) await browser.close();
        await new Promise(ok => server.close(ok));
        fs.rmSync(captureDir,{recursive:true,force:true});
    }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
