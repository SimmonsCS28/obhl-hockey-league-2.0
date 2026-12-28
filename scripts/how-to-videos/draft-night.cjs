/** "How to run draft night", for league commissioners. From the finished draft setup to teams on the site, on made-up players. */
const path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/draft-night');

const STEPS = ['', 'Open the board', 'Share it', 'Fill in ratings', 'Place players', 'Auto-draft', 'Check the recap', 'Make changes', 'Finish'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const BOARD = near(262, 134, 1168), TOOLS = near(262, 134, 860), MENU = near(790, 134, 640), CARDS = near(262, 278, 780), LOWER = near(262, 326, 780);
const MIDDLE = near(370, 165, 700), RECAP = near(340, 14, 760), TO_CHECK = near(340, 336, 760);

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernameOrEmail: 'demo.commissioner', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !process.argv.includes('--silent'), steps: STEPS, scale: 2.5, session: await login.json(),
        title: {
            big: 'How to run draft night', small: 'For league commissioners', note: 'Every player in this video is made up.',
            endBig: 'Your teams are set', endSmall: 'Next: make your schedule',
            openSay: 'How to run draft night. For league commissioners.', closeSay: 'Your teams are set. Next, make your schedule.'
        },
        run: async ({ page, finish, wait, snap, settle, say, show, click, type, zoom, drag, FULL }) => {
            const button = (name) => page.getByRole('button', { name, exact: true });
            const popup = page.locator('.obi-draft-modal');
            const saved = () => page.locator('.obi-draft-bar', { hasText: /all changes saved/i }).waitFor();
            const card = (first, last) => page.locator(`.obi-draft-card[aria-label^="${first} ${last},"]`);
            /** The green messages go away by themselves and everything under them moves up, so close them first. */
            const quiet = async () => { const x = page.locator('.obi-draft-msg-x'); if (await x.count()) await x.first().click(); };
            const columns = page.locator('.obi-draft-board > *');
            // The real clipboard belongs to whoever is using this computer.
            await page.addInitScript(() => { navigator.clipboard.writeText = async () => {}; });

            await page.goto(SITE + '/admin?theme=none');
            await page.waitForLoadState('networkidle');
            await settle();
            await say('Set up your draft before draft night, so your board is ready to go.');
            await say('Open the Admin page and choose “Draft Tool”.');
            await click(page.locator('.obi-side-item', { hasText: 'Draft Tool' }), { after: () => button('Open the board').waitFor() });

            await say('Your draft is waiting for you. Press “Open the board”.', { step: 1 });
            await click(button('Open the board'), { after: async () => { await page.locator('.obi-draft-board').waitFor(); await quiet(); } });
            await say('Everyone who signed up is in the pool on the left. Each GM is already on a team.', { lead: 0.3 });
            zoom(CARDS);
            await show(card('Matthew', 'Applegarth'), 1.2, { hover: false });
            await show(page.locator('.obi-draft-board > *').first().locator('.obi-draft-card').first(), 1.4, { hover: false });

            await say('Want your GMs to follow along? Open this menu and choose “Share view link”.', { step: 2, lead: 0.3 });
            zoom(MENU);
            await click(page.locator('button[title^="More:"]'), { ready: 0.45, after: () => button('Share view link…').waitFor() });
            await click(button('Share view link…'), { ready: 0.85, after: () => button('Create link').waitFor() });
            zoom(MIDDLE, 0.7);
            await say('Create the link, then copy it right away. It’s only shown once.');
            await click(button('Create link'), { ready: 0.3, after: () => page.getByLabel('Share link').waitFor() });
            await click(popup.getByRole('button', { name: 'Copy', exact: true }), { ready: 0.7 });
            await say('Your GMs can watch on their phones, but only you can change the board.');
            await click(button('Done'), { ready: 0.9, after: quiet });

            await say('Next, check that everyone has a rating. Anyone without one is saved as a 1.', { step: 3, lead: 0.3 });
            zoom(CARDS);
            await say('To find them, sort the pool by skill. No rating shows as a 0, at the top.');
            const sort = page.getByLabel('Sort the pool', { exact: true });
            await click(sort, { ready: 0.35, act: () => sort.selectOption({ label: 'Skill' }) });
            const hannah = card('Hannah', 'Jessop');
            await show(hannah, 1.2, { hover: false });
            await say('Choose “Detailed”, click the player, and pick a number.', { lead: 0.2 });
            zoom(BOARD, 0.7);
            await click(button('Detailed'), { ready: 0.2 });
            zoom(near(262, 250, 860), 0.6);
            await click(hannah, { ready: 0.5, spot: [0.35, 0.14], after: () => hannah.locator('select.is-skill').waitFor() });
            await click(hannah.locator('select.is-skill'), { ready: 0.8, act: () => hannah.locator('select.is-skill').selectOption('4') });
            await page.keyboard.press('Escape');
            await saved();
            await sort.selectOption({ label: 'Name' });
            await button('Balanced').click();
            finish();
            zoom(CARDS, 0.6);
            await settle();

            await say('When a player is picked, drag them from the pool to their team.', { step: 4 });
            await drag(card('Matthew', 'Applegarth'), columns.nth(0), 'M. Applegarth', { spot: [0.5, 0.6], after: () => saved() });
            await page.waitForTimeout(900);
            await settle();
            await say('After each pick the teams re-order, with the lowest skill average first.');
            await show(columns.nth(0).locator('.obi-draft-card').first(), 1.6, { hover: false });
            await say('If a player asked for a buddy, the board offers to bring them along.');
            await drag(card('Walter', 'Ashdown'), columns.nth(1), 'W. Ashdown', { spot: [0.5, 0.6], after: () => popup.waitFor() });
            zoom(MIDDLE, 0.6);
            await click(popup.locator('.is-primary'), { ready: 0.8 });
            await saved();
            await say('Made a mistake? Press “Undo”. Every change saves by itself.', { lead: 0.2 });
            zoom(TOOLS);
            await show(page.getByRole('button', { name: /Undo/ }).first(), 1.5);

            await say('You can place everyone by hand, or let the site fill the teams. Press “Auto-draft”.', { step: 5 });
            const fill = button('Auto-draft');
            await click(fill, {
                ready: 0.95,
                // Every auto-draft is different. This keeps it the same each time the video is filmed.
                act: async () => { await page.evaluate(() => { window.realRandom = Math.random; Math.random = () => 0.37; }); await fill.click(); },
                after: async () => { await popup.waitFor(); await page.evaluate(() => { Math.random = window.realRandom; }); }
            });
            zoom(RECAP, 0.7);
            await say('It evens out defense first, then forwards. Players you placed yourself stay put.');
            await say('The recap shows how close the teams are, from the lowest to the highest.', { step: 6 });
            await show(page.locator('.obi-draft-recap-measures'), 2, { hover: false });
            await say('Want different teams? Press “Try another mix” as often as you like.', { lead: 0.3 });
            zoom(TO_CHECK);
            await show(popup.getByRole('button', { name: 'Try another mix' }), 2.2);
            await say('Under “To check” is anything worth a look. Press “Fix” to see a swap.');
            const wish = page.locator('.obi-draft-concern', { hasText: 'asked for' }).first();
            await click(wish.getByRole('button', { name: /^Fix/ }), { ready: 0.85, after: () => button('Back to the recap').waitFor() });
            zoom(near(340, 90, 760), 0.6);
            await say('Nothing moves until you say so. If you like the swap, confirm it.', { lead: 2 });
            zoom(near(340, 270, 760), 0.7);
            await click(popup.locator('.is-primary'), { ready: 0.8, after: () => button('View the board').waitFor() });
            zoom(TO_CHECK, 0.5);
            await click(button('View the board'), { ready: 0 });

            await say('You can still move players by hand. For a trade, drag one player each way.', { step: 7, lead: 0.2 });
            zoom(near(500, 326, 780), 0.7);
            // A fair trade: two players in view with the same position and the closest ratings.
            const [one, two] = await page.evaluate(() => {
                const cards = (n) => [...document.querySelectorAll('.obi-draft-board > *')[n].querySelectorAll('.obi-draft-card')]
                    .filter(c => c.getBoundingClientRect().bottom < 700 && !c.querySelector('.is-gm, .is-buddy'))
                    .map(c => { const [at, rating] = c.querySelector('.obi-draft-card-skill').textContent.split(':'); return { email: c.dataset.email, name: c.querySelector('.obi-draft-card-name').textContent, at, rating: +rating }; });
                return cards(0).flatMap(x => cards(1).filter(y => y.at === x.at).map(y => [x, y]))
                    .sort((p, q) => Math.abs(p[0].rating - p[1].rating) - Math.abs(q[0].rating - q[1].rating))[0];
            });
            const alone = async () => { if (await popup.count()) await button('Just this player').click(); };
            const names = [await columns.nth(0).locator('.obi-draft-col-name').inputValue(), await columns.nth(1).locator('.obi-draft-col-name').inputValue()];
            const team = (name) => page.locator('.obi-draft-board > *', { has: page.locator(`.obi-draft-col-name[value="${name}"]`) });
            await drag(page.locator(`[data-email="${one.email}"]`), team(names[1]), one.name, { spot: [0.5, 0.6], after: alone });
            await drag(page.locator(`[data-email="${two.email}"]`), team(names[0]), two.name, { spot: [0.5, 0.6], after: alone });
            await saved();
            await page.waitForTimeout(900);
            await settle();
            zoom(LOWER, 0.7);
            await say('Someone signed up late? Press “Add” to put them in the pool.');
            await show(page.locator('.obi-draft-pool-add'), 1.6);

            await say('When everyone agrees on the teams, press “Finalize draft”.', { step: 8, lead: 0.3 });
            zoom(MENU);
            await click(button('Finalize draft…'), { ready: 0.7, after: () => popup.waitFor() });
            zoom(MIDDLE, 0.7);
            await say('This can’t be undone, so take one last look before you confirm.');
            await click(popup.getByRole('button', { name: 'Finalize draft', exact: true }), { ready: 0.95, act: () => popup.getByRole('button', { name: 'Finalize draft', exact: true }).click(), after: () => page.locator('.obi-draft-phase:not(.is-live)').waitFor({ timeout: 30000 }) });
            zoom(BOARD, 0.6);
            wait(1.2);
            finish();
            await page.goto(SITE + '/teams?theme=none');
            await page.waitForLoadState('networkidle');
            zoom(FULL, 0);
            await settle(600);
            await say('That’s it. Your teams and players are now on the site.');
            wait(1.6);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
