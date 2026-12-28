/** "How to set up your draft", for league commissioners. Films the seven setup steps on made-up players. */
const path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv[2] || 'build/howto/rec/draft-setup');
const FILE = path.resolve(process.argv[3] || 'build/howto/CustomRegistrationReport.csv');

const STEPS = ['', 'League and season', 'Teams', 'Registration', 'Check players', 'GMs', 'Buddies', 'Create the board'];
// The setup panel without the menu and the top bar, so its text is easy to read.
const PANEL = { x: 262, y: 134, w: 1168, h: 1168 * 948 / 1920 };

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernameOrEmail: 'demo.commissioner', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !process.argv.includes('--silent'), steps: STEPS, session: await login.json(),
        title: {
            big: 'How to set up your draft', small: 'For league commissioners', note: 'Every player in this video is made up.',
            endBig: 'Your board is ready', endSmall: 'Open it any time from Admin, Draft Tool',
            openSay: 'How to set up your draft. For league commissioners.', closeSay: 'Your board is ready. You can open it any time, from Admin, Draft Tool.'
        },
        run: async ({ page, wait, snap, settle, say, show, click, type, scrollTo, zoom, dropFile, FULL }) => {
            const button = (name, exact = true) => page.getByRole('button', { name, exact });
            const heading = (name) => page.getByRole('heading', { name });
            const next = (ready) => click(page.locator('.is-next'), { ready: 1, after: () => ready.waitFor() });
            const saved = () => page.getByText('All changes saved').waitFor();

            await page.goto(SITE + '/admin?theme=none');
            await page.waitForLoadState('networkidle');
            await settle();
            await say('You’ll need the registration report from DaySmart. CSV and Excel files both work.');
            await say('Open the Admin page and choose “Draft Tool”.');
            await click(page.locator('.obi-side-item', { hasText: 'Draft Tool' }), { after: () => button('Add a season').waitFor() });

            await say('First, add the season you’re drafting.', { step: 1 });
            zoom(PANEL);
            await click(button('Add a season'), { after: () => page.getByPlaceholder('Winter 2027').waitFor() });
            await say('Type the time of year. The season name fills itself in.');
            await click(page.getByPlaceholder('Winter 2027'));
            await type('Winter 2027');
            await say('Then add the first and last day, and press “Add it”.', { lead: 0.6 });
            const dates = page.locator('input[type=date]');
            await click(dates.nth(0), { spot: [0.09, 0.5] });
            await type('01082027', { every: 0.09 });
            await click(dates.nth(1), { spot: [0.09, 0.5] });
            await type('04012027', { every: 0.09 });
            await click(button('Add it'), { after: () => page.locator('.obi-setup-choice[aria-pressed=true]').waitFor() });
            await say('Your new season is picked. The Next button is always at the bottom right.');
            await next(heading('How many teams?'));

            await say('You start with as many teams as last season. Use minus or plus to change that.', { step: 2 });
            await show(page.locator('.obi-setup-stepper'), 2);
            await say('Team names and jersey colors are only a start. You can change them later.');
            const name = page.getByLabel('Name of team 1', { exact: true });
            await click(name, { act: () => name.click({ clickCount: 3 }) });
            await type('Ice Owls');
            await next(heading('Add the registration file'));

            await say('Drop in the DaySmart file just as it downloaded. You don’t need to clean it up.', { step: 3 });
            await dropFile(page.locator('.obi-setup-drop'), FILE, path.basename(FILE), () => page.locator('.obi-setup-receipt').waitFor());
            await say('Ratings from last season are filled in, and referees are marked for you.');
            await scrollTo(page.locator('.obi-setup-total'), 230);
            await show(page.locator('.obi-setup-receipt'), 2, { hover: false });
            await say('If more people sign up later, add a newer file here. Your answers are kept.');
            await show(button('Use a newer file'), 1.6);
            await next(heading('Check the players'));

            await saved(); await snap();
            await say('Some players have no rating yet. Rate the ones you know, from 1 to 10.', { step: 4 });
            const rows = page.locator('.obi-setup-rate');
            await scrollTo(rows.first(), 330);
            await click(rows.nth(0).locator('label').nth(5));
            await click(rows.nth(1).locator('label').nth(3));
            await say('The rest can wait. You can rate them on the board later.');
            await show(page.locator('.obi-setup-say strong'), 1.4, { hover: false });
            await scrollTo(null);
            await saved(); await snap();
            await say('Everything saves by itself from here on, so you can stop and come back.');
            await show(page.locator('.obi-setup-saved'), 1.8, { hover: false });
            await next(page.locator('.obi-setup-gms li').first());

            await saved(); await snap();
            await say('GMs from last season are already here if they signed up again.', { step: 5 });
            await scrollTo(page.locator('.obi-setup-gms li').first(), 250);
            wait(0.6);
            await say('Someone missing? Add last season’s GM anyway, or type another player’s name.');
            const add = page.locator('.obi-setup-offer button').first();
            await scrollTo(page.locator('.obi-setup-add'), 330);
            await show(page.getByPlaceholder('Type a name'), 0.9);
            await click(add);
            await say('Press “Draw teams now”, and every GM gets a team at random.');
            await scrollTo(null);
            await click(button('Draw teams now'));
            await scrollTo(page.locator('.obi-setup-gms li').first(), 270);
            await say('To change one, pick a different team in that GM’s row.');
            await show(page.locator('.obi-setup-gms select').first(), 1.4);
            await next(heading('Match the buddy requests'));

            await saved(); await snap();
            await say('Players type a friend’s name when they sign up. Check who each one meant.', { step: 6 });
            const links = page.locator('.obi-setup-links li');
            await scrollTo(links.first(), 260);
            wait(1);
            await say('The name they typed is on the left. The person who signed up is on the right.');
            await show(links.nth(1), 2.2, { hover: false });
            await say('Press No if one is wrong. If the rest look right, press “Yes to all”.');
            await scrollTo(button(/^Yes to all/, false), 250);
            await click(button(/^Yes to all/, false));
            await say('Sometimes two people have the same name. Pick the one they meant.');
            const which = page.locator('.obi-setup-which').first();
            await scrollTo(which, 280);
            await click(which.locator('.obi-setup-choice').first());
            await next(heading(/Ready when you are|Everything is settled/));

            await saved(); await snap();
            await say('One last look. Nobody gets a message when you create the board.', { step: 7 });
            await show(page.locator('.obi-setup-later'), 1.2, { hover: false });
            await click(page.locator('.is-next'), { ready: 1, after: async () => { await page.locator('.obi-setup').waitFor({ state: 'detached' }); await page.waitForTimeout(900); } });
            await say('That’s it. Each GM is on their team, and everyone else is in the player pool.');
            wait(3);
            await say('It’s saved under “Draft Tool”, ready for draft night.');
            zoom(FULL);
            wait(1.6);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
