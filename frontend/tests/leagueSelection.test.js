import test from 'node:test';
import assert from 'node:assert/strict';
import { assignedLeagueCodes, defaultLeagueOrder, defaultSeason, leaguePriority, membershipLeagueCode, preferredSeason,
    canOpenAdminTool, publicScope, rememberedSeason, scopedUser, seasonForLeague } from '../src/utils/leagueSelection.js';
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

// One calendar session in which every league is active (the Fall 2026 shape once B/D/D2 go live).
const fall = ['B', 'C', 'D', 'D2'].map((leagueCode, i) => ({
    id: 10 + i, sessionId: 15, leagueCode, startDate: '2026-09-01', isActive: true, status: 'active', type: 'LEAGUE' }));
const summerC = { id: 9, sessionId: 14, leagueCode: 'C', startDate: '2026-05-01', isActive: false, status: 'completed', type: 'LEAGUE' };
const allSeasons = [...fall, summerC];
const member = (seasonId, leagueCode, status = 'active') => ({ seasonId, leagueCode, status, roles: ['PLAYER'] });

test('a signed-out first visit has no league, even with every league active in one session', () => {
    assert.equal(preferredSeason(fall).leagueCode, 'B', 'priority order alone would drop guests into B');
    assert.deepEqual(publicScope({ seasons: allSeasons }), { leagueCode: null, season: null });
    assert.deepEqual(publicScope({ seasons: allSeasons, pick: { league: null, seasonId: null } }), { leagueCode: null, season: null });
});

test('a picked league shows its current season, and a picked session of it sticks', () => {
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: 'D' } }).season.id, 12);
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: 'C' } }).season.id, 11);
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: 'C', seasonId: 9 } }).season.id, 9);
    // A session of another league is ignored rather than changing the league.
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: 'D', seasonId: 9 } }).season.id, 12);
});

test('a league with no seasons is a valid pick; an unknown code is not', () => {
    assert.deepEqual(publicScope({ seasons: [summerC], pick: { league: 'D2' } }), { leagueCode: 'D2', season: null });
    assert.deepEqual(publicScope({ seasons: allSeasons, pick: { league: 'Z' } }), { leagueCode: null, season: null });
});

test('a season id stored by the first multi-league release counts as its league, at its current season', () => {
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: '9' } }).season.id, 11);
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: '13' } }).leagueCode, 'D2');
    assert.equal(publicScope({ seasons: allSeasons, pick: { league: '999' } }).leagueCode, null);
});

test('signed in: saved default league, then membership league, then C', () => {
    const scope = (memberships, preferredCode, extra = {}) =>
        publicScope({ seasons: allSeasons, memberships, preferredCode, signedIn: true, ...extra });
    assert.equal(scope([member(11, 'C')], 'D2').season.id, 13);
    assert.equal(scope([member(12, 'D')], null).season.id, 12);
    assert.equal(scope([member(11, 'C')], null).season.id, 11, 'C members still land on C');
    assert.equal(scope([], null).season.id, 11, 'no preference or membership (e.g. an admin) lands on C, not B');
    assert.equal(scope([member(9, 'C')], null).season.id, 11, 'a past C member lands on C\'s current season');
    assert.equal(scope([member(12, 'D', 'inactive')], null).leagueCode, 'C');
    // The member's own pick this visit still wins over their default.
    assert.equal(scope([member(11, 'C')], 'C', { pick: { league: 'B' } }).leagueCode, 'B');
});

test('a member restricted to their own leagues never defaults outside them', () => {
    const scope = (memberships, preferredCode, pick) => publicScope({ seasons: allSeasons, memberships, preferredCode, pick,
        signedIn: true, allowedCodes: assignedLeagueCodes(memberships) });
    assert.equal(scope([member(12, 'D')], 'C').leagueCode, 'D', 'a stale preference outside their leagues is skipped');
    assert.equal(scope([member(12, 'D')], null, { league: 'B' }).leagueCode, 'D', 'a pick outside their leagues is ignored');
});

test('membership league prefers the active session, then the latest membership', () => {
    assert.equal(membershipLeagueCode(allSeasons, [member(9, 'C'), member(12, 'D')]), 'D');
    assert.equal(membershipLeagueCode(allSeasons, [member(9, 'C')]), 'C');
    assert.equal(membershipLeagueCode(allSeasons, [member(11, 'C'), member(12, 'D')]), 'C');
    assert.equal(membershipLeagueCode(allSeasons, []), null);
    assert.deepEqual(defaultLeagueOrder(allSeasons, [member(12, 'D')], 'D2'), ['D2', 'D', 'C']);
    assert.deepEqual(defaultLeagueOrder(allSeasons, [], 'nope'), ['C']);
});

test('the working competition skips a default league with no seasons', () => {
    assert.equal(defaultSeason(allSeasons, [], null).id, 11);
    assert.equal(defaultSeason(allSeasons, [member(12, 'D')], null).id, 12);
    assert.equal(defaultSeason([fall[0], fall[2]], [member(12, 'D')], 'D2').id, 12, 'an empty saved league falls through to the membership league');
    assert.equal(defaultSeason([fall[0]], [], 'D2').id, 10, 'with no default league to use, any competition beats none');
    assert.equal(defaultSeason([], [], 'C'), null);
});

test('a commissioner can always reach the draft, and the rest only in their own league', () => {
    const elsewhere = { roles: ['USER'], commissions: ['B'] };
    assert.equal(canOpenAdminTool(elsewhere, 'draft'), true);
    assert.equal(canOpenAdminTool(elsewhere, 'draft-skate'), true);
    assert.equal(canOpenAdminTool(elsewhere, 'teams'), false);
    const inLeague = { roles: ['USER', 'LEAGUE_ADMIN'], commissions: ['B'] };
    assert.equal(canOpenAdminTool(inLeague, 'teams'), true);
    assert.equal(canOpenAdminTool(inLeague, '/admin/schedule'), true);
    assert.equal(canOpenAdminTool(inLeague, 'users'), false);
    assert.equal(canOpenAdminTool({ roles: ['USER'], commissions: [] }, 'draft'), false);
    assert.equal(canOpenAdminTool({ roles: ['USER'], commissions: [] }, 'draft-skate'), false);
    assert.equal(canOpenAdminTool({ roles: ['ADMIN'] }, 'users'), true);
    assert.equal(canOpenAdminTool(null, 'draft'), false);
});
test('a season kept from an earlier visit is let go once it is over', () => {
    const list = [{ id: 1, status: 'completed' }, { id: 2, status: 'active' }];
    assert.equal(rememberedSeason(list, { saved: '2' }).id, 2);
    assert.equal(rememberedSeason(list, { saved: '1' }), null);
    // Opened on purpose in this tab, so a reload keeps it.
    assert.equal(rememberedSeason(list, { tab: '1', saved: '2' }).id, 1);
    assert.equal(rememberedSeason(list, { tab: null, saved: null }), null);
});
