// Run with Playwright and Chrome. Pass an output directory to save the review images.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [1440, 820, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route(/^https?:/, route => route.abort());
      await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);
      async function shot(name) {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        if (width === 1440 && process.argv[2]) {
          await page.screenshot({ path: path.join(process.argv[2], name + '.png'), fullPage: true });
        }
      }
      await shot('topology');
      await page.getByRole('link', { name: 'Monthly cost' }).click();
      await page.locator('#cost').waitFor(); const expect = async total => assert.equal(await page.locator('#bill').innerText(), total);
      const select = (id, value) => page.selectOption('#' + id, value);
      const fill = (id, value) => page.fill('#' + id, value);
      assert.equal(await page.locator('#host').inputValue(), 'reuse');
      assert.equal(await page.locator('#disk').inputValue(), '0');
      assert.equal(await page.locator('#net').isVisible(), false);
      assert.equal(await page.locator('#hours').isVisible(), false);
      assert.equal(await page.locator('#traffic').isVisible(), false);
      await expect('$0.00');
      await shot('costs');
      await fill('disk', '10'); await expect('$0.80');
      await select('host', 'small');
      assert.equal(await page.locator('#net').isVisible(), true);
      assert.equal(await page.locator('#hours').isVisible(), true);
      assert.equal(await page.locator('#traffic').isVisible(), false);
      await expect('$16.78');
      assert.match(await page.locator('#lines').innerText(), /201\.41/);
      await select('net', 'ip'); await expect('$20.43');
      await select('net', 'nat'); await expect('$53.28'); await shot('nat');
      await fill('traffic', '10'); await expect('$53.73');
      await fill('disk', '30');
      await select('host', 'medium'); await expect('$69.72');
      await select('host', 'reuse'); await expect('$0.80');
      await select('host', 'medium'); await expect('$69.72');
      await select('net', 'existing'); await fill('disk', '20'); await expect('$31.97');
      await select('net', 'ip'); await expect('$35.62');
      await fill('hours', '0'); await expect('$5.25');
      await fill('disk', '0'); await expect('Check inputs');
      await select('host', 'reuse'); await expect('$0.80');
      await fill('disk', '0'); await expect('$0.00');
      await fill('disk', '10'); await expect('$0.80');
      await fill('other', '5'); await fill('labor', '2'); await expect('$5.80');
      assert.match(await page.locator('#lines').innerText(), /105\.80/);
      await fill('other', '-1'); await expect('Check inputs');
      await page.getByRole('link', { name: 'Deployment' }).click();
      await page.locator('#plan').waitFor();
      assert.deepEqual(errors, []);
      console.log('PASS layout, navigation and cost scenarios at ' + width + 'px');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
