/**
 * "How to see who's playing", for GMs whose league has attendance on. A made-up team a few days before a game.
 *
 * It shows two of the site's real emails, so have the practice site send them first and keep them as reminder.json and
 * late-out.json in HOWTO_MAILS. The reminder's link only works while the same services are still running.
 */
const fs = require('fs'), path = require('path');
const { film } = require('./recorder.cjs');
const { phoneWith, inbox } = require('./phone.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/attendance');
const MAILS = path.resolve(process.env.HOWTO_MAILS || 'build/howto/attend-mail');

const STEPS = ['', 'Give your answer', 'Email reminders', 'See who’s playing', 'Check your numbers', 'Answer for a player', 'Check suspensions', 'Look ahead', 'Catch late changes'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const WIDE = near(110, 84, 1220), PHONE = near(190, 12, 1010);

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

/** George Bostwick goes from Going to Out. Runs in the page. */
const out = async ([token, game]) => {
    const list = `/api/v1/attendance/games/${game.gameId}/teams/${game.teamId}`, headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const { skaters } = await (await fetch(list, { headers })).json();
    const { playerId } = skaters.find(s => s.lastName === 'Bostwick');
    const saved = await fetch(`${list}/players/${playerId}`, { method: 'PUT', headers, body: JSON.stringify({ reply: 'OUT', gameNight: game.gameNight }) });
    if (!saved.ok) throw new Error('not saved: ' + saved.status);
};

(async () => {
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'imogen.dunmore3@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    const session = await login.json();
    const mine = await (await fetch(SITE + '/api/v1/attendance/mine', { headers: { authorization: 'Bearer ' + session.token } })).json();
    const start = new Date(mine[0].startsAt), central = (at, opts) => at.toLocaleString('en-US', { timeZone: 'America/Chicago', ...opts });
    const night = central(start, { weekday: 'long', month: 'long', day: 'numeric' }), clock = (at) => central(at, { hour: 'numeric', minute: '2-digit' });
    const [reminder, lateOut] = ['reminder', 'late-out'].map(name => JSON.parse(fs.readFileSync(path.join(MAILS, name + '.json'), 'utf8')));
    const dated = (text) => text.replace(/\b\w+day, \w+ \d{1,2}\b/g, night);
    const timed = (text) => dated(text).replace(/(said Out at )[\d:]+ [AP]M/, `$1${clock(new Date(start - 105 * 60000))}`).replace(/(?<!said Out at )\b\d{1,2}:\d\d [AP]M/g, clock(start));
    const answerLink = reminder.html.match(/href="([^"]*\/attendance\?[^"]*)"/)[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, '') + '&theme=none';

    /** The emails were sent for a game on another day, so `when` puts this game's day and times in. */
    const shown = (mail, when) => inbox({ subject: when(mail.subject), html: when(mail.html) });

    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2.5, steps: STEPS, session,
        title: {
            big: 'How to see who’s playing', small: 'For GMs', note: 'Every player in this video is made up.',
            endBig: 'That’s attendance', endSmall: 'See you at the rink',
            openSay: 'How to see who’s playing.', closeSay: 'That’s it. See you at the rink.'
        },
        run: async ({ page, finish, wait, settle, say, show, click, scrollInside, zoom, FULL }) => {
            const next = page.locator('#next-game'), day = page.locator('#game-day');
            const skater = (name) => day.locator('.attendance-skater', { hasText: name });
            const group = (name) => day.locator('.attendance-group-title', { hasText: name });
            const phone = page.frameLocator('iframe');
            const onPhone = async (link, ready) => {
                finish();
                await page.goto(SITE + '/howto-phone?' + encodeURIComponent(link));
                await ready.waitFor();
                await page.waitForTimeout(700);
                zoom(PHONE, 0);
                await settle();
            };
            const dashboard = async () => {
                finish();
                await page.goto(SITE + '/dashboard?theme=none');
                await day.locator('.attendance-skater').first().waitFor();
                await page.locator('.gm-roster-row').first().waitFor();
                await page.waitForLoadState('networkidle');
                zoom(FULL, 0);
                await settle();
            };
            const html = (body) => (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: typeof body === 'function' ? body(r.request().url()) : body });
            await page.route('**/howto-phone?*', html(url => phoneWith(decodeURIComponent(url.split('?')[1]))));
            await page.route('**/howto-reminder', html(shown(reminder, dated)));
            await page.route('**/howto-late-out', html(shown(lateOut, timed)));

            await dashboard();
            await say('Before each game, everyone on your team says if they’re playing.');
            await show(next, 1.3, { hover: false, ring: false });
            await say('Start with yourself. At the top of your dashboard, press “Going” or “Out”.', { step: 1, lead: 0.3 });
            zoom(near(690, 300, 640));
            await click(next.getByRole('button', { name: 'Going', exact: true }), { ready: 0.75, after: () => next.getByText('You’re going').or(next.getByText("You're going")).waitFor() });
            await say('It saves right away, and you can switch until the game starts.');
            await show(next.locator('.attendance-next-foot span').first(), 1.1, { hover: false });
            await say('Your players have the same buttons on their own dashboards.');

            await onPhone('/howto-reminder', phone.getByText('Choose Going or Out'));
            await say('Anyone who hasn’t answered gets an email the day before the game.', { step: 2, lead: 0.5 });
            await show(phone.locator('h1'), 1.2, { hover: false, ring: false, spot: [0.92, 0.9] });
            await say('They press the button, then “Going” or “Out”. They don’t have to sign in.', { lead: 0.2 });
            await click(phone.getByText('Choose Going or Out'), { ready: 0.3, act: () => page.locator('iframe').evaluate((e, to) => { e.src = to; }, answerLink), after: async () => { await phone.getByRole('button', { name: 'Going' }).waitFor(); await page.waitForTimeout(600); } });
            await click(phone.getByRole('button', { name: 'Going' }), { ready: 0.7, after: () => phone.getByText('Saved.').waitFor() });

            await dashboard();
            await say('To see who’s playing, press “Game Day” on your dashboard.', { step: 3, lead: 0.3 });
            await click(page.locator('.dash-subnav-link', { hasText: 'Game Day' }), { ready: 0.7, ms: 1100 });
            await say('Your players are in groups: no reply yet, out, and going.', { lead: 0.2 });
            zoom(WIDE, 0.7);
            for (const name of ['No reply', 'Out', 'Going']) await show(group(name), 0.35, { hover: false });
            await say('Goalies aren’t listed. The Goalie Coordinator takes care of them.');

            await say('The big number is how many are going. You want at least seven skaters.', { step: 4, lead: 0.3 });
            zoom(near(120, 190, 820));
            await show(day.locator('.attendance-ours'), 1.6, { hover: false });
            await say('You also see the other team’s number, but no names. They see yours, too.');
            await show(day.locator('.attendance-theirs'), 1.6, { hover: false, ring: false, spot: [0.13, 0.5] });

            await say('If a player texts you, press their name, then “Going” or “Out”.', { step: 5, lead: 0.2 });
            zoom(WIDE);
            await click(skater('Daniel Silverdale').locator('.attendance-skater-line'), { ready: 0.45 });
            await click(skater('Daniel Silverdale').getByRole('button', { name: 'Going', exact: true }), { ready: 0.85, after: () => day.getByText('moved to Going').waitFor() });
            await say('They move to the right group, and your number goes up.');
            await show(day.locator('.attendance-ours'), 1.1, { hover: false });

            await say('Suspended players get their own group, and can’t be marked “Going”.', { step: 6, lead: 0.2 });
            zoom(near(740, 300, 590));
            await click(skater('Felicia Drakewell').locator('.attendance-skater-line'), { ready: 0.5 });

            await say('To look ahead, press another date. Players can answer for those, too.', { step: 7, lead: 0.2 });
            zoom(WIDE);
            const later = day.locator('.attendance-chip').nth(1);
            await click(later, { ready: 0.4, after: async () => { await day.locator('.attendance-day-body[aria-busy=false]').waitFor(); await page.waitForLoadState('networkidle'); } });

            await onPhone('/howto-late-out', phone.getByText('Open your Game day list'));
            await say('If someone drops out in the last three hours, you get an email.', { step: 8, lead: 0.5 });
            await show(phone.locator('h1'), 1.2, { hover: false, ring: false, spot: [0.92, 0.9] });
            await say('It says how many you have left. Reply to it to reach that player.');
            await show(phone.getByText('more to reach'), 1.3, { hover: false });
            await show(phone.getByText('Reply to this email'), 1.1, { hover: false });

            await page.evaluate(out, [session.token, mine[0]]);   // what that email was about
            await onPhone('/dashboard?theme=none', phone.locator('#game-day .attendance-skater').first());
            await phone.locator('.gm-roster-row').first().waitFor();
            const screen = { evaluate: (f, a) => phone.locator('html').evaluate(f, a), boundingBox: () => page.locator('iframe').boundingBox() };
            await settle(600);
            await say('And it all works on your phone, so you can check from the rink.');
            await scrollInside(screen, phone.locator('#game-day'), 84);
            wait(1.2);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
