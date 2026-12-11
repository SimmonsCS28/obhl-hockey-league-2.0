// Optional local evidence capture. Point at a freshly seeded, synthetic instance.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');

(async () => {
  const base = new URL(process.env.ATTENDANCE_URL || 'http://127.0.0.1:18761/');
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.protocol, 'http:');
  const out = process.env.ATTENDANCE_EVIDENCE || path.join(__dirname, '..', 'evidence');
  fs.mkdirSync(out, {recursive:true});
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'attendance-capture-'));
  const browser = await chromium.launch({executablePath: process.env.ATTENDANCE_CHROME || undefined});
  const external = [];
  async function context(viewport, recordVideo) {
    const ctx = await browser.newContext({viewport, deviceScaleFactor:1, recordVideo});
    await ctx.route('**/*', async route => {
      if (new URL(route.request().url()).origin !== base.origin) {
        external.push(route.request().url());
        return route.abort();
      }
      await route.continue();
    });
    return ctx;
  }
  async function assertFits(page) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  try {
    const desk = await context({width:1200,height:900},{dir:temp,size:{width:1200,height:900}});
    const page = await desk.newPage();
    await page.goto(base.href);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('.obi-brand-logo').evaluate(el => el.complete && el.naturalWidth > 0), true);
    assert.equal(await page.locator('.obi-page-hero-bg').evaluate(el => el.complete && el.naturalWidth > 0), true);
    assert.equal(await page.locator('.obi-gd-title').evaluate(el => getComputedStyle(el).fontFamily.split(',')[0]), '"Saira Condensed"');
    assert.equal(await page.locator('.obi-page').evaluate(el => getComputedStyle(el).fontFamily.split(',')[0]), 'Saira');
    assert.equal(await page.evaluate(() => [...document.fonts].some(face => face.family.includes('Saira Condensed') && face.status === 'loaded')),true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--obi-accent').trim().toUpperCase()),'#F6A91C');
    assert.equal(await page.locator("[data-team='HERONS']").getAttribute('data-going'),'6');
    await page.waitForTimeout(1300);
    await page.getByRole('button',{name:'Going',exact:true}).click();
    assert.equal(await page.locator("[data-team='HERONS']").getAttribute('data-going'),'7');
    await page.waitForTimeout(1200);
    await page.getByText('Demo role · Herons player').click();
    await page.getByLabel('Preview as').selectOption('HOME_GM');
    await page.waitForTimeout(750);
    await page.getByRole('button',{name:'Switch role'}).click();
    await page.getByRole('heading',{name:/Herons attendance/i}).waitFor();
    assert.equal(await page.getByRole('table').getByText('Avery Park').count(),1);
    assert.equal(await page.getByRole('table').getByText('Rory Chen').count(),0);
    assert.equal(await page.locator('.dash-banner .dash-name').textContent(),'Casey Bell');
    assert.equal(await page.locator('.dash-team-editor .gm-roster').count(),1);
    await assertFits(page);
    await page.screenshot({path:path.join(out,'herons-gm-desktop.png'), fullPage:true});
    await page.waitForTimeout(1400);
    await page.getByText('Confirmed sub',{exact:true}).scrollIntoViewIfNeeded();
    await page.waitForTimeout(1300);
    await page.getByRole('navigation',{name:'Demo games'}).getByRole('link').nth(1).click();
    assert.equal(await page.locator("[data-team='HERONS']").getAttribute('data-going'),'0');
    await page.waitForTimeout(1000);
    await page.goBack();
    assert.equal(await page.locator("[data-team='HERONS']").getAttribute('data-going'),'7');
    await page.waitForTimeout(1000);
    const video = page.video();
    await desk.close();
    const source = await video.path();
    execFileSync('ffmpeg',['-v','error','-y','-i',source,'-an','-c:v','libx264','-pix_fmt','yuv420p',
      '-movflags','+faststart',path.join(out,'attendance-walkthrough.mp4')]);
    const mobile = await context({width:390,height:844});
    const phone = await mobile.newPage();
    await phone.goto(base.href);
    await assertFits(phone);
    await phone.getByRole('button',{name:'Out',exact:true}).click();
    assert.deepEqual(await phone.locator('.choices button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), ['Going','Out']);
    assert.equal(await phone.locator('.choices input:not([type=hidden]), .choices select, .choices textarea').count(), 0);
    const btn = phone.getByRole('button',{name:'Going',exact:true});
    const bounds = await btn.boundingBox();
    assert(bounds.y + bounds.height <= 844 && bounds.height >= 48);
    await btn.click();
    assert.equal(await btn.getAttribute('aria-pressed'), 'true');
    assert.equal(await phone.locator("[data-team='HERONS']").getAttribute('data-going'),'7');
    await phone.screenshot({path:path.join(out,'player-going-phone.png')});
    await phone.reload();
    assert.equal(await btn.getAttribute('aria-pressed'), 'true');
    await phone.locator('.attendance-menu summary').click();
    await phone.locator('.attendance-menu a[href="#games"]').click();
    assert.equal(await phone.locator('.attendance-menu').evaluate(el => el.open), false);
    assert.equal(new URL(phone.url()).hash, '#games');
    await phone.setViewportSize({width:320,height:640});
    await assertFits(phone);
    await mobile.close();

    assert.deepEqual(external,[]);
    console.log('Captured phone, desktop and walkthrough. Verified one-tap response, reload, 320px layout, game navigation, Back and zero external page requests.');
  } finally {
    await browser.close();
    fs.rmSync(temp,{recursive:true,force:true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
