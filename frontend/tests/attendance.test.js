import assert from 'node:assert/strict';
import test from 'node:test';
import {
    dayText, decisionResult, gmNote, groupSkaters, linkFoot, linkHeading, longNight, needsDecision, playerNote, positionText, question, refusal,
    rulesResult, rulesText, standing, standingDetail, stillText, suspensionGroups, suspensionTag, toReach,
} from '../src/utils/attendance.js';

const NOW = new Date('2027-01-07T18:00:00Z');
// Thursday 8:15 PM Central, which is already Friday in UTC.
const game = more => ({ gameNight: '2027-01-07', startsAt: '2027-01-08T02:15:00Z', open: true, reply: null, movedFrom: null, suspension: null, ...more });
const out = more => ({ reason: 'GAME_MISCONDUCT', night: '2026-12-17', games: 2, game: 1, ...more });
const note = (g, result, now = NOW) => playerNote(g, result, now)?.text ?? null;

test('a night reads as the same date everywhere', () => {
    assert.equal(longNight('2027-01-07'), 'Thursday, January 7');
    assert.equal(longNight('2027-07-01'), 'Thursday, July 1');
    assert.equal(dayText('2027-01-14'), 'Thursday, Jan 14');
});

test('the question says what they are down as', () => {
    assert.equal(question(game()), 'Are you playing?');
    assert.equal(question(game({ reply: 'GOING' })), "You're going");
    assert.equal(question(game({ reply: 'OUT' })), "You're out");
    assert.equal(question(game({ movedFrom: '2027-01-05' })), 'Are you still playing?');
    assert.equal(question(game({ suspension: out() })), "You can't play this one");
    assert.equal(question(game({ suspension: out({ reason: 'FIGHTING', games: null, game: null }) })), "You can't play yet");
    assert.equal(question(game({ suspension: out(), reply: 'OUT' })), "You're out");
});

test('nothing extra is said about an ordinary game', () => {
    for (const reply of [null, 'GOING', 'OUT']) assert.equal(note(game({ reply })), null);
});

test('a tap that did not save says what still stands', () => {
    assert.equal(note(game({ reply: 'GOING' }), { kind: 'failed', choice: 'OUT' }),
        "Couldn't save that. You're still marked Going. Tap Out to try again.");
    assert.equal(note(game(), { kind: 'failed', choice: 'GOING' }), "Couldn't save that. Tap again to retry.");
    const late = new Date('2027-01-08T02:15:00Z');
    assert.equal(note(game({ open: false, reply: 'GOING' }), { kind: 'closed' }, late),
        "The game has started, so that wasn't saved. You're still marked Going.");
    assert.equal(note(game({ open: false }), { kind: 'closed' }, late), 'The game has started, so answers are closed.');
});

test('a postponed game is never said to have started', () => {
    assert.equal(note(game({ open: false }), { kind: 'closed' }), 'Answers are closed for this game.');
    assert.equal(note(game({ open: false, reply: 'OUT' }), { kind: 'closed' }),
        "Answers are closed for this game, so that wasn't saved. You're still marked Out.");
});

test('a moved game asks again', () => {
    assert.equal(note(game({ gameNight: '2027-01-10', movedFrom: '2027-01-07' })),
        'This game moved from Thursday, January 7 to a new night, so we need your answer again.');
    assert.equal(note(game({ gameNight: '2027-01-10', movedFrom: '2027-01-07', reply: 'OUT' })), null);
    assert.equal(note(game({ gameNight: '2027-01-10', movedFrom: '2027-01-07', open: false })), null);
    assert.equal(note(game({ gameNight: '2027-01-10' }), { kind: 'moved' }), "This game is now on Sunday, January 10, so that wasn't saved.");
});

test('a suspension says why and when they are back', () => {
    const why = s => note(game({ suspension: out(s) }));
    assert.equal(why(), "You're suspended for this game: game misconduct on Dec 17. Game 1 of 2, so you miss this one and the next.");
    assert.equal(why({ games: 5 }), "You're suspended for this game: game misconduct on Dec 17. Game 1 of 5, so you miss this one and the next 4.");
    assert.equal(why({ game: 2 }), "You're suspended for this game: game misconduct on Dec 17. Game 2 of 2, so you're back after this one.");
    assert.equal(why({ reason: 'THREE_PENALTIES', games: 1 }),
        "You're suspended for this game: three penalties in one game on Dec 17. You're back after this one.");
    assert.equal(why({ reason: 'MATCH_PENALTY', games: null, game: null }),
        "You're suspended until you've met with the league: match penalty on Dec 17.");
    assert.equal(why({ reason: 'SECOND_SUSPENSION', games: null, game: null }),
        "You're suspended for the rest of the season: second suspension this season on Dec 17.");
});

test('the page from a reminder asks by name', () => {
    const heading = more => linkHeading(game(more), 'Casey');
    assert.equal(heading(), 'Are you playing, Casey?');
    assert.equal(heading({ movedFrom: '2027-01-05' }), 'Are you still playing, Casey?');
    assert.equal(heading({ reply: 'GOING' }), "You're going, Casey");
    assert.equal(heading({ suspension: out() }), "You can't play this one, Casey");
    assert.equal(heading({ open: false, reply: 'OUT' }), "You're out, Casey");
    assert.equal(heading({ open: false }), 'Answers are closed');
});

test('the page from a reminder says what a tap does, and when it is too late', () => {
    const late = new Date('2027-01-08T02:15:00Z');
    assert.equal(linkFoot(game()), 'Nothing is saved until you tap one.');
    assert.equal(linkFoot(game({ reply: 'OUT' })), 'You can switch here until the game starts.');
    assert.equal(linkFoot(game({ reply: 'OUT' }), true), 'Saved. You can switch here until the game starts.');
    assert.equal(linkFoot(game({ suspension: out() })), '');
    assert.equal(linkFoot(game({ open: false, reply: 'OUT' }), false, late), 'The game has started, so answers are closed.');
    assert.equal(linkFoot(game({ open: false }), false, late), 'The game has started.');
    assert.doesNotMatch(linkFoot(game({ open: false }), false, NOW), /started/);
});

test('a refused answer is read from what the API sends back', () => {
    assert.equal(refusal({ open: false, gameNight: '2027-01-07' }, '2027-01-07'), 'closed');
    assert.equal(refusal({ open: false, gameNight: '2027-01-10' }, '2027-01-07'), 'closed');
    assert.equal(refusal({ open: true, gameNight: '2027-01-10' }, '2027-01-07'), 'moved');
    assert.equal(refusal({ open: true, gameNight: '2027-01-07', suspension: out() }, '2027-01-07'), 'suspended');
});

test('the GM list is grouped, with suspended players apart from the ones to chase', () => {
    const skater = (playerId, jerseyNumber, lastName, more) => ({ playerId, jerseyNumber, lastName, reply: null, suspension: null, ...more });
    const groups = groupSkaters([skater(1, null, 'Cole'), skater(2, 19, 'Bell'), skater(3, 4, 'Stone', { suspension: out(), reply: 'OUT' }),
        skater(4, 7, 'Doyle', { reply: 'GOING' }), skater(5, null, 'Adler'), skater(6, 2, 'Novak'), skater(7, 6, 'Marsh', { reply: 'OUT' })]);
    assert.deepEqual(Object.entries(groups).map(([name, list]) => [name, list.map(s => s.playerId)]),
        [['NONE', [6, 2, 5, 1]], ['OUT', [7]], ['GOING', [4]], ['SUSPENDED', [3]]]);
});

test('the GM is told where the headcount stands', () => {
    assert.equal(toReach(0, 7, true), 'Aim for 7');
    assert.equal(toReach(5, 7, true), '2 more to reach 7');
    assert.equal(toReach(7, 7, true), 'You have your 7');
    assert.equal(toReach(9, 7, false), 'You have your 7');
    assert.equal(toReach(5, 7, false), '');
});

test('the GM is told which player was not saved', () => {
    const doyle = { firstName: 'Taylor', lastName: 'Doyle', reply: null };
    const said = (skater, result, now = NOW) => gmNote(skater, result, game(), now).text;
    assert.equal(said(doyle, { kind: 'failed' }), "Couldn't save that. Taylor Doyle still has no reply. Tap again to retry.");
    assert.equal(said({ ...doyle, reply: 'OUT' }, { kind: 'closed' }, new Date('2027-01-08T03:00:00Z')),
        "The game has started, so that wasn't saved. Taylor Doyle is still marked Out.");
    assert.equal(said(doyle, { kind: 'moved', gameNight: '2027-01-10' }),
        "This game is now on Sunday, January 10, so that wasn't saved. Everyone is being asked again.");
    assert.equal(said(doyle, { kind: 'suspended' }), "Taylor Doyle is suspended now, so that wasn't saved.");
    assert.equal(suspensionTag(out()), 'Game 1 of 2');
    assert.equal(suspensionTag(out({ reason: 'FIGHTING', games: null })), 'Until the league decides');
    assert.equal(suspensionTag(out({ reason: 'SECOND_SUSPENSION', games: null })), 'Rest of the season');
});

test('positions read in words', () => {
    assert.deepEqual(['F', 'D', null].map(positionText), ['Forward', 'Defense', '']);
});

const listed = more => ({ firstName: 'Jesse', lastName: 'Lane', reason: 'MATCH_PENALTY', games: null, ruleGames: null, decidedByLeague: false, served: 0, over: false, ...more });

test('only a match penalty or a fight waits for the league', () => {
    assert.ok(needsDecision(listed()));
    assert.ok(!needsDecision(listed({ reason: 'SECOND_SUSPENSION' })));
    assert.ok(!needsDecision(listed({ games: 3 })));
    const groups = suspensionGroups([listed(), listed({ reason: 'SECOND_SUSPENSION' }), listed({ games: 2, served: 1 }), listed({ games: 0, over: true })]);
    assert.deepEqual([groups.decide.length, groups.serving.length, groups.finished.length], [1, 2, 1]);
});

test('each suspension says how much is left and who set it', () => {
    const said = more => [standing(listed(more)), standingDetail(listed(more))];
    assert.deepEqual(said(), ['Until the league decides', 'No games missed yet']);
    assert.deepEqual(said({ served: 1 }), ['Until the league decides', '1 game missed so far']);
    assert.deepEqual(said({ reason: 'TWO_MAJORS', games: 3, ruleGames: 3, served: 1 }), ['1 of 3 served', '']);
    assert.deepEqual(said({ games: 5, served: 2, decidedByLeague: true }), ['2 of 5 served', 'Set by the league. By the rules: until the league decides.']);
    assert.deepEqual(said({ games: 0, ruleGames: 2, served: 4, decidedByLeague: true }), ['Lifted by the league', 'By the rules: 2 games.']);
    assert.deepEqual(said({ games: 1, served: 4 }), ['1 of 1 served', '']);
    assert.deepEqual(said({ reason: 'SECOND_SUSPENSION', served: 2 }), ['Out for the rest of the season', '2 games missed so far']);
    assert.equal(rulesText(listed({ reason: 'LEAGUE_DECISION' })), 'no suspension');
    assert.equal(rulesText(listed({ reason: 'SECOND_SUSPENSION' })), 'the rest of the season');
});

test('a decision says what it means, counting games already missed', () => {
    assert.equal(decisionResult(listed({ served: 1 }), 3), 'Jesse has already missed 1, so 2 are left.');
    assert.equal(decisionResult(listed({ served: 1 }), 2), 'Jesse has already missed 1, so 1 is left.');
    assert.equal(decisionResult(listed({ served: 1 }), 1), 'Jesse has already missed 1, so Jesse can play the next game.');
    assert.equal(decisionResult(listed(), 1), "Jesse hasn't missed any yet, so 1 is left.");
    assert.equal(decisionResult(listed(), 0), 'This lifts the suspension. Jesse can play the next game.');
});

test('going back to the rules says what they say', () => {
    assert.equal(rulesResult(listed({ ruleGames: 2 })), 'The rules say: out for 2 games.');
    assert.equal(rulesResult(listed()), 'The rules say: out until the league decides.');
    assert.equal(rulesResult(listed({ reason: 'SECOND_SUSPENSION' })), 'The rules say: out for the rest of the season.');
    assert.equal(rulesResult(listed({ reason: 'LEAGUE_DECISION' })), 'The rules say: no suspension. Jesse can play the next game.');
});

test('a decision that did not save says what still applies', () => {
    assert.equal(stillText(listed()), 'Jesse Lane is still out until the league decides.');
    assert.equal(stillText(listed({ reason: 'SECOND_SUSPENSION' })), 'Jesse Lane is still out for the rest of the season.');
    assert.equal(stillText(listed({ games: 1 })), 'Jesse Lane is still suspended for 1 game.');
    assert.equal(stillText(listed({ games: 0 })), "Jesse Lane's suspension is still lifted.");
});
