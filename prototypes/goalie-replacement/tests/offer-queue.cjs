// Run against a fresh local fixture with OBHL_GOALIE_OFFER_SECONDS=120 or greater.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

async function main() {
  const base = new URL(process.env.OBHL_GOALIE_URL || 'http://127.0.0.1:8768');
  assert.equal(base.hostname, '127.0.0.1');
  const out = path.resolve(process.env.OBHL_VIDEO_DIR || 'build/goalie-queue-evidence');
  await fs.mkdir(out, {recursive:true});
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const view = {width:1280, height:900};
    const ctx = await browser.newContext({viewport:view, recordVideo:{dir:out, size:view}});
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => {
      if (new URL(route.request().url()).origin === base.origin) return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    });
    async function signIn(person) {
      await page.locator('#persona').selectOption(person);
      await page.waitForFunction(() => !document.querySelector('#persona').disabled);
    }
    const button = name => page.getByRole('button', {name, exact:true});
    const names = () => page.locator('.cc-goalie-chip-name').allTextContents();

    await page.goto(base.href);
    await signIn('sick');
    await button('I can’t play this game').click();
    await page.getByText('Goalie callout recorded.').waitFor();
    await signIn('coord');
    await page.getByText(/Offer to Taylor Reed/).waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await names(), ['Taylor Reed','Blake Chen','Jules West']);
    await page.waitForTimeout(1800);
    for (const id of ['taylor','blake','jules']) {
      await signIn(id);
      await button('Pass on this game').waitFor();
      await page.waitForTimeout(850);
      await button('Pass on this game').click();
      await page.getByText(/Offer passed/).waitFor();
      if (id === 'taylor') {
        await signIn('coord');
        await page.getByText(/Offer to Blake Chen/).waitFor();
        assert.deepEqual(await names(), ['Blake Chen','Jules West']);
        await page.evaluate(() => window.scrollTo(0,0));
        await page.screenshot({path:path.join(out,'goalie-queue-after-pass.png')});
        await page.waitForTimeout(1400);
      }
    }
    await signIn('coord');
    await page.getByText('Needs coordinator',{exact:true}).waitFor();
    assert.deepEqual(await names(), []);
    await page.getByText('No eligible goalies remain to contact.',{exact:false}).waitFor();
    await page.evaluate(() => window.scrollTo(0,0));
    await page.screenshot({path:path.join(out,'goalie-queue-exhausted.png')});
    await page.waitForTimeout(1400);
    await button('Goalie Management').click();
    await page.getByText('No eligible goalies remain to contact.',{exact:false}).waitFor();
    assert.deepEqual(await names(), []);
    await page.waitForTimeout(900);
    await page.getByRole('button',{name:/My inbox/}).click();
    assert.equal(await page.getByText('Substitute list exhausted',{exact:true}).count(),1);
    await page.waitForTimeout(1200);
    assert.deepEqual(errors, []);
    const recording = page.video();
    await ctx.close();
    console.log('Offer queue checks passed. Recording:', await recording.path());
  } finally {
    await browser.close();
  }
}
main().catch(error => {console.error(error);process.exitCode=1;});
