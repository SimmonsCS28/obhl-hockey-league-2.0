/** "How to run a draft skate", for league commissioners. From the registration file to ratings in the draft, on made-up players. */
const path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const OUT = path.resolve(args[0] || 'build/howto/rec/draft-skate');
const FILE = path.resolve(args[1] || 'build/howto/skate/CustomRegistrationReport.csv');

const STEPS = ['', 'Add the players', 'Give out jerseys', 'Send the link', 'GMs rate', 'Add a missing player', 'GMs finalize', 'Check progress', 'Use the ratings'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const PANEL = near(262, 134, 1168), LIST = near(280, 142, 1060), PHONE_TOP = near(370, 4, 700), PHONE_FORM = near(370, 212, 700), PHONE_END = near(370, 361, 700);
/** Signed up as a returning player, so the file doesn't put them on the list. A GM adds them at the rink. */
const EXTRA = { first: 'Matthew', last: 'Applegarth', position: 'Forward', color: 'Black', number: '33', rating: 6 };

/** The GMs rate on a phone, so their page is shown on one: a phone-sized frame around the real page. */
const phoneWith = (link) => `<!doctype html><style>
    body { margin: 0; height: 711px; display: grid; place-items: center; background: radial-gradient(circle at 50% 40%, #1d2736, #090c12 70%); }
    div { padding: 9px; border-radius: 34px; background: #05070a; box-shadow: 0 0 0 2px #3a4453, 0 24px 60px rgba(0, 0, 0, .6); }
    iframe { display: block; width: 390px; height: 668px; border: 0; border-radius: 26px; background: #0b0e14; }
</style><div><iframe src="${link}"></iframe></div>`;

const call = async (where, method, body, token) => {
    const r = await fetch(SITE + (where.startsWith('/api/') ? '' : '/api/v1') + where, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) throw new Error(`${method} ${where.split('?')[0]}: ${r.status}`);
    return r.json();
};

(async () => {
    const session = await call('/auth/login', 'POST', { usernameOrEmail: 'demo.commissioner', password: process.env.HOWTO_PASSWORD });
    await film({
        out: OUT, narrate: !process.argv.includes('--silent'), steps: STEPS, scale: 2.5, session,
        title: {
            big: 'How to run a draft skate', small: 'For league commissioners', note: 'Every player in this video is made up.',
            endBig: 'The ratings are in your draft', endSmall: 'Next: finish setting up the draft',
            openSay: 'How to run a draft skate. For league commissioners.', closeSay: 'The ratings are in your draft. Next, finish setting it up.'
        },
        run: async ({ page, finish, wait, snap, settle, say, show, click, type, scrollTo, scrollInside, zoom, dropFile, FULL }) => {
            const button = (name) => page.getByRole('button', { name, exact: true });
            const saved = () => page.locator('.obi-setup-saved', { hasText: 'All changes saved' }).waitFor();
            // The real clipboard belongs to whoever is using this computer.
            await page.addInitScript(() => { navigator.clipboard.writeText = async () => {}; });

            await page.goto(SITE + '/admin?theme=none');
            await page.waitForLoadState('networkidle');
            await settle();
            await say('At a draft skate, your GMs watch the new players and rate them.');
            await say('To set one up, open the Admin page and choose “Draft Skate”.');
            await click(page.locator('.obi-side-item', { hasText: 'Draft Skate' }), { after: () => page.locator('.obi-setup-drop').waitFor() });

            await say('Drop in your registration file from DaySmart.', { step: 1, lead: 0.4 });
            zoom(PANEL);
            const rows = page.locator('.obi-skate-rookie'), row = (n) => rows.nth(n - 1);
            await dropFile(page.locator('.obi-setup-drop'), FILE, path.basename(FILE), () => rows.first().waitFor());
            await say('Only the players who said they’re new to the league go on the list.');
            await scrollTo(page.locator('.obi-setup-group[aria-label="New players"]'), 150);
            await show(page.locator('[aria-label="New players"] h3'), 1.4, { hover: false });

            await say('Give each player a jersey color and number, so your GMs can tell who is who.', { step: 2, lead: 0.3 });
            zoom(LIST);
            const wear = async (n, color, number) => {
                await click(row(n).locator('select'), { act: () => row(n).locator('select').selectOption(color) });
                await click(row(n).locator('input[inputmode=numeric]'), { ready: 0 });
                await type(number, { every: 0.12 });
            };
            await wear(1, 'White', '12');
            await say('If two players end up in the same jersey, you’ll see a warning.', { lead: 0.3 });
            for (const [n, color, number] of [[2, 'White', '7'], [3, 'Black', '9'], [4, 'Black', '21']]) {
                await row(n).locator('select').selectOption(color); await snap(); wait(0.22);
                await row(n).locator('input[inputmode=numeric]').fill(number); await snap(); wait(0.22);
            }
            await wear(5, 'Black', '21');
            await page.locator('.obi-setup-ask').first().waitFor();
            await show(row(5).locator('.obi-setup-ask'), 1.4, { hover: false });
            await click(row(5).locator('input[inputmode=numeric]'), { ready: 0, act: () => row(5).locator('input[inputmode=numeric]').click({ clickCount: 3 }) });
            await type('15', { every: 0.12 });
            await row(6).locator('select').selectOption('White'); await row(6).locator('input[inputmode=numeric]').fill('30');
            await snap();
            await say('If someone doesn’t show up, tick “Absent”. The GMs won’t be asked to rate them.');
            await click(row(6).locator('.obi-setup-tick'));
            await saved(); await snap();

            await say('Now copy the link, and send it to your GMs. They all get the same one.', { step: 3, lead: 0.2 });
            zoom(PANEL);
            await scrollTo(null);
            await click(button('Copy the link'));
            await say('They don’t need an account. Each GM gets a page of their own.');
            wait(1);
            const link = await page.getByLabel('Link for the GMs').inputValue(), join = new URL(link).searchParams.get('join');

            // Two GMs who are already rating while the phone is on screen.
            const { skate } = await call('/api/league/draft-skate?leagueId=' + (await call('/api/league/draft/leagues', 'GET', null, session.token))[0].id, 'GET', null, session.token);
            const rate = async (name, ratings, finalize) => {
                const { token } = await call('/auth/draft-skate/join', 'POST', { token: join, name });
                await call('/auth/draft-skate/sheet', 'PUT', { token, ratings: Object.fromEntries(skate.rookies.slice(0, ratings.length).map((r, i) => [r.id, ratings[i]])) });
                if (finalize) await call('/auth/draft-skate/sheet/finalize', 'POST', { token });
                return token;
            };
            await rate('Gabriel Greystoke', [6, 4, 7, 5, 3], true);
            const isabel = await rate('Isabel Donmere', [5, 4, 8], false);

            await page.route('**/howto-phone', r => r.fulfill({ contentType: 'text/html', body: phoneWith(link) }));
            finish();
            await page.goto(SITE + '/howto-phone');
            const phone = page.frameLocator('iframe');
            const name = phone.getByLabel('Your first and last name');
            await name.waitFor();
            await page.waitForTimeout(600);
            zoom(PHONE_TOP, 0);
            await settle();
            await say('This is the GM’s side, on a phone. They type their name and press “Start rating”.', { step: 4 });
            await click(name);
            await type('Derek Cresswell', { every: 0.06 });
            const rates = phone.locator('.obi-setup-rate');
            await click(phone.getByRole('button', { name: 'Start rating' }), { ready: 0.95, after: () => rates.first().waitFor() });
            await say('For each player, they tap a number from 1 to 10. 10 is the best.');
            const screen = { evaluate: (f, a) => phone.locator('html').evaluate(f, a), boundingBox: () => page.locator('iframe').boundingBox() };
            const tap = (n, rating) => click(rates.nth(n - 1).locator('label').nth(rating - 1), { ready: 0.45 });
            await scrollInside(screen, rates.nth(0), 14);
            await tap(1, 7);
            await tap(2, 5);
            await say('Ratings save by themselves. Other GMs can’t see them.', { lead: 0.5 });
            await scrollInside(screen, rates.nth(2), 14);
            await tap(3, 4);
            await tap(4, 3);
            await scrollInside(screen, rates.nth(4), 14);
            await tap(5, 5);
            await phone.getByText('5 of 5 rated').waitFor();
            await phone.getByText('All changes saved').waitFor();

            await say('Is a new player on the ice, but not on the list? Any GM can add them.', { step: 5, lead: 0.4 });
            const add = phone.getByRole('button', { name: 'Add a player who isn’t on the list' }), form = phone.locator('form.obi-skate-add');
            await scrollInside(screen, add, 440);
            zoom(PHONE_END, 0.7);
            await click(add, { after: () => form.waitFor() });
            zoom(PHONE_TOP, 0.7);
            await scrollInside(screen, form, 10);
            await say('They fill in the name, the position, and the jersey the player is wearing.', { lead: 0.3 });
            await click(form.getByLabel('First name'), { ready: 0 });
            await type(EXTRA.first, { every: 0.06 });
            await click(form.getByLabel('Last name'), { ready: 0 });
            await type(EXTRA.last, { every: 0.06 });
            zoom(PHONE_FORM, 0.6);
            await scrollInside(screen, form.getByLabel('Jersey color'), 60);
            await click(form.getByRole('button', { name: EXTRA.position, exact: true }), { ready: 0 });
            await click(form.getByLabel('Jersey color'), { ready: 0, act: () => form.getByLabel('Jersey color').selectOption(EXTRA.color) });
            await click(form.getByLabel('Jersey number'), { ready: 0 });
            await type(EXTRA.number, { every: 0.12 });
            await click(form.getByRole('button', { name: 'Add them', exact: true }), { ready: 0.8, after: () => rates.nth(5).waitFor() });
            await say('Now the player is on the list for every GM, so they can all rate them.', { lead: 0.2 });
            zoom(PHONE_TOP, 0.7);
            await scrollInside(screen, rates.nth(5), 60);
            await tap(6, EXTRA.rating);
            await phone.getByText('6 of 6 rated').waitFor();
            await phone.getByText('All changes saved').waitFor();
            const added = (await call('/auth/draft-skate/sheet?t=' + isabel, 'GET')).rookies.find(r => r.addedBy);
            await call('/auth/draft-skate/sheet', 'PUT', { token: isabel, ratings: { [added.id]: 5 } });

            await say('When they’re done, they press “Finalize my ratings”.', { step: 6, lead: 0.3 });
            zoom(PHONE_END);
            await click(phone.getByRole('button', { name: 'Finalize my ratings' }), { after: () => phone.getByRole('button', { name: 'Finalize', exact: true }).waitFor() });
            zoom(near(370, 180, 700), 0.6);
            await click(phone.getByRole('button', { name: 'Finalize', exact: true }), { after: () => phone.getByText('Your ratings are final').waitFor() });
            zoom(PHONE_TOP, 0.7);
            wait(1.2);

            finish();
            await page.goto(SITE + '/admin?tab=draft-skate&theme=none');
            await rows.first().waitFor();
            await page.waitForLoadState('networkidle');
            zoom(PANEL, 0);
            await settle();
            const gms = page.locator('[aria-label="GMs"] li');
            await say('Back on your page, you can see how far each GM is.', { step: 7 });
            await scrollTo(gms.first(), 330);
            await show(page.locator('[aria-label="GMs"] h3'), 1.6, { hover: false });
            await say('If a GM finalized too soon, press “Reopen” next to their name.');
            await show(page.getByRole('button', { name: 'Reopen Gabriel Greystoke’s page' }), 1.6);
            await say('Your list shows any player a GM added, and who added them.', { lead: 0.3 });
            const extra = rows.filter({ hasText: EXTRA.last });
            await scrollTo(extra, 330);
            await show(extra.locator('.obi-setup-who'), 1.8, { hover: false, spot: [1.08, 0.7] });

            // The first two setup steps have their own video, so they are done between two pictures.
            finish();
            await page.goto(SITE + '/admin?tab=draft&theme=none');
            await button('Add a season').click();
            await page.getByPlaceholder('Winter 2027').fill('Winter 2027');
            await page.locator('input[type=date]').nth(0).fill('2027-01-08');
            await page.locator('input[type=date]').nth(1).fill('2027-04-01');
            await button('Add it').click();
            await page.locator('.obi-setup-choice[aria-pressed=true]').waitFor();
            await page.locator('.is-next').click();
            await page.getByRole('heading', { name: 'How many teams?' }).waitFor();
            await page.locator('.is-next').click();
            await page.locator('.obi-setup-drop').waitFor();
            zoom(FULL, 0);
            await settle();
            await say('After the skate, set up your draft in “Draft Tool”.', { step: 8 });
            await show(page.locator('.obi-side-item', { hasText: 'Draft Tool' }), 1);
            await say('At the Registration step, add your file. Then press “Import the ratings”.', { lead: 0.3 });
            zoom(PANEL);
            await dropFile(page.locator('.obi-setup-drop'), FILE, path.basename(FILE), () => button('Import the ratings').waitFor());
            await scrollTo(button('Import the ratings'), 470);
            await click(button('Import the ratings'), { after: () => button('Finalize ratings').waitFor() });
            const review = page.locator('[aria-label="Draft skate ratings"]');
            await say('Each rating is the average from your GMs. You can change any of them.');
            await scrollTo(review, 170);
            wait(0.8);
            await click(review.locator('.obi-setup-rate').nth(1).locator('label').nth(5));
            await say('Then press “Finalize ratings”, and they go into your draft.');
            await scrollTo(button('Finalize ratings'), 470);
            await click(button('Finalize ratings'), { ready: 0.8, after: () => page.getByText(/ratings? (is|are) in/).waitFor() });
            await scrollTo(page.locator('.obi-setup-notice.is-good'), 210);
            await say('Do this before you create the board. After that, you rate players on the board itself.');
            wait(1);
            zoom(FULL);
            wait(1);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
