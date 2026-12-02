import test from 'node:test';
import assert from 'node:assert/strict';
import { assignedLeagueCodes, leaguePriority, preferredSeason, scopedUser, seasonForLeague } from '../src/utils/leagueSelection.js';
const seasons = [
    { id: 1, sessionId: 1, leagueCode: 'C', startDate: '2026-11-01', isActive: true },
    { id: 2, sessionId: 1, leagueCode: 'D', startDate: '2026-11-01', isActive: true },
    { id: 3, sessionId: 2, leagueCode: 'C', startDate: '2026-06-01', isActive: false },
];
const memberships = [
    { seasonId: 2, status: 'active', roles: ['PLAYER', 'GOALIE', 'REF'], teamIds: [20] },
    { seasonId: 3, status: 'active', roles: ['PLAYER'], teamIds: [30] },
];
test('current membership wins over an older league and list ordering', () => {
    assert.equal(preferredSeason(seasons, memberships).id, 2);
});
test('guests can browse C and changing to a past session retains valid choices', () => {
    assert.equal(preferredSeason(seasons).id, 1);
    assert.equal(preferredSeason([seasons[2]], memberships).id, 3);
});
test('roles and team never leak between leagues; global legacy roles are ignored', () => {
    const user = { id: 1, roles: ['REF', 'GM'], teamId: 99 };
    assert.deepEqual(scopedUser(user, memberships, 1).roles, ['USER']);
    assert.equal(scopedUser(user, memberships, 1).teamId, null);
    assert.ok(scopedUser(user, memberships, 2).roles.includes('REFEREE'));
    assert.equal(scopedUser(user, memberships, 2).teamId, 20);
});
test('inactive membership grants no roles and admin remains global', () => {
    const disabled = memberships.map(m => ({ ...m, status: 'inactive' }));
    assert.deepEqual(scopedUser({ roles: ['USER'] }, disabled, 2).roles, ['USER']);
    assert.deepEqual(scopedUser({ roles: ['ADMIN'] }, [], 2).roles, ['USER', 'ADMIN']);
});
test('defaults within the active session follow B, C, D among assigned active leagues', () => {
    const b = { ...seasons[0], id: 4, leagueCode: 'B', startDate: '2026-10-30' };
    const options = [seasons[1], seasons[0], b];
    const assigned = options.map(s => ({ seasonId: s.id, status: 'active' }));
    assert.equal(preferredSeason(options, assigned).leagueCode, 'B');
    assigned[2].status = 'inactive';
    assert.equal(preferredSeason(options, assigned).leagueCode, 'C');
    assert.equal(preferredSeason(options, [assigned[0]]).leagueCode, 'D');
});

test('league choices deduplicate active assignments in B, C, D, D2 order', () => {
    assert.deepEqual(leaguePriority, ['B', 'C', 'D', 'D2']);
    const memberships = ['D2', 'D', 'C', 'D'].map(leagueCode => ({ leagueCode, status: 'active' }));
    memberships.push({ leagueCode: 'B', status: 'inactive' });
    assert.deepEqual(assignedLeagueCodes(memberships), ['C', 'D', 'D2']);
    assert.deepEqual(assignedLeagueCodes([]), []);
});

test('switching to an empty league yields no competition and switching back retains a shared session', () => {
    assert.equal(seasonForLeague(seasons, 'B', seasons[0], []), null);
    assert.equal(seasonForLeague(seasons, 'D2', seasons[1], []), null);
    assert.equal(seasonForLeague(seasons, 'D', seasons[0], []), seasons[1]);
    assert.equal(seasonForLeague(seasons, 'C', null, []), seasons[0]);
});
