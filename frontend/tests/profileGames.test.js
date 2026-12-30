import test from 'node:test';
import assert from 'node:assert/strict';
import { profileGames, withTeamName } from '../src/utils/profileGames.js';

test('My Week combines team schedules and completed scores and filters both by league', () => {
    const game = (id, day, status) => ({ id, gameDate: `2026-12-${day}T19:00:00`, status });
    const entry = (id, leagueName, schedule) => ({ season: { id, leagueName }, dashboard: { team: { id: id * 10 }, schedule } });
    const data = [entry(1,'C League',[game(1, '14','scheduled'),game(2,'01','completed')]),
        entry(2,'D League',[game(3,'12','scheduled'),game(4,'02','completed'), game(5,'16','cancelled')])];
    const now = Date.parse('2026-12-03T00:00:00Z');
    const all = profileGames(data,null,now);
    assert.deepEqual(all.upcoming.map(g => g.id),[3,1]);
    assert.deepEqual(all.scores.map(g => [g.id,g.playerTeamId]),[[4,20],[2,10]]);
    const d = profileGames(data,2,now);
    assert.deepEqual(d.upcoming.map(g => g.id),[3]);
    assert.deepEqual(d.scores.map(g => g.league),['D League']);
});

test('a renamed team has its new name everywhere, and nothing else changes', () => {
    const other = { id: 9, name: 'Team 4' };
    const before = [
        { season: { id: 1 }, dashboard: { team: { id: 4, name: 'Team 4', teamColor: 'Red' }, jersey: 17 }, teams: [{ id: 4, name: 'Team 4' }, other] },
        { season: { id: 2 }, dashboard: { team: null }, teams: [other] },
        { season: { id: 3 }, failed: true },
    ];
    const after = withTeamName(before, 4, 'Red Foxes');
    assert.deepEqual(after[0].dashboard, { team: { id: 4, name: 'Red Foxes', teamColor: 'Red' }, jersey: 17 });
    assert.deepEqual(after[0].teams, [{ id: 4, name: 'Red Foxes' }, other]);
    assert.deepEqual(after.slice(1), before.slice(1));
    assert.equal(before[0].dashboard.team.name, 'Team 4');
});
