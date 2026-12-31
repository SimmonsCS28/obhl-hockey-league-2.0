import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesFilters, roleBadges } from '../src/utils/accountRoles.js';

const casey = {
    firstName: 'Casey', lastName: 'Morgan', username: 'casey', email: 'casey@example.test', isActive: true, mustChangePassword: false,
    role: 'USER', roles: ['USER'], leagueRoles: { SCOREKEEPER: ['C', 'D'], LEAGUE_ADMIN: ['D'] }
};
const texts = (user) => roleBadges(user).map(badge => badge.text);

test('the Roles column says what somebody does in which league', () => {
    assert.deepEqual(texts(casey), ['User', 'Commissioner · D', 'Scorekeeper · C, D']);
    assert.deepEqual(texts({ role: 'ADMIN', roles: [] }), ['Admin']);
    assert.deepEqual(texts({ roles: ['USER', 'REF', 'GOALIE'], leagueRoles: { REF: ['C'] } }), ['User', 'Goalie', 'Referee · C'], 'an old site-wide role is not listed twice');
});

test('the Role filter finds league roles as well as site-wide ones', () => {
    for (const role of ['all', 'USER', 'SCOREKEEPER', 'LEAGUE_ADMIN']) assert.ok(matchesFilters(casey, { role }), role);
    for (const role of ['ADMIN', 'REF', 'GM']) assert.ok(!matchesFilters(casey, { role }), role);
});

test('turned-off accounts show under Inactive and All', () => {
    const off = { ...casey, isActive: false };
    assert.deepEqual(['active', 'inactive', 'all'].map(status => matchesFilters(off, { status })), [false, true, true]);
    assert.deepEqual(['active', 'inactive', 'all'].map(status => matchesFilters(casey, { status })), [true, false, true]);
    assert.ok(matchesFilters({ ...casey, isActive: null }, { status: 'inactive' }), 'nobody can sign in to one with no status');
});

test('search finds every word, in any order, and works with the other filters', () => {
    for (const search of ['', '  ', 'morgan casey', 'CASEY@ex']) assert.ok(matchesFilters(casey, { search }), search);
    assert.ok(!matchesFilters(casey, { search: 'casey ashby' }));
    assert.ok(!matchesFilters(casey, { search: 'casey', password: 'required' }));
    assert.ok(matchesFilters(casey, { search: 'casey', password: 'not_required', role: 'SCOREKEEPER', status: 'active' }));
});
