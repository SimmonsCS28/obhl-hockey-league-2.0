/**
 * "How to schedule your goalies", for goalie coordinators. One week of games, on made-up people.
 *
 * Film it from a finished build of the site: the page shows extra test buttons under `npm run dev`. The goalies' answers
 * come from the emails the site sends, so those go to a small mail catcher on this computer, never to a real mail
 * service. HOWTO_REPLIES is the script that reads them and answers.
 */
const path = require('path');
const { film } = require('./recorder.cjs');
const { replies } = require(path.resolve(process.env.HOWTO_REPLIES || 'build/howto/replies.cjs'));

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/goalie-coordinator');

const STEPS = ['', 'Open the console', 'Pick the goalies', 'Make changes', 'Email the goalies', 'Check the replies', 'Publish the week', 'Rate your goalies', 'Choose your emails'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const BOARD = near(110, 110, 1216), WINDOW = near(280, 36, 880), WINDOW_END = near(280, 240, 880);
const CORNER = near(800, 0, 640), RATING = near(690, 180, 740), EMAILS = near(300, 60, 840);
const WEEK = '14', SAYS_NO = 'Silas Birchfield';

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'bridget.brackley11@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to schedule your goalies', small: 'For goalie coordinators', note: 'Every team and person in this video is made up.',
            endBig: 'That’s the goalies', endSmall: 'Every net is covered',
            openSay: 'How to schedule your goalies.', closeSay: 'That’s it. Every net is covered.'
        },
        run: async ({ page, finish, settle, say, show, click, wait, scrollTo, scrollInside, zoom, FULL }) => {
            const week = page.locator('.cc-week-chip', { hasText: new RegExp(`^Week ${WEEK}`) }), cards = page.locator('.cc-game-card'), rows = page.locator('.cc-slot-row');
            const bar = page.locator('.gpb-wrap'), send = page.locator('.gpb-btn--send'), publish = page.locator('.cc-publish-btn');
            const button = (row, name) => row.getByRole('button', { name, exact: true });
            const quiet = () => page.waitForLoadState('networkidle');
            const open = async () => { await page.goto(SITE + '/coordinator'); await cards.first().waitFor(); await quiet(); };
            const sent = async () => { await page.getByText(/^Sent \d+ confirmation/).waitFor(); await quiet(); };
            /** The list that opens under a spot. `sub` is somebody who only fills in now and then. */
            const pick = async (row, label, name, { sub, ready = 0.4 } = {}) => {
                await click(button(row, label), { ready, after: () => page.locator('.cc-picker').waitFor() });
                if (sub) await click(page.locator('.cc-picker').getByRole('button', { name: /substitute/i }), { ready: 0 });
                await click(page.locator('.cc-picker').locator('button', { hasText: name }).first(), { ready: 0, after: async () => { await row.getByText(name).waitFor(); await page.locator('.cc-picker').waitFor({ state: 'detached' }); await quiet(); } });
            };

            await page.goto(SITE + '/dashboard?theme=none');
            await page.locator('.dash-subnav-link').first().waitFor();
            await quiet();
            await settle();
            await say('As the goalie coordinator, you pick who’s in net for every game.', { lead: 1.4 });
            await say('Press “Coordinator”, next to your name.', { step: 1, lead: 0.3 });
            zoom(CORNER, 0.7);
            await click(page.locator('.obi-pill-link', { hasText: 'Coordinator' }), { ready: 0.7, after: async () => { await cards.first().waitFor(); await quiet(); } });
            zoom(FULL, 0.6);
            await say('It opens on the next week of games. Press another week to plan ahead.', { lead: 0.4 });
            await scrollTo(page.locator('.cc-week-bar'), 190);
            zoom(BOARD, 0.7);
            await click(week, { ready: 0.7, after: quiet });
            await say('Goalies mark the nights they can’t play. You see them here.', { lead: 0.2 });
            await show(page.locator('.cc-goalie-pool-list'), 1.6, { hover: false });

            await say('Press “Generate Proposed Assignments”, and the site picks your goalies.', { step: 2, lead: 0.3 });
            await scrollTo(bar, 190);
            zoom(BOARD);
            await click(page.locator('.gpb-btn--generate'), { ready: 0.8, after: async () => { await send.waitFor(); await quiet(); } });
            await say('It keeps games even, shares out the late ones, and skips anyone who’s out.', { lead: 2.2 });
            await say('These are only drafts. Nobody has been emailed.', { lead: 0.2 });
            await scrollTo(cards.first(), 190);
            await show(rows.first().locator('.cc-slot-meta'), 1.4, { hover: false });

            await say('If a spot is still open, press “Assign” and pick someone, like a substitute.', { step: 3, lead: 0.3 });
            const last = cards.last(), [home, away] = [0, 1].map(i => last.locator('.cc-slot-row').nth(i));
            await scrollTo(last, 190);
            await pick(home, 'Assign', 'Percival Ashdown', { sub: true, ready: 0.5 });
            await say('Anyone who’s out that night is grayed out.', { lead: 0.2 });
            await pick(away, 'Assign', 'Matilda Greenway', { sub: true, ready: 0.3 });
            await say('The team with the outline gets to choose its goalie.', { lead: 0.2 });
            await show(last.locator('.cc-slot-team-pill').nth(1), 1.6, { hover: false });
            await say('To trade the two goalies, press “Swap Goalies”.', { lead: 0.2 });
            await click(button(last, '⇆ Swap Goalies'), { ready: 0.7, after: quiet });
            wait(1.2);

            await say('When the week looks right, press “Send Confirmation Emails”.', { step: 4, lead: 0.3 });
            await scrollTo(bar, 200);
            await click(send, { ready: 0.85, after: sent });
            await say('Each goalie gets a link to say yes or no. It works for seven days.', { lead: 0.2 });
            await scrollTo(cards.first(), 190);
            await show(rows.first().locator('.cc-status-chip'), 1.4, { hover: false });

            await replies(SITE, { [SAYS_NO.replace(' ', '.').toLowerCase() + '@example.test']: 'decline' });
            await say('Check back in a day or so. A number on your tab means someone needs you.', { step: 5, lead: 0.4 });
            zoom(FULL, 0.6);
            await open();
            await week.click();
            await quiet();
            await settle();
            await show(page.locator('.cc-tab-badge'), 1.6, { hover: false });
            const no = page.locator('.cc-slot-row', { hasText: SAYS_NO });
            await say('Green is a yes. This one said no, so press “Reassign” and pick someone else.', { lead: 0.2 });
            await scrollTo(no, 330);
            zoom(BOARD, 0.6);
            await show(no.locator('.cc-status-chip'), 1, { hover: false });
            const spot = rows.nth(await rows.evaluateAll((all, name) => all.findIndex(e => e.textContent.includes(name)), SAYS_NO));
            await pick(spot, 'Reassign', 'Horatio Pembroke', { sub: true, ready: 0.7 });
            await say('Then press “Send Confirmation”, so they get an email too.', { lead: 0.2 });
            await click(button(spot, 'Send Confirmation'), { ready: 0.75, after: quiet });

            await replies(SITE);
            await say('Once they’ve all said yes, press the green “Publish” button.', { step: 6, lead: 0.4 });
            await open();
            await week.click();
            await quiet();
            await scrollTo(publish, 200);
            await settle();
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
            await say('If one drops out later, fill the spot and publish again.', { lead: 0.2 });

            await say('To rate your goalies, press “Goalie Management”, then a goalie.', { step: 7, lead: 0.3 });
            await scrollTo(null);
            zoom(FULL, 0.6);
            await click(page.locator('.cc-nav-link', { hasText: 'Goalie Management' }), { ready: 0.55, after: async () => { await page.locator('.gp-card').first().waitFor(); await quiet(); } });
            const goalie = page.locator('.gp-card', { hasText: 'Ambrose Larkspur' });
            await scrollTo(goalie, 360);
            await click(goalie, { ready: 0.9, after: async () => { await page.locator('.gp-stepper').waitFor(); await quiet(); } });
            zoom(RATING, 0.7);
            await say('Use the plus and minus. It saves right away, and GMs can see it.', { lead: 0.2 });
            await click(page.locator('.gp-stepper button').last(), { ready: 0.3, after: quiet });
            await show(page.locator('.gp-rating-tile'), 1.2, { hover: false });
            await say('The site uses your ratings to keep the games even.', { lead: 1.6 });

            await say('To choose which emails you get, press “Notifications”.', { step: 8, lead: 0.3 });
            zoom(FULL, 0.6);
            await scrollTo(null);
            await click(page.locator('.cc-notify-open'), { ready: 0.7, after: async () => { await page.locator('.cc-notify-switch').first().waitFor(); await settle(300); } });
            zoom(EMAILS, 0.7);
            await say('You always hear about it when someone drops out.', { lead: 1.8 });
            wait(1);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
