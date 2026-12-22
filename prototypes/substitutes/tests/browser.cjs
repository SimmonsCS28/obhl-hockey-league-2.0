/* Browser acceptance for the synthetic loopback server. See evidence/README.md. */
'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium, webkit } = require('playwright');
const [raw, dest] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(raw || '') || !dest)
  throw Error('Supply the loopback server and an empty evidence directory.');
const origin = new URL(raw).origin,
  out = path.resolve(dest);
fs.mkdirSync(out, { recursive: true });
if (fs.readdirSync(out).length)
  throw Error('Evidence destination must be empty.');
const reports = [],
  unexpected = [],
  errors = [],
  actions = [];
(async () => {
  const browser = process.env.OBHL_TEST_BROWSER === 'chrome'
    ? await chromium.launch({ channel: 'chrome' })
    : await webkit.launch();
  async function run(label, viewport, work) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
      recordVideo: { dir: out, size: viewport },
    });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : (unexpected.push('external app request'), route.abort()),
    );
    const p = await context.newPage();
    p.setDefaultTimeout(7500);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (/^\/(site|fonts)\//.test(path) && response.status() >= 400)
        errors.push('Missing packaged site asset ' + path);
    });
    p.on('request', (r) => {
      if (r.method() !== 'POST') return;
      const data = r.postDataJSON(),
        endpoint = new URL(r.url()).pathname;
      assert(
        Object.keys(data).every((k) =>
          (endpoint === '/api/login'
            ? ['persona']
            : [
                'action',
                'kind',
                'candidateIds',
                'offerId',
                'team',
                'response',
                'confirmation',
              ]
          ).includes(k),
        ),
      );
      if (endpoint === '/api/action') actions.push(label + ' · ' + data.action);
    });
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const read = async () =>
      p.evaluate(async () => (await fetch('/api/state')).json());
    const hold = (ms = 700) => p.waitForTimeout(ms);
    const check = (description, result) => {
      assert.ok(result, description);
      reports.push(description);
    };
    async function login(id, initial = false) {
      if (!initial) {
        if (!(await btn('Change account').isVisible())) await btn('Menu').click();
        await btn('Change account').click();
      }
      await p.getByLabel('Fictional account').selectOption(id);
      const changed = p.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/login',
      );
      await btn(initial ? 'Enter workspace' : 'Switch account').click();
      await changed;
      await p.waitForFunction(
        () =>
          !!document.querySelector('#who span') &&
          !document.querySelector('form#login'),
      );
      assert.equal((await read()).me.id, id);
    }
    async function step(name, extra) {
      const [res] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.request().method() === 'POST' &&
            new URL(r.url()).pathname === '/api/action',
        ),
        (extra || btn(name)).click(),
      ]);
      assert.equal(
        res.status(),
        200,
        'Action ' + name + ' failed: ' + (await res.text()).slice(0, 250),
      );
      await p.waitForFunction(
        () => !document.querySelector('#who button:disabled'),
      );
      await hold(380);
      return read();
    }
    async function shot(name, scope) {
      await p.evaluate(() => document.fonts.ready);
      await hold();
      if (scope) {
        await scope.scrollIntoViewIfNeeded();
        await scope.screenshot({ path: path.join(out, name + '.png') });
      } else await p.screenshot({ path: path.join(out, name + '.png') });
    }
    const browse = async (t) => {
      await btn('Skater invitations').click();
      await p.getByLabel('Requesting team', { exact: true }).selectOption(t);
    };
    const card = (name) =>
      p
        .locator('article.candidate')
        .filter({ has: p.getByRole('heading', { name, exact: true }) });
    const W = (s, t) => s.playersByTeam[t],
      T = (s, t) => s.attendance.teams.find((v) => v.id === t);
    const get = async (href) => {
      const r = await p.request.get(origin + href, { maxRedirects: 0 });
      return [r.status(), r.headers()['content-type'] || ''];
    };
    try {
      await p.goto(origin);
      await work({
        p,
        btn,
        read,
        hold,
        check,
        login,
        step,
        shot,
        browse,
        card,
        W,
        T,
        get,
      });
    } finally {
      const vid = p.video();
      await context.close();
      if (vid)
        await fs.promises.rename(
          await vid.path(),
          path.join(out, label + '.webm'),
        );
    }
  }
  const desktop = { width: 1250, height: 900 },
    phone = { width: 390, height: 844 };
  try {
    await run(
      'goalie',
      desktop,
      async ({ p, btn, read, hold, check, login, step, shot, get }) => {
        await login('sick', true);
        let s = await step('Open goalie coverage');
        check(
          'Assigned goalie reported sick and started one offer',
          s.workflows.goalie.status === 'offering',
        );
        await login('coord');
        s = await read();
        const w = s.workflows.goalie,
          cs = w.candidates;
        check(
          'Goalie workflow independently ranked exact matches across leagues before a same-league non-match',
          cs.map((c) => c.rating).join(',') === '6,6,5' &&
            w.offeredTo === cs[0].name &&
            !!w.preview?.body,
        );
        await shot('goalie-offer');
        await login(cs[0].id);
        await p.goto(origin + '/?inbox=goalie');
        await btn('Pass on offer').waitFor();
        const email = await p
          .getByRole('link', { name: 'Download local email sample' })
          .first()
          .getAttribute('href');
        const [status, mime] = await get(email);
        assert.equal(status, 200);
        assert(mime.includes('message/rfc822'));
        await shot('goalie-inbox', p.locator('#inbox'));
        await step('Pass on offer');
        await login('coord');
        const remaining = await p.locator('#pool h3').allTextContents();
        const assigned = p.locator('aside dt').filter({ hasText: /^Assigned goalie$/ }).locator('..').locator('dd');
        check(
          'After a pass only the next two goalies remain in the pool and the game slot is open',
          remaining.join('|') === cs.slice(1).map(c => c.name).join('|') && await assigned.innerText() === 'Open',
        );
        await shot('goalie-after-pass', p.locator('#pool'));
        await login(cs[1].id);
        check(
          'Sample email was readable only by its recipient',
          (await get(email))[0] === 404,
        );
        s = await step('Accept this offer');
        check(
          'First goalie passed and second goalie accepted for one game',
          s.workflows.goalie.filledBy === cs[1].name,
        );
        await login('coord');
        check(
          'The game sheet names the confirmed replacement and closes the offer pool',
          await assigned.innerText() === cs[1].name && await p.locator('#pool').count() === 0,
        );
        await shot('goalie-confirmed');
        await hold(700);
      },
    );
    await run(
      'attendance',
      phone,
      async ({ p, btn, read, hold, check, login, step, shot, T }) => {
        await login('h7', true);
        let s = await read();
        assert.equal(
          s.attendance.myResponse,
          'no-reply',
          'Use a fresh server data directory.',
        );
        check(
          'An unanswered RSVP presents exactly Going and Out',
          (await p.locator('.rsvp-actions button').allTextContents()).join('|') ===
            'Going|Out',
        );
        await p.evaluate(() => document.fonts.ready);
        check(
          'Player dashboard loads the league bird and both local Saira families',
          await p.evaluate(() => document.querySelector('.obi-brand-logo').naturalWidth > 0 &&
            !!document.querySelector('.dash-banner .dash-name') &&
            ['Saira', 'Saira Condensed'].every((family) =>
              [...document.fonts].some((font) => font.family.replace(/["']/g, '') === family && font.status === 'loaded'))),
        );
        await shot('member-next-game');
        s = await step('Going');
        check(
          'Member one-tap Going raised the home attendance from six to seven',
          s.attendance.myResponse === 'going' &&
            T(s, 'home').skatingCount === 7,
        );
        await p.reload();
        await btn('Going').waitFor();
        check(
          'Going persisted after reload on the signed-in member’s game card',
          (await btn('Going').getAttribute('aria-pressed')) === 'true' &&
            (await p.locator('#rsvp-saved').textContent()) === 'Saved · Going',
        );
        check(
          'Member sees no GM roster or substitution approval controls',
          (await p.locator('.roster-lines,#pool,.vote-row').count()) === 0,
        );
        check(
          'Member card fits the 390 px viewport',
          await p.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        );
        await shot('member-going');
        s = await step('Out');
        check(
          'Member can change RSVP to Out and the board returns to six going',
          s.attendance.myResponse === 'out' && T(s, 'home').skatingCount === 6,
        );
        await hold(800);
      },
    );
    await run(
      'player',
      desktop,
      async ({
        p,
        btn,
        read,
        hold,
        check,
        login,
        step,
        shot,
        browse,
        card,
        W,
        T,
      }) => {
        await login('home', true);
        let s = await read();
        check(
          'GM roster distinguishes Going, Out and No reply beside each named skater',
          [...new Set(await p.locator('.roster-lines .reply').allTextContents())].sort().join('|') ===
            'Going|No reply|Out',
        );
        await shot('gm-attendance');
        check(
          'Home GM sees the named roster and aggregate opponent attendance',
          T(s, 'home').roster?.length === 8 &&
            !T(s, 'away').roster?.length &&
            (await p.locator('.roster-lines').count()) === 1,
        );
        await browse('home');
        s = await step('Invite matching skaters');
        const cs = W(s, 'home').candidates;
        assert.deepEqual(
          new Set(cs.map((c) => c.id)),
          new Set(['pat', 'jamie', 'riley']),
        );
        assert(cs.every((c) => c.rating === 6));
        check(
          'Exact-rating invite wave includes same, higher and lower leagues and excludes the rating-five skater',
          new Set(cs.map((c) => c.league)).size === 3,
        );
        check(
          'New invitations do not expose a candidate approval button before interest',
          (await p.locator('[data-act=approve]').count()) === 0,
        );
        await login('pat');
        await btn('I’m interested').waitFor();
        await shot('player-invitation', p.locator('#inbox'));
        await step('I’m interested');
        await login('h7');
        await step('Going');
        await login('home');
        await browse('home');
        s = await read();
        check(
          'A volunteer is interested but approval and field-forfeit are unavailable at seven skaters',
          T(s, 'home').skatingCount === 7 &&
            W(s, 'home').candidates.some(
              (c) => c.id === 'pat' && c.interest === 'interested',
            ) &&
            (await p
              .locator('[data-act=approve],[data-act=forfeit-preview]')
              .count()) === 0,
        );
        await shot('seven-blocks-approval');
        await login('h7');
        await step('Out');
        await login('home');
        await browse('home');
        const pat = W(await read(), 'home').candidates.find(
          (c) => c.id === 'pat',
        );
        s = await step('Approve ' + pat.name);
        check(
          'One GM approval leaves the volunteer unplaced',
          W(s, 'home').candidates.find((c) => c.id === 'pat').homeDecision ===
            'approved' && T(s, 'home').skatingCount === 6,
        );
        await login('pat');
        await btn('Withdraw interest').waitFor();
        await shot('withdraw-interest', p.locator('#inbox'));
        await step('Withdraw interest');
        await login('away');
        await browse('home');
        s = await read();
        const withdrawn = W(s, 'home').candidates.find((c) => c.id === 'pat');
        check(
          'Withdrawal clears the first signature and removes the GM approval control without filling a seat',
          withdrawn.interest === 'passed' && withdrawn.homeDecision === 'pending' &&
            T(s, 'home').skatingCount === 6 && await btn('Approve ' + pat.name).count() === 0,
        );
        await shot('gm-withdrawn', card(pat.name));
        await login('pat');
        await step('I’m interested');
        await login('home');
        await browse('home');
        s = await step('Approve ' + pat.name);
        check('Renewed interest needs two fresh signatures', T(s, 'home').skatingCount === 6);
        await login('away');
        await browse('home');
        await shot('gm-reviews-interest', p.locator('#pool'));
        s = await step('Approve ' + pat.name);
        check(
          'Both game GMs approved the interested volunteer and brought home skating attendance to seven',
          T(s, 'home').skatingCount === 7 &&
            W(s, 'home').candidates.find((c) => c.id === 'pat').interest ===
              'filled' &&
            !s.game.outcome,
        );
        await p.evaluate(() => scrollTo(0, 0));
        await shot('player-confirmed');
        await login('pat');
        await p.locator('#inbox').waitFor();
        check('A confirmed skater has no withdrawal or interest control on the invitation',
          await p.locator('#inbox [data-act="pass"], #inbox [data-act="interested"]').count() === 0);
        await hold();
      },
    );
    await run(
      'forfeit',
      desktop,
      async ({
        p,
        btn,
        read,
        hold,
        check,
        login,
        step,
        shot,
        browse,
        card,
        W,
        T,
      }) => {
        await login('away', true);
        await browse('away');
        await step('Invite matching skaters');
        await login('jamie');
        const invites = p
          .locator('#inbox article')
          .filter({
            has: p.getByRole('heading', {
              name: 'Interested in playing defense for the Otters?',
              exact: true,
            }),
          })
          .filter({ has: btn('I’m interested') });
        await step(
          'I’m interested',
          invites.first().getByRole('button', { name: 'I’m interested' }),
        );
        await login('home');
        await browse('away');
        const jamie = W(await read(), 'away').candidates.find(
          (c) => c.id === 'jamie',
        );
        let s = await step('Deny ' + jamie.name);
        check(
          'A recorded GM denial leaves the game outcome and attending count unchanged',
          !s.game.outcome &&
            T(s, 'away').skatingCount === 5 &&
            W(s, 'away').candidates.find((c) => c.id === 'jamie')
              .homeDecision === 'denied',
        );
        await login('away');
        await browse('away');
        const review = () =>
          card(jamie.name).getByRole('button', {
            name: 'Review forfeit option',
          });
        await step('Review forfeit option', review());
        await btn('Cancel and keep game result').click();
        check(
          'Short team GM can cancel a forfeit preview without recording an outcome',
          !(await read()).game.outcome &&
            (await p.locator('#forfeit-box').count()) === 0,
        );
        await step('Review forfeit option', review());
        await shot('forfeit-confirmation', p.locator('#forfeit-box'));
        s = await step('Field ' + jamie.name + ' and forfeit');
        check(
          'Separate named confirmation recorded an Otters forfeit loss, Herons win and a distinct volunteer appearance',
          s.game.outcome?.loser === 'Otters' &&
            s.game.outcome?.winner === 'Herons' &&
            W(s, 'away').candidates.find((c) => c.id === 'jamie').interest ===
              'forfeitAppearance',
        );
        await p.evaluate(() => scrollTo(0, 0));
        await shot('forfeit-recorded');
        await hold(700);
        await login('h7');
        s = await step('Going');
        check(
          'A rostered player can still update attendance after the game forfeit without reversing its result',
          s.attendance.myResponse === 'going' &&
            s.game.outcome?.loser === 'Otters',
        );
      },
    );
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(out, 'results.json'),
      JSON.stringify(
        {
          checks: reports,
          actions,
          unexpectedExternalRequests: unexpected.length,
          browserErrors: errors.length,
        },
        null,
        2,
      ) + '\n',
    );
    console.log(reports.join('\n'));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
