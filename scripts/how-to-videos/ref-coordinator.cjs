/**
 * "How to schedule referees and scorekeepers", for their coordinators. One week of games, on made-up people.
 *
 * Film it from a finished build of the site: the page shows extra test buttons under `npm run dev`. The answers
 * come from the emails the site sends, so those go to a small mail catcher on this computer, never to a real mail
 * service. HOWTO_REPLIES is the script that reads them and answers.
 */
const path = require('path');
const { film } = require('./recorder.cjs');
const { replies } = require(path.resolve(process.env.HOWTO_REPLIES || 'build/howto/replies.cjs'));

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/ref-coordinator');

const STEPS = ['', 'Open the console', 'Confirm sign-ups', 'Fill open spots', 'Check the replies', 'Publish the week', 'Make a change', 'Scorekeepers', 'Choose your emails'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const BOARD = near(110, 76, 1216), WINDOW = near(280, 36, 880), WINDOW_END = near(280, 240, 880);
const CORNER = near(800, 0, 640), TABS = near(110, 130, 900), EMAILS = near(300, 60, 840);
const WEEK = '14', SAYS_NO = 'Jacob Netherby', NO_ANSWER = 'Yolanda Harrowgate';

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'oliver.greystoke106@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to schedule refs and scorekeepers', small: 'For referee and scorekeeper coordinators', note: 'Every team and person in this video is made up.',
            endBig: 'That’s the crew', endSmall: 'Every game is covered',
            openSay: 'How to schedule referees and scorekeepers.', closeSay: 'That’s it. Every game is covered.'
        },
        run: async ({ page, finish, settle, say, show, click, wait, scrollTo, scrollInside, zoom, FULL }) => {
            const week = page.locator('.cc-week-chip', { hasText: new RegExp(`^Week ${WEEK}`) }), cards = page.locator('.cc-game-card'), rows = page.locator('.cc-slot-row');
            const publish = page.locator('.cc-publish-btn'), tab = name => page.locator('.cc-role-tab', { hasText: name });
            const button = (row, name) => row.getByRole('button', { name, exact: true });
            const quiet = () => page.waitForLoadState('networkidle');
            const open = async () => { await page.goto(SITE + '/coordinator'); await cards.first().waitFor(); await quiet(); };
            /** Give a sign-up the game. */
            const confirm = (row, ready) => click(button(row, 'Confirm'), { ready, after: async () => { await button(row, 'Confirm').waitFor({ state: 'detached' }); await quiet(); } });
            const spot = (game, n) => cards.nth(game - 1).locator('.cc-slot-row').nth(n - 1);
            const again = async () => { await open(); await week.click(); await quiet(); await settle(); };
            /** Pick somebody from the list that opens under a spot. */
            const pick = async (row, label, name, { ready = 0.4, look } = {}) => {
                await click(button(row, label), { ready, after: () => page.locator('.cc-picker').waitFor() });
                if (look) await look();
                await click(page.locator('.cc-picker').locator('button', { hasText: name }).first(), { ready: 0, after: async () => { await row.getByText(name).waitFor(); await page.locator('.cc-picker').waitFor({ state: 'detached' }); await quiet(); } });
            };

            await page.goto(SITE + '/dashboard?theme=none');
            await page.locator('.dash-subnav-link').first().waitFor();
            await quiet();
            await settle();
            await say('As a coordinator, you make sure every game has its referees and scorekeeper.', { lead: 1.4 });
            await say('Press “Coordinator”, next to your name.', { step: 1, lead: 0.3 });
            zoom(CORNER, 0.7);
            await click(page.locator('.obi-pill-link', { hasText: 'Coordinator' }), { ready: 0.7, after: async () => { await cards.first().waitFor(); await quiet(); } });
            zoom(FULL, 0.6);
            await say('You get a tab for each job you have. A number means someone needs you.', { lead: 0.4 });
            zoom(TABS, 0.7);
            for (const name of ['Referee', 'Scorekeeper']) await show(tab(name), 1, { hover: false });
            await say('Pick the week you want to work on.', { lead: 0.2 });
            await scrollTo(page.locator('.cc-week-bar'), 190);
            zoom(BOARD, 0.5);
            await click(week, { ready: 0.6, after: quiet });

            await say('Some refs sign up on their own. Press “Confirm” to give them the game.', { step: 2, lead: 0.3 });
            await scrollTo(cards.first(), 190);
            await confirm(spot(1, 1), 0.85);
            await say('They get an email that says they’re confirmed.', { lead: 0.2 });
            await show(spot(1, 1).locator('.cc-status-chip'), 1.4, { hover: false });

            await say('For an open spot, press “Assign”.', { step: 3, lead: 0.3 });
            await pick(spot(1, 2), 'Assign', SAYS_NO, { ready: 0.7, look: async () => {
                await say('The list shows who’s playing in that game. Anyone who’s away is grayed out.', { lead: 0.3 });
                await show(page.locator('.cc-picker .cc-candidate-btn.is-conflict').first(), 1.4, { hover: false });
                await show(page.locator('.cc-picker .cc-candidate-btn[disabled]').first(), 1.4, { hover: false });
                await say('Press a name, and that person gets an email right away.', { lead: 0.2 });
            } });
            await show(spot(1, 2).locator('.cc-status-chip'), 1.2, { hover: false });
            await say('Do the same for the rest of the week.', { lead: 0.2 });
            await scrollTo(cards.nth(2), 190);
            await confirm(spot(3, 1), 0.5);
            await pick(spot(3, 2), 'Assign', NO_ANSWER, { ready: 0.2 });
            await say('To see who’s already at each rink, press “By Rink”.', { lead: 0.3 });
            await scrollTo(page.locator('.cc-view-toggle'), 200);
            await click(page.locator('.cc-view-toggle button', { hasText: 'By Rink' }), { ready: 0.8, after: () => page.locator('.cc-rink-groups').waitFor() });
            wait(1.6);

            await replies(SITE, { 'jacob.netherby75@example.test': 'decline', 'yolanda.harrowgate68@example.test': 'wait' });
            await say('Check back in a day or so. This ref said no, so press “Reassign”.', { step: 4, lead: 0.4 });
            await again();
            await scrollTo(cards.first(), 190);
            await pick(spot(1, 2), 'Reassign', 'Felicia Netherby', { ready: 0.85 });
            await say('This one hasn’t answered yet. Press “Re-send” to email them again.', { lead: 0.3 });
            await scrollTo(cards.nth(2), 190);
            await show(spot(3, 2).locator('.cc-status-chip'), 1.1, { hover: false });
            await click(button(spot(3, 2), 'Re-send'), { ready: 0.7, after: async () => { await quiet(); await button(spot(3, 2), 'Re-send').waitFor(); } });
            wait(0.8);

            await replies(SITE);
            await say('Once they’ve all said yes, press the green “Publish” button.', { step: 5, lead: 0.4 });
            await again();
            await scrollTo(publish, 200);
            await click(publish, { ready: 0.8, after: () => page.locator('.cc-pp-person').first().waitFor() });
            zoom(WINDOW, 0.7);
            await say('Here’s everyone who gets the final email. At the bottom, press “Send”.', { lead: 1.8 });
            const go = page.locator('.cc-pp-go');
            zoom(WINDOW_END, 0.5);
            await scrollInside(page.locator('.cc-publish-preview'), go, 560);
            await click(go, { ready: 0.85, after: async () => { await page.locator('.cc-publish-preview').waitFor({ state: 'detached' }); await quiet(); } });
            zoom(BOARD, 0.6);
            await say('Now their names show on the site.', { lead: 0.2 });
            await show(page.locator('.cc-week-scope-note'), 1.2, { hover: false });

            await say('Can someone not make it after all? Press “Remove”.', { step: 6, lead: 0.3 });
            await scrollTo(cards.nth(4), 190);
            await click(button(spot(5, 2), 'Remove'), { ready: 0.7, after: () => page.locator('.cc-remove-confirm').waitFor() });
            await say('They get an email, and their name comes off the site.', { lead: 0.2 });
            await click(page.locator('.cc-remove-go'), { ready: 0.8, after: async () => { await page.locator('.cc-remove-confirm').waitFor({ state: 'detached' }); await quiet(); } });
            await say('Then fill the spot, and publish again once they say yes.', { lead: 0.2 });
            await pick(spot(5, 2), 'Assign', 'Elizabeth Underhill', { ready: 0.3 });

            await say('The Scorekeeper tab works the same way, with one spot in each game.', { step: 7, lead: 0.3 });
            await click(tab('Scorekeeper'), { ready: 0.3, after: async () => { await cards.first().waitFor(); await quiet(); } });
            await week.click();
            await quiet();
            await scrollTo(cards.first(), 190);
            await settle();
            await confirm(spot(1, 1), 0.7);
            wait(0.8);

            await say('To choose which emails you get, press “Notifications”.', { step: 8, lead: 0.3 });
            await scrollTo(null);
            zoom(FULL, 0.6);
            await click(page.locator('.cc-notify-open'), { ready: 0.7, after: async () => { await page.locator('.cc-notify-switch').first().waitFor(); await settle(300); } });
            zoom(EMAILS, 0.7);
            await say('You always hear about it when someone drops out.', { lead: 1.8 });
            wait(1);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
