import assert from 'node:assert/strict';
import test from 'node:test';
import { directions, rinkLabel } from '../src/hockey.mjs';
import { loadMember } from '../src/member.mjs';
import {
  canPractice,
  practiceTeams,
  changeGame,
  clockTime,
  minorLength,
  penaltyLengths,
  scenarios,
  totals,
} from '../src/scorebook.mjs';

test('every device targets the arena entrance and keeps the ice sheet on the card', () => {
  for (const platform of ['ios', 'android', 'web']) {
    const url = new URL(directions(platform));
    assert.equal(
      url.searchParams.get(platform === 'ios' ? 'daddr' : 'destination'),
      'Sun Prairie Ice Arena, 838 Grove Street, Sun Prairie, WI 53590',
    );
  }
  assert.equal(rinkLabel(), 'Sun Prairie Ice Arena');
  assert.equal(rinkLabel('Rink 2'), 'Sun Prairie Ice Arena · Rink 2');
});

test('goals count once as shots and editing jersey numbers preserves the score', () => {
  const start = scenarios[0].initial;
  const goal = { team: 0, period: '1', kind: 'Goal' };
  const scored = changeGame(start, { type: 'add', event: goal });
  const edited = changeGame(scored, {
    type: 'edit',
    index: 0,
    event: { ...goal, player: 12, assists: [7] },
  });
  const saved = changeGame(edited, { type: 'add', event: { team: 0, period: '2', kind: 'Shot' } });
  assert.deepEqual(totals(saved.events, 0), { goals: 1, shots: 2, minutes: 0, byPeriod: [1, 0, 0, 0] });
  assert.deepEqual(start.events, []);
});

test('penalties affect only the selected team minutes', () => {
  const game = changeGame(scenarios[1].initial, {
    type: 'add',
    event: { kind: 'Penalty', team: 1, period: '2', minutes: 4 },
  });
  assert.equal(totals(game.events, 0).minutes, 0);
  assert.equal(totals(game.events, 1).minutes, 4);
  assert.equal(totals(game.events, 1).shots, 1);
});

test('a minor is 3 minutes on the running clock and 2 once the clock stops', () => {
  const tied = scenarios[1].initial.events;
  const goal = { kind: 'Goal', team: 0, period: '2' };
  const upThree = [...tied, goal, goal, goal];
  const upFour = [...upThree, goal];
  assert.equal(minorLength('1', '2:00', tied), 3);
  assert.equal(minorLength('3', '3:01', tied), 3);
  assert.equal(minorLength('3', '3:00', tied), 2);
  assert.equal(minorLength('3', '0:45', upThree), 2);
  assert.equal(minorLength('3', '0:45', upFour), 3);
  assert.equal(minorLength('3', '', tied), 3);
  assert.equal(minorLength('3', null, tied), 3);
  assert.equal(minorLength('OT', '', tied), 2);
  assert.deepEqual(
    penaltyLengths.map(({ names }) => Object.keys(names).map(Number)),
    [[3, 6], [2, 4, 5], [10]],
  );
});

test('the final is locked until reopened and a correction reconciles period totals', () => {
  const final = scenarios[2].initial;
  const remove = { type: 'remove', index: 2 };
  assert.equal(changeGame(final, remove), final);
  const edited = changeGame(changeGame(final, { type: 'reopen' }), remove);
  const closed = changeGame(edited, { type: 'finish' });
  assert.equal(closed.final, true);
  assert.deepEqual(totals(closed.events, 0).byPeriod, [1, 0, 0, 0]);
  assert.equal(totals(closed.events, 1).goals, 1);
});

test('rink clock accepts short keypad input and enforces the league period limits', () => {
  assert.equal(clockTime('845', '2'), '8:45');
  assert.equal(clockTime('7', 'OT'), '0:07');
  assert.equal(clockTime('500', 'OT'), '5:00');
  assert.equal(clockTime('501', 'OT'), null);
  assert.equal(clockTime('2001', '1'), null);
  assert.equal(clockTime('160', '1'), null);
});

test('the two demo accounts share a game but only the assigned scorekeeper has scoring tools', async () => {
  const alex = await loadMember(null, { id: 100 });
  const jamie = await loadMember(null, { id: 101 });
  assert.deepEqual(
    jamie.teams.map((t) => [t.leagueCode, t.name]),
    [
      ['C', 'Ice Cats'],
      ['D', 'Foxes'],
    ],
  );
  const game = jamie.games.find((g) => g.id === 2);
  assert.equal(alex.games.find((g) => g.duty === 'goalie').id, game.id);
  assert.equal(game.duty, 'scorekeeper');
  assert.equal(canPractice(alex, 12), false);
  assert.equal(canPractice(jamie, 12), true);
  assert.equal(canPractice(jamie, 11), false);
  const { clubs } = await practiceTeams(null, '2');
  assert.equal(clubs[0].color, game.awayTeamColor);
  assert.equal(clubs[1].color, game.homeTeamColor);
  for (const scenario of scenarios) {
    for (const event of scenario.initial.events) {
      for (const id of [event.player, ...event.assists])
        assert.ok(clubs[event.team].players.some((p) => p.id === id));
    }
  }
});

test('fill-ins and commissioners can practice in their competition, referees stay read-only', () => {
  const member = (role, status = 'active') => ({
    memberships: [{ seasonId: 42, status, roles: [role] }],
  });
  assert.ok(canPractice(member('SCOREKEEPER'), 42));
  assert.ok(canPractice(member('LEAGUE_ADMIN'), 42));
  assert.ok(canPractice({ admin: true }, 42));
  assert.equal(canPractice(member('REF'), 42), false);
  assert.equal(canPractice(member('SCOREKEEPER', 'completed'), 42), false);
  assert.equal(canPractice(member('LEAGUE_ADMIN'), 43), false);
});

test('the picker follows team and season, keeps duplicate jerseys distinct and uses website colors', async (t) => {
  const rows = [
    { id: 81, teamId: 7, seasonId: 9, jerseyNumber: 0, firstName: 'Lee' },
    { id: 82, teamId: 7, seasonId: 9, jerseyNumber: 0, firstName: 'Ray' },
    { id: 83, teamId: 8, seasonId: 9, jerseyNumber: 0, firstName: 'Sam' },
    { id: 84, teamId: 7, seasonId: 8, jerseyNumber: 4 },
    { id: 85, teamId: 7, seasonId: 9, isActive: false },
  ];
  const responses = {
    '/games/3': { seasonId: 9, awayTeamId: 8, homeTeamId: 7 },
    '/teams?seasonId=9': [
      { id: 7, name: 'North', teamColor: 'Lt. Blu' },
      { id: 8, name: 'South', teamColor: '#620031' },
    ],
    '/players?teamId=7&seasonId=9': rows,
    '/players?teamId=8&seasonId=9': rows,
  };
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(options.method || 'GET', 'GET');
    return Response.json(responses[new URL(path).pathname + new URL(path).search]);
  });
  const {
    clubs: [away, home],
  } = await practiceTeams('https://local.test', '3');
  assert.equal(away.color, '#620031');
  assert.equal(home.color, '#ADD8E6');
  assert.deepEqual(
    away.players.map((p) => p.id),
    [83],
  );
  assert.deepEqual(
    home.players.map((p) => p.id),
    [81, 82],
  );
  assert.equal(home.players[0].number, 0);
});
