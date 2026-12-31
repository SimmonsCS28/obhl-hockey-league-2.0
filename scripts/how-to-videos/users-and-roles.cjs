/** "How to manage people and roles", for site admins. A league in the middle of its season, on made-up people. */
const path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/users-and-roles');

const STEPS = ['', 'Find someone', 'Add a person', 'Give a league role', 'Make a commissioner', 'Players and GMs', 'Reset a password', 'Turn off an account'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const LIST = near(240, 118, 1200), WINDOW_TOP = near(200, 40, 1040), WINDOW = near(200, 96, 1040), WINDOW_LOW = near(200, 186, 1040);
const NEW = { first: 'Nell', last: 'Ashby', email: 'nell.ashby@example.test', password: 'Blue-Skates-41' };

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'alexandra.penhallow@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to manage people and roles', small: 'For site admins', note: 'Every person in this video is made up.',
            endBig: 'That’s Users & Roles', endSmall: 'Everyone has the right access',
            openSay: 'How to manage people and roles.', closeSay: 'That’s it. Now everyone has the right access.'
        },
        run: async ({ page, settle, say, show, click, wait, type, scrollInside, zoom, FULL }) => {
            page.on('dialog', d => d.accept());
            const search = page.locator('#user-search'), rows = page.locator('.users-table tbody tr'), overlay = page.locator('.um-overlay');
            const league = (code, role) => page.getByRole('group', { name: `${code} League roles` }).getByRole('checkbox', { name: role, exact: true });
            /** Types over what is in the search box, then waits for the one person it finds. */
            const find = async (text, found) => {
                await click(search, { ready: 0.45, act: () => search.selectText().catch(() => search.focus()) });
                await type(text, { every: 0.09 });
                await found.waitFor();
                await settle();
            };
            const edit = async (options) => click(rows.first().getByRole('button', { name: 'Edit' }), { ...options, after: async () => { await page.locator('.um-league-roles').nth(3).waitFor(); await page.waitForLoadState('networkidle'); } });
            const saved = async () => { await overlay.waitFor({ state: 'detached' }); await page.waitForLoadState('networkidle'); };

            await page.goto(SITE + '/admin?tab=users');
            await rows.nth(3).waitFor();
            await page.waitForLoadState('networkidle');
            await page.locator('.obi-side-item', { hasText: 'Users & Roles' }).evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await settle();
            await say('Everyone who can sign in to the site is in “Users & Roles”.');
            await show(page.locator('.obi-side-item', { hasText: 'Users & Roles' }), 1.4);

            await say('To find someone, type part of their name or email.', { step: 1, lead: 0.3 });
            zoom(LIST);
            await find('sparrow', rows.filter({ hasText: 'Gil' }));
            await say('Press “Edit” to change their details, their roles or their password.');
            await show(rows.first().getByRole('button', { name: 'Edit' }), 1.4);

            await say('Before you add someone new, search for them. They may already be here.', { step: 2, lead: 0.3 });
            await find(NEW.last.toLowerCase(), page.locator('.no-users'));
            await say('If they aren’t, press “Add User”.', { lead: 0.2 });
            zoom(FULL, 0.6);
            await click(page.locator('.btn-create-user'), { after: () => page.locator('#um-handle').waitFor() });
            zoom(WINDOW_TOP);
            await say('Their email makes a good username. It’s easy to remember.', { lead: 0.2 });
            await click(page.locator('#um-handle'), { ready: 0 });
            await type(NEW.email, { every: 0.04 });
            await click(page.locator('#um-firstName'), { ready: 0 });
            await type(NEW.first, { every: 0.05 });
            await click(page.locator('#um-lastName'), { ready: 0 });
            await type(NEW.last, { every: 0.05 });
            await click(page.locator('#um-email'), { ready: 0 });
            await type(NEW.email, { every: 0.03 });
            await say('Type a first password. You’ll need to send it to them yourself.', { lead: 0.2 });
            zoom(WINDOW_LOW, 0.5);
            await click(page.locator('#um-password'), { ready: 0.2 });
            await type(NEW.password, { every: 0.07 });
            await scrollInside(overlay, page.locator('.um-btn-save'), 600);
            await click(page.locator('.um-btn-save'), { ready: 0.9, after: async () => { await saved(); await rows.filter({ hasText: NEW.last }).waitFor(); } });

            zoom(LIST, 0.6);
            await say('Now give them their job. Press “Edit”, and find their league.', { step: 3, lead: 0.2 });
            await edit({ ready: 0.5 });
            zoom(WINDOW, 0.7);
            await scrollInside(overlay, page.getByRole('group', { name: 'D League roles' }), 300);
            await say('Check the role, like “Scorekeeper”. It stays from season to season.', { lead: 0.2 });
            await click(league('D', 'Scorekeeper'), { ready: 0.45 });
            await say('Nothing changes until you press “Save Changes”.', { lead: 0.2 });
            zoom(WINDOW_LOW, 0.5);
            await scrollInside(overlay, page.locator('.um-btn-save'), 600);
            await click(page.locator('.um-btn-save'), { ready: 0.9, after: saved });

            zoom(LIST, 0.6);
            await say('A commissioner has “League admin” checked in the league they run.', { step: 4, lead: 0.2 });
            await find('casey', rows.filter({ hasText: 'Casey' }));
            await edit({ ready: 0 });
            zoom(WINDOW, 0.7);
            await scrollInside(overlay, page.getByRole('group', { name: 'D League roles' }), 300);
            await show(league('D', 'League admin (commissioner)'), 1.4);
            await say('“Admin” at the top is different. It opens every league and every tool.', { lead: 0.3 });
            zoom(WINDOW_TOP, 0.5);
            await scrollInside(overlay, null);
            await show(page.locator('.um-role-card').first(), 1.4);
            await say('Only a few people should have it.');

            await say('You don’t need to set players or GMs here. They come from the draft.', { step: 5, lead: 0.3 });
            zoom(WINDOW, 0.5);
            await scrollInside(overlay, page.locator('.um-season summary'), 330);
            await show(page.locator('.um-season summary'), 1.6);

            await say('If someone can’t get in, press “Reset Password”, and type a new one.', { step: 6, lead: 0.2 });
            await click(page.locator('.um-reset-btn'), { ready: 0.55, after: () => page.locator('#um-newPassword').waitFor() });
            await click(page.locator('#um-newPassword'), { ready: 0 });
            await type('Fresh-Ice-Friday-8', { every: 0.06 });
            await say('Save it, and send it to them. They’ll choose their own when they sign in.', { lead: 0.2 });
            zoom(WINDOW_LOW, 0.5);
            await scrollInside(overlay, page.locator('.um-btn-save'), 600);
            await click(page.locator('.um-btn-save'), { ready: 0.35, after: async () => { await saved(); await rows.first().locator('.password-warning').waitFor(); } });

            zoom(FULL, 0.6);
            await say('If you can’t see every button, hide the menu for more room.', { step: 7, lead: 0.2 });
            await click(page.locator('.obi-side-collapse'), { ready: 0.6, ms: 600 });
            await say('When someone leaves the league, press “Deactivate”, and then “OK”.', { lead: 0.2 });
            const leaving = rows.filter({ hasText: 'Abigail' });
            await find('larkspur', leaving);
            await click(leaving.getByRole('button', { name: 'Deactivate' }), { ready: 0.9, after: () => leaving.waitFor({ state: 'detached' }) });
            await say('They can’t sign in anymore, but their games and stats stay.', { lead: 0.3 });
            await say('To bring them back, set “Status” to “Inactive”, and press “Reactivate”.');
            await click(page.locator('#status-filter'), { ready: 0.5, act: () => page.locator('#status-filter').selectOption('inactive') });
            await leaving.waitFor();
            await show(leaving.getByRole('button', { name: 'Reactivate' }), 1.8);
            wait(1.4);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
