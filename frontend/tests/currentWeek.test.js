import assert from 'node:assert/strict';
import test from 'node:test';
import { earliestUpcomingWeek, isPastGameDay } from '../src/utils/currentWeek.js';

const daysFromNow = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    d.setHours(12, 0, 0, 0);
    return d.toISOString().replace('Z', '');
};

test('a game counts as past only once its day is over', () => {
    assert.equal(isPastGameDay({ gameDate: '2025-05-04T23:00:00' }), true);
    assert.equal(isPastGameDay({ gameDate: daysFromNow(-1) }), true);
    assert.equal(isPastGameDay({ gameDate: daysFromNow(0) }), false);
    assert.equal(isPastGameDay({ gameDate: daysFromNow(3) }), false);
    assert.equal(isPastGameDay({}), false);
    assert.equal(isPastGameDay(null), false);
});

test('a finished season still opens on its last week', () => {
    const games = [
        { week: 1, gameDate: '2025-03-02T23:00:00' },
        { week: 13, gameDate: '2025-05-04T23:00:00' },
    ];
    assert.equal(earliestUpcomingWeek(games), 13);
    assert.equal(games.every(isPastGameDay), true);
});
