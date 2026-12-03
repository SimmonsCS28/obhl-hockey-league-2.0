import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, gamesFor, noticesFor, sections } from '../hockey.mjs';
import { preferredSeason, seasonForLeague } from '../../frontend/src/utils/leagueSelection.js';
import { fmtGameTime } from '../../frontend/src/utils/gameTime.js';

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
  const groups = sections(await gamesFor(null, c.id));
  assert.deepEqual(
    groups.map((g) => g.title),
    ['Upcoming', 'Final scores'],
  );
  assert.equal(groups[1].data[0].homeScore, 1);
  const [game] = await gamesFor(null, d.id);
  assert.equal(game.home, 'Comets');
  assert.equal(fmtGameTime(game.gameDate), '9:15 PM');
});

test('empty B retains the league-wide feed and makes no game request', async () => {
  const { seasons } = await catalog();
  assert.equal(seasonForLeague(seasons, 'B', null, []), null);
  assert.deepEqual(await gamesFor('unused', undefined), []);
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
  await assert.rejects(gamesFor('https://example.org/api/v1', 11), /503/);
});
