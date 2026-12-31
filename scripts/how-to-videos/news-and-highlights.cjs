/**
 * "How to post news and highlights", for site admins, on made-up news and a made-up goal.
 *
 * Film it from a finished build of the site (vite build, then vite preview). It films in the computer's own Chrome,
 * because the page has to play the clip. sample-goal.cjs draws the clip the first time.
 */
const path = require('path');
const { film } = require('./recorder.cjs');
const { sampleGoal } = require('./sample-goal.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const OUT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || 'build/howto/rec/news-and-highlights');
const CLIP = path.resolve(process.env.HOWTO_CLIP || 'build/howto/clip/blue-herons-goal.mp4');

const STEPS = ['', 'Write your news', 'Choose the dates', 'Post it', 'Edit or remove it', 'Add a clip', 'Pick the picture', 'Post the highlight', 'Swap it or hide it'];
const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const PAGE = near(240, 118, 1200);
const NEWS = 'Open skate this Saturday', MESSAGE = 'We have the ice from 6 to 7:30 PM. Wear full gear, and bring a friend!', GOAL = 'Blue Herons finish the rush';

const silent = process.argv.includes('--silent');   // a practice run: quicker, without the voice

(async () => {
    await sampleGoal(CLIP);
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'alexandra.penhallow@example.test', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !silent, scale: silent ? 1 : 2, chrome: true, steps: STEPS, session: await login.json(),
        title: {
            big: 'How to post news and highlights', small: 'For site admins', note: 'Every team, person and goal in this video is made up.',
            endBig: 'That’s news and highlights', endSmall: 'Your players are up to date',
            openSay: 'How to post news and highlights.', closeSay: 'That’s it. Your players are up to date.'
        },
        run: async ({ page, finish, settle, say, show, click, wait, snap, type, scrollTo, zoom, FULL }) => {
            const nav = page.locator('.obi-side-nav'), menu = (name) => page.locator('.obi-side-item', { hasText: name }), button = (name) => page.getByRole('button', { name }), quiet = () => page.waitForLoadState('networkidle');
            const row = (name) => page.locator('tbody tr', { hasText: name }), status = (name) => row(name).locator('.status-toggle'), toTop = () => page.evaluate(() => scrollTo(0, 0));
            const down = () => nav.evaluate(e => { e.scrollTop = 170; });
            const open = async (tab) => { await page.goto(`${SITE}/admin?tab=${tab}`); await page.locator('tbody tr').first().waitFor(); await quiet(); await down(); };
            const home = async (part) => { await page.goto(SITE + '/'); await page.locator(part).first().waitFor(); await quiet(); await page.evaluate(() => document.fonts.ready); };

            await open('announcements');
            await settle();
            await say('“Announcements” and “Highlights” both put things on the home page.');
            await show(menu('Announcements'), 0.9);
            await show(menu('Highlights'), 1);

            await say('To share some news, press “New Announcement”.', { step: 1, lead: 0.3 });
            await click(button('+ New Announcement'), { ready: 0.7, after: () => page.locator('.ql-editor').waitFor() });
            zoom(PAGE);
            await say('Choose who sees it. It can be every league, or just one.', { lead: 0.2 });
            const audience = page.locator('#announcement-audience');
            await click(audience, { ready: 0.75, act: () => audience.selectOption({ label: 'D League' }) });
            await say('Add a title, then type your message.', { lead: 0.2 });
            await click(page.locator('.announcement-form input[type=text]').first(), { ready: 0.3 });
            await type(NEWS, { every: 0.05 });
            await click(page.locator('.ql-editor'), { ready: 0.3, spot: [0.3, 0.2], ring: false });
            await type(MESSAGE, { every: 0.028 });

            await say('It starts today, and comes down by itself after two weeks.', { step: 2, lead: 0.3 });
            const dates = page.locator('.announcement-form input[type=date]');
            await scrollTo(dates.first(), 330);
            await show(dates.nth(0), 0.9);
            await show(dates.nth(1), 1.1);
            await say('You can change both dates.', { lead: 1.4 });

            await say('Press “Save Announcement”.', { step: 3, lead: 0.2 });
            await click(button('Save Announcement'), { ready: 0.75, after: async () => { await row(NEWS).waitFor(); await quiet(); await toTop(); } });
            await say('“Live” means people can see it now.', { lead: 0.3 });
            await show(status(NEWS), 1.4);
            zoom(FULL);
            await say('Here it is on the home page.', { lead: 0.2 });
            await home('.obi-news-card');
            const card = page.locator('.obi-news-card', { hasText: NEWS });
            await settle(400);
            await scrollTo(card, 210);
            await show(card, 1.8, { spot: [0.75, 0.6] });

            finish();
            await open('announcements');
            await settle();
            zoom(PAGE);
            await say('To fix something, press “Edit”.', { step: 4, lead: 0.3 });
            await show(row(NEWS).getByRole('button', { name: 'Edit' }), 1.2);
            await say('To take it down, press “Live”. Press it again to put it back up.', { lead: 0.2 });
            await click(status(NEWS), { ready: 0.4, after: async () => { await status(NEWS).getByText('Inactive').waitFor(); await quiet(); } });
            await click(status(NEWS), { ready: 0.85, ring: false, after: async () => { await status(NEWS).getByText('Live').waitFor(); await quiet(); } });

            zoom(FULL);
            await say('For a video of a great play, go to “Highlights”.', { step: 5, lead: 0.3 });
            await click(menu('Highlights'), { ready: 0.7, after: async () => { await page.locator('.highlights-table tbody tr').first().waitFor(); await quiet(); await down(); await toTop(); } });
            await say('Press “New Highlight”, and choose the clip you saved from Live Barn.', { lead: 0.2 });
            await click(button('+ New Highlight'), { ready: 0.3, after: () => page.locator('.highlight-form').waitFor() });
            zoom(PAGE);
            const file = page.locator('.highlight-form input[type=file][accept*=mp4]'), picture = page.locator('img.hl-poster-img'), slider = page.locator('.highlight-form input[type=range]');
            await click(file, { ready: 0.85, spot: [0.05, 0.5], act: () => file.setInputFiles(CLIP), after: async () => { await picture.waitFor(); await page.waitForTimeout(500); } });

            await say('Move the slider to pick the picture people see before they press play.', { step: 6, lead: 0.3 });
            const moved = () => page.waitForTimeout(450);
            await click(slider, { ready: 0.35, spot: [0.33, 0.5], after: moved });
            await click(slider, { ready: 0.6, spot: [0.52, 0.5], ring: false, after: moved });
            await show(picture, 1.1);
            await say('Give it a title. The rest is optional.', { lead: 0.2 });
            const title = page.locator('.highlight-form input[type=text]');
            await scrollTo(title, 330);
            await click(title, { ready: 0.3, act: () => title.click({ clickCount: 3 }) });
            await type(GOAL, { every: 0.05 });
            const week = page.locator('.highlight-form input[type=number]');
            await click(week, { ready: 0.3 });
            await type('12');

            await say('Press “Upload Highlight”, and wait until it’s done.', { step: 7, lead: 0.2 });
            await scrollTo(button('Upload Highlight'), 520);
            await click(button('Upload Highlight'), { ready: 0.6, after: async () => { await row(GOAL).waitFor(); await quiet(); await toTop(); } });
            zoom(FULL);
            await say('It goes on the home page right away, ready to play.', { lead: 0.2 });
            await home('.obi-hl-video');
            const video = page.locator('.obi-hl-video');
            await video.evaluate(v => new Promise(done => (v.readyState ? done() : v.addEventListener('loadedmetadata', done))));
            await settle(500);
            await scrollTo(video, 70);
            const box = await video.boundingBox();
            await click(video, { spot: [0.028, 1 - 48 / box.height], ring: false, act: async () => { await video.evaluate(v => { v.currentTime = 3; v.controls = false; }); await page.waitForTimeout(250); } });
            for (let at = 3; at < 7.6; at += 1 / 15) {   // plays it a picture at a time, so none are missed
                await video.evaluate((v, s) => new Promise(done => { v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(done)), { once: true }); v.currentTime = s; }), at);
                await snap();
                wait(1 / 15);
            }

            finish();
            await open('highlights');
            await settle();
            zoom(PAGE);
            await say('Only the newest one shows. Next week, just add another.', { step: 8, lead: 0.3 });
            await show(status(GOAL), 1.6);
            await say('To hide it, press its status. Last week’s comes back.', { lead: 0.2 });
            await click(status(GOAL), { ready: 0.45, after: async () => { await status(GOAL).getByText('Hidden').waitFor(); await quiet(); } });
            await show(status('Night Hawks'), 1.8);
            zoom(FULL);
            wait(0.6);
        }
    });
})().catch(e => { console.error(e); process.exit(1); });
