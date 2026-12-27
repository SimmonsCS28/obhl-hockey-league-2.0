import test from 'node:test';
import assert from 'node:assert/strict';
import { leagueRules, penaltyLengths, tournamentRules } from '../src/components/livescore/gameRules.js';

test('a new penalty starts on the running-time minor for most of a league game', () => {
    assert.equal(leagueRules.minorMinutes('1', '20:00', 0), 3);
    assert.equal(leagueRules.minorMinutes('1', '2:00', 0), 3);
    assert.equal(leagueRules.minorMinutes('2', '0:30', 0), 3);
    assert.equal(leagueRules.minorMinutes('3', '3:01', 0), 3);
});

test('the last three minutes of the third are stop time', () => {
    assert.equal(leagueRules.minorMinutes('3', '3:00', 0), 2);
    assert.equal(leagueRules.minorMinutes('3', '0:00', 1), 2);
});

test('the clock keeps running in the last three minutes when a team leads by four or more', () => {
    assert.equal(leagueRules.minorMinutes('3', '2:59', 3), 2);
    assert.equal(leagueRules.minorMinutes('3', '2:59', 4), 3);
    assert.equal(leagueRules.minorMinutes('3', '2:59', 7), 3);
});

test('overtime is always stop time, even before the clock time is entered', () => {
    assert.equal(leagueRules.minorMinutes('OT', '', 0), 2);
    assert.equal(leagueRules.minorMinutes('OT', '4:30', 0), 2);
});

test('a missing or unfinished clock time is treated as running time', () => {
    assert.equal(leagueRules.minorMinutes('3', '', 0), 3);
    assert.equal(leagueRules.minorMinutes('3', null, 0), 3);
});

test('tournament games are running time throughout, overtime included', () => {
    const rules = tournamentRules({ tournamentStage: 'BRACKET', periodCount: 2, periodMinutes: 20 });
    assert.equal(rules.minorMinutes('1', '2:00', 0), 3);
    assert.equal(rules.minorMinutes('2', '3:00', 0), 3);
    assert.equal(rules.minorMinutes('2', '0:30', 0), 3);
    assert.equal(rules.minorMinutes('OT', '', 0), 3);
    assert.equal(rules.minorMinutes('OT', '2:00', 0), 3);
});

test('each penalty length is offered once, under the clock it belongs to', () => {
    assert.deepEqual(
        penaltyLengths.map(({ clock, lengths }) => [clock, lengths.map(([minutes]) => minutes)]),
        [['Running time', [3, 6]], ['Stop time', [2, 4, 5]], ['Any time', [10]]],
    );
});
