import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, competition, memberNotices, noticesFor, sections } from '../src/hockey.mjs';
import { preferredSeason, seasonForLeague } from '../../frontend/src/utils/leagueSelection.js';
import { fmtGameTime } from '../../frontend/src/utils/gameTime.js';
import {
  adminUrl,
  defaultSeason,
  loadMember,
  nextGame,
  personalGames,
  privacyUrl,
  sessionKey,
  simultaneousGames,
} from '../src/member.mjs';
import { gameById } from '../src/hockey.mjs';

test('C and D share a winter session but use different game IDs and teams', async () => {
  const { leagues, seasons } = await catalog();
  assert.deepEqual(
    leagues.map((l) => l.code),
    ['B', 'C', 'D', 'D2'],
  );
  const c = preferredSeason(seasons);
  const d = seasonForLeague(seasons, 'D', c, []);
  assert.equal(c.leagueCode, 'C');
  assert.equal(c.sessionId, d.sessionId);
  assert.notEqual(c.id, d.id);
  const groups = sections((await competition(null, c.id)).games);
  assert.deepEqual(
    groups.map((g) => g.title),
    ['Upcoming', 'Final scores'],
  );
  assert.equal(groups[1].data[0].homeScore, 1);
  const game = nextGame((await competition(null, d.id)).games);
  assert.equal(game.home, 'Comets');
  assert.equal(fmtGameTime('2026-12-06T03:15:00'), '9:15 PM');
});

test('empty B retains the league-wide feed and makes no game request', async () => {
  const { seasons } = await catalog();
  assert.equal(seasonForLeague(seasons, 'B', null, []), null);
  assert.deepEqual(await competition('unused', undefined), { games: [], teams: [] });
  assert.deepEqual(
    (await noticesFor(null, 1)).map((n) => n.id),
    [1],
  );
});

test('gateway feed keeps readable text and excludes another league', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://example.org/api/v1/announcements?activeOnly=true&leagueDefinitionId=3');
    return Response.json([
      { content: '<p>Doors&nbsp;open</p><p>West<br>entrance &amp; lobby</p>' },
      { leagueDefinitionId: 2, content: 'C only' },
      { leagueDefinitionId: 3, content: 'D only' },
    ]);
  });
  const notices = await noticesFor('https://example.org/api/v1', 3);
  assert.deepEqual(
    notices.map((n) => n.text),
    ['Doors open\nWest\nentrance & lobby', 'D only'],
  );
});

test('a failed live request stays visible as an error instead of switching to demo data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(competition('https://example.org/api/v1', 11), /503/);
});

test('D goalie game opens by stable ID while C remains the preferred feed', async () => {
  const member = await loadMember(null, { id: 100, preferred: 'C' });
  const { seasons } = await catalog();
  const next = nextGame(member.games);
  assert.equal(next.duty, 'goalie');
  assert.equal(next.leagueCode, 'D');
  assert.equal((await gameById(null, next.id)).home, 'Comets');
  assert.equal(defaultSeason(seasons, member).leagueCode, 'C');
  assert.equal(defaultSeason(seasons, { ...member, preferred: 'D' }).leagueCode, 'D');
  assert.notEqual(sessionKey({ sessionId: 0, id: 1 }), sessionKey({ sessionId: 0, id: 2 }));
});

test('two simultaneous games remain distinct, while player and staff duties on one game combine', () => {
  const first = {
    id: 1,
    seasonId: 12,
    homeTeamId: 7,
    status: 'scheduled',
    gameDate: '2026-12-10T01:00:00',
  };
  const other = { ...first, id: 2, seasonId: 13, gameDate: '2026-12-10T01:00:00Z' };
  const games = [first, other, { ...other, id: 3, status: 'cancelled' }];
  assert.deepEqual(simultaneousGames(games, first), [other]);
  const mine = personalGames(
    games,
    { seasonId: 12, leagueCode: 'D', teamIds: [7] },
    [{ seasonId: 12, gameId: 1, role: 'REF', status: 'CONFIRMED' }],
    100,
  );
  assert.equal(mine.length, 1);
  assert.equal(mine[0].duty, 'ref · player');
});

test('a past game without a score is not upcoming, but a game later today is', () => {
  const ids = Object.fromEntries(
    sections([
      { id: 1, status: 'scheduled', gameDate: '2021-01-01T02:00:00' },
      { id: 2, status: 'scheduled', gameDate: new Date().toISOString() },
      { id: 3, status: 'scheduled', gameDate: null },
      { id: 4, status: 'completed', gameDate: '2021-01-01T02:00:00' },
    ]).map((group) => [group.title, group.data.map((game) => game.id)]),
  );
  assert.deepEqual(ids, { Upcoming: [2, 3], 'Final scores': [4], 'No score recorded': [1] });
});

test('a live game remains first after puck drop and old scheduled games are skipped', () => {
  const games = [
    { status: 'scheduled', gameDate: '2021-01-01' },
    { status: 'in_progress', id: 9 },
    { status: 'scheduled', id: 10, gameDate: '2030-01-01' },
  ];
  assert.equal(nextGame(games, Date.UTC(2026, 0)).id, 9);
  assert.equal(
    nextGame(
      games.filter((g) => g.id !== 9),
      Date.UTC(2026, 0),
    ).id,
    10,
  );
});

test('staff-only schedule survives a failed league and an unpublished assignment', async (t) => {
  const data = {
    '/auth/profile': { username: 'test' },
    '/me/league-preference': { leagueCode: 'D' },
    '/me/memberships': [12, 13].map((seasonId, i) => ({
      seasonId,
      status: 'active',
      leagueCode: i ? 'C' : 'D',
      roles: ['GOALIE'],
      teamIds: [],
    })),
    '/shifts/my-assignments': [
      { seasonId: 12, gameId: 3, role: 'GOALIE', status: 'CONFIRMED', published: false },
    ],
    '/games?seasonId=12': [{ seasonId: 12, id: 3, status: 'scheduled' }],
    '/teams?seasonId=12': [],
  };
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.replace('gateway', '') in data
      ? Response.json(data[url.replace('gateway', '')])
      : new Response('', { status: 503 }),
  );
  const member = await loadMember('gateway', { id: 42, token: 'fixture' });
  assert.deepEqual(member.missing, ['C']);
  assert.equal(member.games[0].duty, 'goalie');
});

test('an expired token asks for a new sign-in even though the profile answers 400', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.endsWith('/auth/profile')
      ? new Response('', { status: 400 })
      : new Response('', { status: 401 }),
  );
  await assert.rejects(loadMember('gateway', { id: 1 }), { expired: true });
});

test('a denied or failed request keeps the account signed in', async (t) => {
  for (const status of [400, 403, 503]) {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
    await assert.rejects(loadMember('gateway', { id: 1 }), { expired: false, status });
  }
});

test('the opening league follows the website: saved choice, then membership, then C', () => {
  const seasons = ['B', 'C', 'D'].map((leagueCode, i) => ({
    id: i + 1,
    leagueCode,
    status: 'active',
    startDate: '2026-11-01',
  }));
  const member = (preferred, ...ids) => ({
    preferred,
    memberships: ids.map((seasonId) => ({
      seasonId,
      leagueCode: seasons[seasonId - 1].leagueCode,
      status: 'active',
    })),
  });
  assert.equal(defaultSeason(seasons, null).leagueCode, 'C');
  assert.equal(defaultSeason(seasons, member(null)).leagueCode, 'C');
  assert.equal(defaultSeason(seasons, member(null, 3)).leagueCode, 'D');
  assert.equal(defaultSeason(seasons, member('B', 3)).leagueCode, 'B');
  assert.equal(defaultSeason([], null), null);
});

test('only league admins get the website admin link, and never in the demo', () => {
  const gateway = 'https://league.example/api/v1';
  const member = (admin, ...roles) => ({ admin, memberships: [{ roles }] });
  assert.equal(adminUrl(gateway, member(true)), 'https://league.example/admin');
  assert.equal(adminUrl(gateway, member(false, 'LEAGUE_ADMIN')), 'https://league.example/admin');
  assert.equal(adminUrl(gateway, member(false, 'PLAYER', 'SCOREKEEPER')), null);
  assert.equal(adminUrl(gateway, null), null);
  assert.equal(adminUrl(undefined, member(true)), null);
});

test('a global admin is recognized from the sign-in token, the only place the gateway says so', async (t) => {
  const data = {
    // AuthDto.ProfileResponse has no account-wide role.
    '/auth/profile': { username: 'test', email: 'a@b.test', securityQuestion: null, staffRoles: [] },
    '/me/league-preference': { leagueCode: null },
    '/me/memberships': [],
    '/shifts/my-assignments': [],
  };
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(data[url.replace('gateway', '')]));
  const token = (roles) =>
    ['{}', JSON.stringify({ sub: '42', username: 'Zoë?>', roles }), 'signature']
      .map((part) => Buffer.from(part).toString('base64url'))
      .join('.');
  const admin = async (value) => (await loadMember('gateway', { id: 42, token: value })).admin;
  assert.equal(await admin(token(['ADMIN', 'USER'])), true);
  assert.equal(await admin(token(['USER'])), false);
  assert.equal(await admin('not-a-token'), false);
});

test('the privacy policy opens on the website the app is signed in to', () => {
  assert.equal(privacyUrl('https://league.example/api/v1'), 'https://league.example/privacy');
  assert.equal(privacyUrl(undefined), 'https://oldbuzzardhockey.com/privacy');
});

test('announcement links have readable labels and retain web destinations', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json([{ content: '<a href="https://example.org/rink">Rink map</a>' }]),
  );
  assert.deepEqual((await noticesFor('gateway', 1))[0].links, [
    { label: 'Rink map', url: 'https://example.org/rink' },
  ]);
});

test('member overview shows the roster team rank and the result from that team’s side', async () => {
  const member = await loadMember(null, { id: 100 });
  assert.deepEqual(
    member.teams.map((t) => [t.name, t.rank, t.leagueCode]),
    [
      ['North Stars', 1, 'C'],
      ['Foxes', 3, 'D'],
    ],
  );
  assert.equal(member.games.find((g) => g.id === 6).outcome, 'Win');
  assert.equal(member.games.find((g) => g.id === 5).duty, 'player');
  assert.equal(member.games.find((g) => g.id === 4).outcome, 'Loss');
  assert.equal(member.games.find((g) => g.id === 2).outcome, undefined);
});

test('personal news merges assigned leagues once and respects a single-league or empty filter', async () => {
  for (const [audience, expected] of [
    ['2,3', [1, 2, 3]],
    ['3', [1, 3]],
    ['', [1]],
  ]) {
    const feed = await memberNotices(null, audience);
    assert.equal(feed.partial, false);
    assert.deepEqual(
      feed.rows.map((row) => row.id),
      expected,
    );
  }
});

test('a single unavailable league still leaves the other member notices readable', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.endsWith('=2') ? Response.json([{ id: 1 }]) : new Response('', { status: 503 }),
  );
  const feed = await memberNotices('gateway', '2,3');
  assert.equal(feed.partial, true);
  assert.deepEqual(
    feed.rows.map((row) => row.id),
    [1],
  );
});

test('the store app is the real league under its permanent ID', (t) => {
  const config = createRequire(import.meta.url)('../app.config.js');
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
  const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  process.env = { ...saved, ...eas.build.store.env };
  const store = config({ config: app });
  assert.equal(store.name, 'OBHL');
  assert.equal(store.android.package, 'org.oldbuzzardleague.obhl');
  assert.equal(store.ios.bundleIdentifier, 'org.oldbuzzardleague.obhl');
  delete process.env.EXPO_PUBLIC_API_BASE_URL;
  assert.throws(() => config({ config: app }), /needs EXPO_PUBLIC_API_BASE_URL/);
  process.env.OBHL_VARIANT = 'stroe';
  assert.throws(() => config({ config: app }), /Unknown OBHL_VARIANT/);
});
