import assert from 'node:assert/strict';
import test from 'node:test';
import { afterJoin, signInLine, staffLine, statLine } from '../src/components/samePersonText.js';

const side = (more) => ({
    email: 'pat@example.com', hasAccount: true, lastSignIn: null, goals: 0, assists: 0, inNet: 0, refereed: 0,
    scorekept: 0, staffRoles: [], ...more
});

test('a missing sign-in is not called never', () => {
    assert.equal(signInLine(side({ hasAccount: false })), 'No account');
    assert.equal(signInLine(side()), 'Has an account, no sign-in on record');
    assert.equal(signInLine(side({ lastSignIn: '2026-11-15' })), 'Last signed in Nov 15, 2026');
});

test('only what they did is listed', () => {
    assert.equal(statLine(side()), '');
    assert.equal(statLine(side({ goals: 1, assists: 14, inNet: 1, refereed: 32 })), '1 goal, 14 assists, 1 game in net, 32 games refereed');
    assert.equal(staffLine(side({ staffRoles: ['GOALIE', 'REF', 'LEAGUE_ADMIN'] })), 'goalie, referee, commissioner');
});

test('joining says what happens to the sign-in', () => {
    const old = side({ email: 'old@example.com' });
    assert.match(afterJoin(side(), old), /^They keep signing in with pat@example\.com\. The other account is switched off\./);
    assert.match(afterJoin(side(), { ...old, hasAccount: false }), /^They keep signing in with pat@example\.com\. Every/);
    assert.match(afterJoin(side({ hasAccount: false }), old), /^Their account changes to pat@example\.com\./);
    assert.match(afterJoin(side({ hasAccount: false }), { ...old, hasAccount: false }), /^They will be known as pat@example\.com\..*still know them by old@example\.com\.$/);
});
