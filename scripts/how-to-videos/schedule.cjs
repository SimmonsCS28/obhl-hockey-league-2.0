/** "How to make your schedule", for league commissioners. From the rink's Excel file to a saved season, on a made-up league. */
const path = require('path');
const XLSX = require('../../frontend/node_modules/xlsx');
const { film } = require('./recorder.cjs');

const SITE = process.env.HOWTO_SITE || 'http://127.0.0.1:5299';
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const OUT = path.resolve(args[0] || 'build/howto/rec/schedule');
const FILE = path.resolve('build/howto/D League Winter 2027 Schedule.xlsx');

const STEPS = ['', 'Pick your season', 'Add the ice times', 'Check the weeks', 'Generate', 'Check it', 'Save it'];
const SPLIT = 5;   // the week played over two Fridays

/** A file laid out like the one the rink sends: no week column, and times such as 07:00pm. Ten teams, so five games a week. */
function rinkFile() {
    const times = [['06:30pm', '07:45pm', 'Tubbs'], ['07:00pm', '08:15pm', 'Cardinal'], ['07:45pm', '09:00pm', 'Tubbs'], ['08:15pm', '09:30pm', 'Cardinal'], ['09:00pm', '10:15pm', 'Tubbs']];
    const fridays = { '01-08': 5, '01-15': 5, '01-22': 5, '01-29': 5, '02-05': 2, '02-12': 3, '02-19': 5, '02-26': 5, '03-05': 5, '03-12': 5, '03-19': 5, '04-02': 5, '04-09': 5, '04-16': 5, '04-23': 5 };
    const rows = [['EventID', 'Type', 'Description', 'Resource', 'Start Date', 'Start Time', 'End Time', 'Length (min)']];
    for (const [day, games] of Object.entries(fridays)) {
        const date = { t: 'n', v: Date.parse(`2027-${day}`) / 864e5 + 25569, z: 'mm-dd-yy' };
        for (const [from, to, rink] of times.slice(0, games)) rows.push([22000 + rows.length, 'Game', 'Draft List 1 vs Draft List 1', `${rink} Rink`, date, from, to, 75]);
    }
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'EventSearchResults');
    XLSX.writeFile(book, FILE);
}

const near = (x, y, w) => ({ x, y, w, h: w * 948 / 1920 });
const IMPORT = near(250, 142, 780), UPLOAD = near(250, 325, 780), PUBLIC = near(105, 70, 1230), LIST = near(690, 148, 750), MIDDLE = near(340, 168, 760), PANEL = near(262, 134, 1168);

(async () => {
    rinkFile();
    const login = await fetch(SITE + '/api/v1/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usernameOrEmail: 'demo.commissioner', password: process.env.HOWTO_PASSWORD })
    });
    if (!login.ok) throw new Error('Could not sign in: ' + login.status);
    await film({
        out: OUT, narrate: !process.argv.includes('--silent'), steps: STEPS, scale: 2.5, session: await login.json(),
        title: {
            big: 'How to make your schedule', small: 'For league commissioners', note: 'The teams in this video are made up.',
            endBig: 'Your schedule is ready', endSmall: 'Change it any time from Admin, Schedule',
            openSay: 'How to make your schedule. For league commissioners.', closeSay: 'Your schedule is ready. You can change it any time, from Admin, Schedule.'
        },
        run: async ({ page, wait, settle, say, show, click, type, scrollTo, scrollInside, zoom, dropFile, FULL }) => {
            const button = (name) => page.getByRole('button', { name, exact: true });
            /** The green message goes away by itself and everything under it moves up, so wait for that. */
            const quiet = () => page.locator('.schedule-manager .message').waitFor({ state: 'detached', timeout: 12000 });
            const weeks = page.locator('.sched-wk-list'), list = page.locator('.sched-weeks'), week = (n) => page.locator('.sched-week').nth(n - 1);

            await page.goto(SITE + '/admin?theme=none');
            await page.waitForLoadState('networkidle');
            await settle();
            await say('Finish your draft first, so your teams are in place.');
            await say('You’ll also need the Excel file with your ice times from the rink.');
            await say('Open the Admin page and choose “Schedule”.');
            await click(page.locator('.obi-side-item', { hasText: /^Schedule$/ }), { after: async () => { await page.locator('.schedule-manager .info').waitFor(); await page.waitForLoadState('networkidle'); } });

            await say('Check that your own league’s season is picked. If it isn’t, choose it here.', { step: 1, lead: 0.3 });
            zoom(IMPORT);
            await click(page.locator('#seasonSelect'), { act: () => page.locator('#seasonSelect').selectOption({ label: 'Winter 2027 D League (Active)' }) });
            await say('It shows how many teams it found. You need an even number of teams.');
            await show(page.locator('.schedule-manager .info').first(), 2, { hover: false });

            await say('Drop the rink’s Excel file here, just as they sent it.', { step: 2, lead: 0.4 });
            zoom(UPLOAD, 0.6);
            await scrollTo(page.locator('.sched-dropzone'), 400);
            await dropFile(page.locator('.sched-dropzone'), FILE, path.basename(FILE), () => page.locator('.sched-file-chip').waitFor());
            await say('No file from the rink? Download this template and fill it in instead.', { lead: 0.4 });
            await show(page.locator('.sched-template-note a'), 2);

            await say('The site works out your weeks from the dates. The last three are for playoffs.', { step: 3, lead: 0.4 });
            await scrollTo(page.locator('.sched-parsed-stats'), 400);
            await show(page.locator('.sched-parsed-stats'), 2.4, { hover: false });
            await say('If it isn’t sure, it asks you. Here, the rink split one week over two Fridays.', { lead: 0.4 });
            await scrollTo(page.locator('.sched-ask'), 420);
            await show(page.locator('.sched-ask-text'), 2.6, { hover: false });
            await say('With ten teams, two games plus three is one full week. Press “Yes, one week”.', { lead: 0.4 });
            await click(button('Yes, one week'), { ready: 0.9 });
            await say('Now look down the list. If a week is wrong, press “Change weeks”.', { lead: 0.4 });
            await scrollTo(page.locator('.sched-wk-head'), 350);
            await scrollInside(weeks, weeks.locator('.sched-wk-row').nth(SPLIT - 2));
            await click(button('Change weeks'), { ready: 0.9 });
            await say('You can split a week, or join it with the next one. Then press “Done”.', { lead: 0.4 });
            await show(weeks.locator('.sched-wk-row').nth(SPLIT - 1).locator('.sched-wk-actions'), 1.8, { hover: false });
            await click(button('Done'), { ready: 0.95 });

            await say('Now press “Generate Schedule”.', { step: 4, lead: 0.3 });
            await scrollTo(page.locator('.sched-generate-btn'), 560);
            await click(page.locator('.sched-generate-btn'), { ready: 1, after: async () => { await page.locator('.sched-week').first().waitFor(); await quiet(); } });
            await say('The site sets every matchup, and shares out the early and late games.', { lead: 0.2 });
            await scrollTo(null);
            zoom(PANEL, 0.7);
            wait(0.5);
            await scrollTo(list, 170);
            zoom(LIST);
            await scrollInside(list, week(2), 0);

            await say('Nothing is saved yet, so take your time looking it over.', { step: 5, lead: 0.3 });
            await scrollInside(list, null);
            await scrollTo(page.locator('.sched-ctrl-bar'), 175);
            await show(page.locator('.sched-unsaved-tag'), 1.6, { hover: false });
            await say('You can change a time, a rink or a team right here in the list.', { lead: 0.3 });
            await scrollTo(list, 185);
            const time = week(1).locator('input[type=time]').first();
            await click(time, { spot: [0.14, 0.5] });
            await type('0615PM', { every: 0.16 });
            await say('A week split over two nights shows both dates.', { lead: 0.2 });
            await scrollInside(list, week(SPLIT), 0);
            await show(week(SPLIT).locator('.sched-night-head').last(), 1.8, { hover: false });
            await say('Playoff games say TBD for now. You fill those in after the regular season.', { lead: 0.3 });
            await scrollInside(list, week(12), 0);
            await show(week(12).locator('.sched-game-teams').first(), 1.6, { hover: false });

            await say('Happy with it? Press “Save Schedule”, then confirm.', { step: 6, lead: 0.2 });
            zoom(PANEL, 0.7);
            await scrollTo(page.locator('.sched-ctrl-bar'), 200);
            await click(page.locator('.sched-ctrl-primary'), { after: () => page.getByText('Save Schedule?').waitFor() });
            zoom(MIDDLE, 0.7);
            await click(button('Save Schedule').last(), { ready: 1, hover: false, after: async () => { await page.locator('.sched-saved-pill').waitFor({ timeout: 40000 }); await quiet(); } });
            await say('Saving can take a few seconds. Wait until it says “Saved”.', { lead: 0.2 });
            await scrollTo(page.locator('.sched-ctrl-bar'), 200);
            zoom(LIST, 0.7);
            await show(page.locator('.sched-saved-pill'), 1.8, { hover: false });
            await say('To change a game later, come back, edit it, and press “Save Changes”.', { lead: 0.4 });
            await scrollInside(list, week(1), 0);
            await scrollTo(list, 185);
            await show(week(1).locator('.sched-game-row').first(), 2, { hover: false });

            await say('Your games are on the public Schedule page right away.', { lead: 0.1 });
            await page.goto(SITE + '/schedule?theme=none');
            await page.waitForLoadState('networkidle');
            const league = page.locator('select').first();
            if (!/D/.test(await league.evaluate(e => e.selectedOptions[0]?.text || ''))) await league.selectOption({ label: 'D' });
            await page.waitForLoadState('networkidle');
            await page.waitForTimeout(500);
            await settle();
            zoom(FULL, 0.01);
            wait(0.6);
            await scrollTo(league, 110);
            zoom(PUBLIC, 0.8);
            wait(2.2);
        }
    });
})().catch(e => { console.error('STOPPED', e.message); process.exit(1); });
