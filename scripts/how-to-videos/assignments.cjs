/**
 * "How to staff your games", for commissioners and site admins. One week of games, on made-up people.
 *
 * Film it from a finished build of the site (vite build, then vite preview): the page shows extra test buttons
 * under `npm run dev`. The goalies' answers come from the emails the site sends, so those go to a small mail
 * catcher on this computer, never to a real mail service. HOWTO_REPLIES is the script that reads them and answers.
 */
const path = require('path');
const { film } = require('./recorder.cjs');
const { replies } = require(path.resolve(process.env.HOWTO_REPLIES || 'build/howto/replies.cjs'));

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/assignments');

const STEPS = ['', 'Pick a week', 'Pick the goalies', 'Fill the open spots', 'Email the goalies', 'Check the replies', 'Publish the week', 'Approve volunteers', 'Add other staff'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const PAGE = near(240, 118, 1200), WINDOW = near(280, 36, 880), WINDOW_END = near(280, 240, 880);
const WEEK = '14', SAYS_NO = 'Silas Birchfield';

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'casey.morgan@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to staff your games', small: 'For commissioners and site admins', note: 'Every team and person in this video is made up.',
            endBig: 'That’s Assignments', endSmall: 'Every game is covered',
            openSay: 'How to staff your games.', closeSay: 'That’s it. Every game is covered.'
        },
        run: async ({ page, settle, say, show, click, wait, scrollTo, scrollInside, zoom, FULL }) => {
            const menu = page.locator('.obi-side-item', { hasText: 'Assignments' }), week = page.locator('.obi-chip', { hasText: new RegExp(`^${WEEK}$`) });
            const rows = page.locator('.obi-asgn-row'), bar = page.locator('.gpb-wrap'), send = page.locator('.gpb-btn--send'), publish = page.locator('.obi-asgn-publish-btn');
            const goalie = (row, slot) => rows.nth(row).locator('.obi-asgn-select--goalie').nth(slot);
            const quiet = async () => { await page.waitForLoadState('networkidle'); await page.locator('.obi-asgn-row.is-saving').waitFor({ state: 'detached' }); };
            const pick = (list, name, options) => click(list, { ...options, act: () => list.selectOption({ label: name }), after: quiet });
            const open = async () => { await page.goto(SITE + '/admin?tab=assignments'); await rows.nth(3).waitFor(); await quiet(); };
            /** The row a goalie is in, and which of the two. */
            const find = async (name) => {
                const names = await page.locator('.obi-asgn-select--goalie').evaluateAll(all => all.map(e => e.selectedOptions[0].text));
                const at = names.findIndex(n => n.startsWith(name));   // a no also says "out that night"
                return [Math.floor(at / 2), at % 2];
            };

            await open();
            await settle();
            await say('“Assignments” is where you put goalies, referees and scorekeepers on games.');
            await show(menu, 1.6);

            await say('Start by picking a week. Each row is one game.', { step: 1, lead: 0.3 });
            await click(week, { ready: 0.45 });
            zoom(PAGE);
            await show(rows.first(), 1.2, { spot: [0.12, 0.3] });

            await say('Press “Generate Proposed Assignments”, and the site picks your goalies.', { step: 2, lead: 0.3 });
            await click(page.locator('.gpb-btn--generate'), { ready: 0.75, after: async () => { await send.waitFor(); await quiet(); } });
            await say('It shares the games evenly, and skips anyone who’s out that night.', { lead: 0.4 });
            await scrollTo(bar, 130);
            await show(goalie(0, 0), 1.2);
            await say('A dashed box is only a draft. Nobody has been emailed yet.', { lead: 0.2 });
            await show(goalie(0, 1), 1.8);

            await say('If a spot is still open, pick someone yourself, like a substitute.', { step: 3, lead: 0.3 });
            await scrollTo(rows.last(), 480);
            await pick(goalie(4, 0), 'Percival Ashdown', { ready: 0.55 });
            await pick(goalie(4, 1), 'Matilda Greenway', { ready: 0 });
            await say('The list won’t let you pick anyone who’s out that night.', { lead: 0.2 });
            await say('The team with the outline is lower in the standings, so it chooses its goalie.', { lead: 0.3 });
            await show(rows.last().locator('.obi-asgn-team-label').nth(1), 2.2);
            await say('To trade the two goalies, press “Swap Teams”.', { lead: 0.2 });
            await click(rows.last().locator('.obi-asgn-swap-btn'), { ready: 0.7, after: quiet });

            await say('When the week looks right, press “Send Confirmation Emails”.', { step: 4, lead: 0.2 });
            await scrollTo(bar, 200);
            await click(send, { ready: 0.85, after: async () => { await page.getByText(/^Sent \d+ confirmation/).waitFor(); await quiet(); } });
            await say('Each goalie gets a link to say yes or no.', { lead: 0.2 });
            await scrollTo(null);
            await show(page.locator('.obi-asgn-banner'), 1.6);
            await say('Full-time goalies who aren’t playing that week are told too.', { lead: 1.6 });

            await replies(SITE, { [SAYS_NO.replace(' ', '.').toLowerCase() + '@example.test']: 'decline' });
            await say('Check back in a day or so. Open the page again, and pick your week.', { step: 5, lead: 0.4 });
            zoom(FULL, 0.6);
            await open();
            await settle();
            await click(week, { ready: 0.7 });
            zoom(PAGE, 0.7);
            const [row, slot] = await find(SAYS_NO);
            await say('Green is a yes. Red is a no.', { lead: 0.2 });
            await scrollTo(rows.nth(row), 330);
            await show(goalie(row, slot), 1.4);
            await say('For a no, pick someone else, and send the emails again.', { lead: 0.2 });
            await pick(goalie(row, slot), 'Horatio Pembroke', { ready: 0.35 });
            await scrollTo(bar, 200);
            await click(send, { ready: 0.9, after: async () => { await page.getByText(/^Sent \d+ confirmation/).waitFor(); await quiet(); } });

            await replies(SITE);
            await say('Once they’ve all said yes, press the green “Publish” button.', { step: 6, lead: 0.4 });
            await open();
            await week.click();
            await settle();
            await click(publish, { ready: 0.8, after: () => page.locator('.cc-pp-person').first().waitFor() });
            zoom(WINDOW, 0.7);
            await say('Here’s everyone who gets the final email. At the bottom, press “Send”.', { lead: 1.8 });
            const go = page.locator('.cc-pp-go');
            zoom(WINDOW_END, 0.5);
            await scrollInside(page.locator('.cc-publish-preview'), go, 560);
            await click(go, { ready: 0.85, after: async () => { await page.locator('.cc-publish-preview').waitFor({ state: 'detached' }); await quiet(); } });
            zoom(PAGE, 0.6);
            await say('Now each game’s preview page shows its goalies.', { lead: 0.2 });
            await show(publish, 1.6);

            await say('When someone offers to help, their name is at the top. Press “Approve”.', { step: 7, lead: 0.3 });
            await click(page.getByRole('button', { name: 'Approve' }), { ready: 0.8, after: async () => { await page.getByText('We let them know by email').waitFor(); } });
            await say('The site emails them the good news, and adds them to the list.', { lead: 0.2 });
            await show(page.getByRole('status'), 1.6);

            await say('For referees and scorekeepers, just pick a name. It saves right away.', { step: 8, lead: 0.3 });
            await scrollTo(rows.first(), 260);
            const refs = rows.first().locator('.obi-asgn-col-refs select');
            await pick(refs.nth(0), 'Yolanda Harrowgate', { ready: 0.5 });
            await pick(refs.nth(1), 'Jacob Netherby', { ready: 0 });
            await pick(rows.first().locator('.obi-asgn-col-scorer select'), 'Tobias Fenwick', { ready: 0 });
            await say('They don’t get an email from this page, so tell them yourself.', { lead: 1.6 });
            await say('To ask them by email first, use the “Coordinator Console”.', { lead: 0.2 });
            await scrollTo(null);
            await show(page.locator('.obi-asgn-placeholder-note a[href="/coordinator"]'), 1.8);
            wait(1.2);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
