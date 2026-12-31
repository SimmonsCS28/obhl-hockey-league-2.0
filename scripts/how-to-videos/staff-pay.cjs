/**
 * "How to get your staff paid", for site admins. A finished season, on made-up people.
 *
 * Film it from a finished build of the site (vite build, then vite preview). The referees and scorekeepers answer
 * through the links in the emails the site sends, so those go to a small mail catcher on this computer, never to a
 * real mail service. HOWTO_MAIL_FILE is where it keeps them, one email a line.
 */
const fs = require('fs'), path = require('path');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/staff-pay');
const MAIL = path.resolve(process.env.HOWTO_MAIL_FILE || 'build/howto/mail.jsonl');

const STEPS = ['', 'Pick the season', 'Set the rates', 'Finalize the totals', 'Email everyone', 'Fix a mistake', 'Finish the list', 'Send it to the rink'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const PAGE = near(240, 118, 1200), CARD = near(320, 60, 800);
const NEW_REF = 'Elizabeth Underhill', NEW_KEEPER = 'Lionel Cartwright', WRONG = 'Philippa Marlowe', SILENT = 'Harold Harrowgate';
const GAME = { week: '5', team: 'Ice Owls' }, RINK = 'office@rink.example.test';

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

/** The newest link the site emailed each person. */
function links() {
    const all = {};
    for (const line of fs.readFileSync(MAIL, 'utf8').split('\n').filter(Boolean)) {
        const mail = JSON.parse(line), link = /pay-confirm\?id=(\d+)&(?:amp;)?token=([^"&<\s]+)/.exec(mail.html || '');
        if (link) all[[].concat(mail.to)[0].split('@')[0].replace(/\d+$/, '')] = { id: Number(link[1]), token: link[2] };
    }
    return all;
}
const linkOf = (name) => links()[name.toLowerCase().replace(' ', '.')];
async function answer(link, action, note) {
    const r = await fetch(SITE + '/api/v1/auth/pay-confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...link, action, note }) });
    if (!r.ok) throw new Error('An answer was refused: ' + r.status);
}

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'alexandra.penhallow@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to get your staff paid', small: 'For site admins', note: 'Every team and person in this video is made up.',
            endBig: 'That’s Staff Pay', endSmall: 'The rink has everything it needs',
            openSay: 'How to get your staff paid.', closeSay: 'That’s it. The rink has everything it needs.'
        },
        run: async ({ page, settle, say, show, click, wait, type, scrollTo, zoom, FULL }) => {
            // The page jumps to its message after every button. The film scrolls there itself, so you can follow it.
            await page.addInitScript(() => { Element.prototype.scrollIntoView = () => {}; });
            const menu = page.locator('.obi-side-item', { hasText: 'Staff Pay' }), stages = page.locator('.obi-pay-steps'), banner = page.locator('.obi-pay-banner--ok');
            const rate = (name) => page.locator('.obi-pay-rate-row', { hasText: name }), total = (name) => page.locator('.obi-pay-table-row', { hasText: name }), line = (name) => page.locator('.obi-pay-line-wrap', { hasText: name });
            const button = (name) => page.getByRole('button', { name }), quiet = () => page.waitForLoadState('networkidle');
            const open = async () => { await page.goto(SITE + '/admin?tab=staffpay'); await rate(NEW_REF).waitFor(); await quiet(); await page.locator('.obi-side-nav').evaluate(e => { e.scrollTop = 170; }); };

            await open();
            await settle();
            await say('“Staff Pay” adds up what each referee and scorekeeper earned.');
            await show(menu, 1.6);
            await say('At the end, you send the rink a sheet, and the rink pays them.', { lead: 0.3 });
            await show(stages, 1.8);

            await say('When the season is over, pick its league and session up here.', { step: 1, lead: 0.3 });
            await show(page.locator('.obi-scope-filters'), 2);

            await say('Everyone who worked needs a rate. Red means it’s missing.', { step: 2, lead: 0.3 });
            zoom(PAGE);
            await show(rate(NEW_REF), 1.4, { spot: [0.17, 0.5] });
            await say('Press the amount that fits their training, or type another one.', { lead: 0.2 });
            await click(rate(NEW_REF).getByRole('button', { name: '$30' }), { ready: 0.6, after: async () => { await rate(NEW_REF).locator('.obi-chip.is-active').waitFor(); await quiet(); } });
            await say('Do the same for your scorekeepers.', { lead: 0.2 });
            await scrollTo(rate(NEW_KEEPER), 420);
            await click(rate(NEW_KEEPER).getByRole('button', { name: '$15' }), { ready: 0.5, after: async () => { await rate(NEW_KEEPER).locator('.obi-chip.is-active').waitFor(); await quiet(); } });

            const totals = page.locator('.obi-pay-card').nth(1);
            await say('Now check the totals. They come from the names on “Assignments”.', { step: 3, lead: 0.3 });
            await scrollTo(totals, 130);
            await say('“Solo” means they worked a game alone, so it counts as two.', { lead: 0.2 });
            await show(total('Felicia Netherby').locator('span').nth(1), 2);
            await say('If it looks right, press “Finalize assignments”.', { lead: 0.2 });
            await click(button('Finalize assignments'), { ready: 0.75, after: async () => { await line(WRONG).waitFor(); await quiet(); } });
            await scrollTo(null);
            await show(banner, 1);

            await say('Next, press “Send confirmation requests”.', { step: 4, lead: 0.3 });
            await scrollTo(totals, 150);
            await click(button(/^Send confirmation requests/), { ready: 0.7, after: async () => { await page.getByText(/Sent \d+ confirmation/).waitFor({ timeout: 40000 }); await quiet(); } });
            await say('Everyone gets an email with their games and what they’re owed.', { lead: 0.3 });
            await scrollTo(null);
            await show(banner, 1);
            const theirs = linkOf(WRONG);
            await say('Its buttons open this page. They say it’s right, or that something’s off.', { lead: 0.3 });
            await page.goto(`${SITE}/pay-confirm?id=${theirs.id}&token=${theirs.token}`);
            await page.locator('.pc-games').waitFor();
            await quiet();
            zoom(CARD, 0.7);
            await settle();
            const right = page.getByRole('button', { name: /Looks right/ });
            await scrollTo(right, 330);
            await show(right, 0.9);
            await show(page.getByRole('button', { name: /Something/ }), 1);

            for (const [name, link] of Object.entries(links())) {
                if (name === WRONG.toLowerCase().replace(' ', '.')) await answer(link, 'dispute', 'I also kept score on Nov 8, for the 5:30 game.');
                else if (name !== SILENT.toLowerCase().replace(' ', '.')) await answer(link, 'confirm');
            }
            await say('Check back in a few days. If something’s off, you’ll see their note in red.', { step: 5, lead: 0.4 });
            await open();
            await settle();
            zoom(PAGE, 0.7);
            await scrollTo(line(WRONG), 470);
            await show(line(WRONG).locator('.obi-pay-dispute'), 1.8, { spot: [0.2, 0.5] });
            await say('Fix it on “Assignments”. This game had no scorekeeper on it.', { lead: 0.2 });
            await scrollTo(totals, 150);
            const week = page.locator('.obi-chip', { hasText: new RegExp(`^${GAME.week}$`) }), game = page.locator('.obi-asgn-row', { hasText: GAME.team });
            await click(totals.getByRole('link', { name: 'Assignments' }), { ready: 0.3, after: async () => { await week.waitFor(); await quiet(); } });
            zoom(PAGE, 0.6);
            await click(week, { ready: 0.5, after: () => page.evaluate(() => scrollTo(0, 0)) });
            const keeper = game.locator('.obi-asgn-col-scorer select');
            await scrollTo(keeper, 400);
            await click(keeper, { ready: 0.7, act: () => keeper.selectOption({ label: WRONG }), after: async () => { await quiet(); await page.locator('.obi-asgn-row.is-saving').waitFor({ state: 'detached' }); } });
            await say('Go back to “Staff Pay”, and press “Re-finalize”.', { lead: 0.8 });
            zoom(FULL, 0.6);
            await click(menu, { ready: 0.4, after: async () => { await line(WRONG).waitFor(); await quiet(); await page.evaluate(() => scrollTo(0, 0)); } });
            zoom(PAGE, 0.6);
            await scrollTo(totals, 150);
            await click(button('Re-finalize'), { ready: 0.8, after: async () => { await page.locator('.obi-pay-callout--warn').waitFor({ state: 'detached' }); await quiet(); } });
            await say('Only the totals that changed need a new answer. Press “Send” next to them.', { lead: 0.3 });
            await scrollTo(line(WRONG), 470);
            await click(line(WRONG).getByRole('button', { name: 'Send', exact: true }), { ready: 0.8, after: async () => { await page.getByText('Resent to').waitFor({ state: 'attached' }); await quiet(); } });

            await answer(linkOf(WRONG), 'confirm');
            await say('If someone never answers, check with them, and press “Mark confirmed”.', { step: 6, lead: 0.4 });
            await open();
            await scrollTo(line(SILENT), 330);
            await click(line(SILENT).getByRole('button', { name: 'Mark confirmed' }), { ready: 0.8, after: async () => { await page.getByText('Everyone has confirmed').waitFor({ state: 'attached' }); await quiet(); } });

            const address = page.locator('#obi-pay-finance-email');
            await say('Once everyone is confirmed, type the email of the person who pays at the rink.', { step: 7, lead: 0.3 });
            await scrollTo(address, 430);
            await click(address, { ready: 0.5 });
            await type(RINK);
            await say('You can download the sheet and look it over first.', { lead: 0.3 });
            await show(button('Download .xlsx'), 1.4);
            await say('When you’re ready, press “Email report to rink”.', { lead: 0.2 });
            await click(button('Email report to rink'), { ready: 0.8, after: async () => { await page.getByText('Report emailed to').waitFor(); await quiet(); } });
            await say('Five green checks, and you’re done for the season.', { lead: 0.4 });
            await scrollTo(null);
            await show(stages, 2.2);
            wait(0.8);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
