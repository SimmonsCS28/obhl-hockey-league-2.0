/** "How to use your GM dashboard", for GMs. A team in the middle of its season, on made-up players. */
const path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/gm-dashboard');

const STEPS = ['', 'Find your tools', 'Name your team', 'Set jersey numbers', 'Rate your players', 'Save your changes', 'Email your team', 'Sort your stats', 'Look at the goalies', 'Preview a game'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const TOP = near(90, 60, 900), NAME = near(110, 84, 720), LEFT = near(110, 200, 760), WIDE = near(110, 84, 1220);

/** The last picture shows the same page on a phone: a phone-sized frame around the real page. */
const phoneWith = (link) => `<!doctype html><style>
    body { margin: 0; height: 711px; display: grid; place-items: center; background: radial-gradient(circle at 50% 40%, #1d2736, #090c12 70%); }
    div { padding: 9px; border-radius: 34px; background: #05070a; box-shadow: 0 0 0 2px #3a4453, 0 24px 60px rgba(0, 0, 0, .6); }
    iframe { display: block; width: 390px; height: 668px; border: 0; border-radius: 26px; background: #0b0e14; }
</style><div><iframe src="${link}"></iframe></div>`;

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernameOrEmail: 'demo.gm', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !process.argv.includes('--silent'), steps: STEPS, scale: 2.5, session: await login.json(),
        title: {
            big: 'How to use your GM dashboard', small: 'For GMs', note: 'Every player in this video is made up.',
            endBig: 'That’s your GM dashboard', endSmall: 'Have a great season',
            openSay: 'How to use your GM dashboard.', closeSay: 'That’s your GM dashboard. Have a great season.'
        },
        run: async ({ page, finish, wait, settle, say, show, click, type, scrollTo, scrollInside, zoom, FULL }) => {
            const button = (name) => page.getByRole('button', { name, exact: true });
            const row = (name) => page.locator('.gm-roster-row', { hasText: name });
            const heading = (name) => page.locator('.gm-roster-head .gm-col', { hasText: name });
            // The real clipboard belongs to whoever is using this computer.
            await page.addInitScript(() => { navigator.clipboard.writeText = async () => {}; });

            await page.goto(SITE + '/dashboard?theme=none');
            await page.locator('.gm-roster-row').first().waitFor();
            await page.waitForLoadState('networkidle');
            await settle();
            await say('Once your league’s draft is final, you get extra tools on your dashboard.');
            await say('That’s the page you land on when you sign in.');
            await show(page.locator('.dash-avatar'), 1.2, { hover: false });

            await say('Two parts are just for GMs: “Team Management” and “Goalie Stats”.', { step: 1, lead: 0.3 });
            zoom(TOP);
            await show(page.locator('.dash-subnav-link', { hasText: 'Goalie Stats' }), 0.9);
            await click(page.locator('.dash-subnav-link', { hasText: 'Team Management' }), { ready: 0.9, ms: 900 });

            await say('To rename your team, press “Rename”, type the new name, and save.', { step: 2, lead: 0.2 });
            zoom(NAME);
            await click(page.locator('.obi-gmname-field'), { spot: [0.8, 0.5], after: () => page.locator('.obi-gmname-input').waitFor() });
            await type('Red Foxes', { every: 0.09 });
            await click(page.locator('.obi-gmname-save'), { ready: 0.8, after: () => page.locator('.obi-gmname-saved', { hasText: 'Saved' }).waitFor() });
            await say('The new name shows everywhere on the site. Two teams can’t share a name.');
            await show(page.locator('.obi-gmname-field'), 1.4, { hover: false });

            await say('To change a jersey number, click its box and type a number from 1 to 99.', { step: 3, lead: 0.3 });
            zoom(LEFT);
            await click(row('Zachary Yarborough').locator('.gm-jersey-input'), { ready: 0.5 });
            await type('27', { every: 0.2 });
            await say('Use the plus and minus buttons to rate your players. 10 is the best.', { step: 4, lead: 0.3 });
            zoom(WIDE);
            await click(row('Daniel Silverdale').getByLabel('Increase skill'), { ready: 0.4 });
            await say('A 9 or 10 means a two-goal limit. Ratings also carry into the next draft.');
            await click(row('Walter Ashdown').getByLabel('Increase skill'), { ready: 0.35 });

            await say('Numbers and ratings aren’t saved until you press “Save Changes”.', { step: 5, lead: 0.3 });
            await click(page.locator('.gm-save-btn'), { ready: 0.95, after: () => page.locator('.gm-msg-success').waitFor() });
            await say('Need to reach everyone? Press “Copy Emails”, then paste them into an email.', { step: 6 });
            await click(page.locator('.gm-copy-btn'), { ready: 0.5, after: () => page.locator('.gm-copy-btn.is-copied').waitFor() });
            await page.locator('.gm-msg-success').waitFor({ state: 'detached' });
            await page.locator('.gm-copy-btn:not(.is-copied)').waitFor();
            await settle();

            await say('Click a heading to sort your team, like “P” for points. Click again to flip it.', { step: 7, lead: 0.2 });
            const points = page.locator('.gm-roster-head [title="Points"]');
            await click(points, { ready: 0.55 });
            await click(points, { ready: 0.9 });
            await say('Goals, assists and penalty minutes come from the scoresheets.');
            await show(heading('PIM'), 1, { hover: false });

            await say('“Goalie Stats” has each goalie’s goals-against average, rating and recent results.', { step: 8, lead: 0.2 });
            await scrollTo(page.locator('#goalie-stats'), 84);
            await show(page.locator('#goalie-stats .gp-card').first(), 1.4, { hover: false });
            await say('Click a goalie for more. Only the Goalie Coordinator can change a rating.');
            await click(page.locator('#goalie-stats .gp-card').first(), { ready: 0.4, after: () => page.getByText('Career by season').waitFor() });

            // Start the last part on a freshly loaded page, between two pictures.
            finish();
            await page.reload();
            await page.locator('.gm-roster-row').first().waitFor();
            await page.waitForLoadState('networkidle');
            await page.evaluate(() => { document.querySelector('#my-week').scrollIntoView({ block: 'start', behavior: 'instant' }); });
            await settle();
            await say('Before a game, go back to the top and press “View Preview”.', { step: 9, lead: 0.3 });
            await click(button('View Preview'), { ready: 0.9, act: async () => { finish(); await button('View Preview').click(); }, after: async () => { await page.getByText('Away Roster').waitFor(); await page.waitForLoadState('networkidle'); } });
            zoom(near(180, 84, 1080), 0);
            await say('You’ll see both teams’ goalies and rosters.');
            await scrollTo(page.getByText('Previous Game'), 100);
            await show(page.locator('.obi-gd-goalie').nth(1), 0.9, { hover: false, ring: false });
            await scrollTo(page.getByText('Away Roster'), 130);
            await say('“2GL” marks a player with a two-goal limit.');
            zoom(near(690, 100, 600), 0.7);
            await show(page.locator('.obi-mini-2gl').nth(3), 1.6, { hover: false });

            await page.route('**/howto-phone', r => r.fulfill({ contentType: 'text/html', body: phoneWith('/dashboard?theme=none') }));
            finish();
            await page.goto(SITE + '/howto-phone');
            const phone = page.frameLocator('iframe');
            await phone.locator('.gm-roster-row').first().waitFor();
            await page.waitForTimeout(1200);
            const screen = { evaluate: (f, a) => phone.locator('html').evaluate(f, a), boundingBox: () => page.locator('iframe').boundingBox() };
            zoom(near(370, 4, 700), 0);
            await settle();
            await say('And it all works on your phone, too.');
            await scrollInside(screen, phone.locator('#team'), 40);
            wait(0.5);
            await scrollInside(screen, phone.locator('.gm-roster'), 110);
            wait(1.4);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
