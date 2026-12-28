import assert from 'node:assert/strict';
import test from 'node:test';
import { planAutoDraft } from '../src/components/admin/draft/autoDraft.js';
import { movesOf, planFixes } from '../src/components/admin/draft/autoFix.js';
import { boardConcerns, recapItems, repeatTeammates } from '../src/components/admin/draft/boardReview.js';
import { buildBuddyPickMap } from '../src/components/admin/draft/buddyGraph.js';
import {
    ACTIONS, buildTeams, documentReducer, initialUndoableState, withUndo
} from '../src/components/admin/draft/draftReducer.js';
import { resolvePastTeams, teammateStreaks } from '../src/components/admin/draft/pastTeams.js';

const email = (n) => `p${n}@example.test`;
const player = (n, extra = {}) => ({
    firstName: `First${n}`, lastName: `Last${n}`, email: email(n),
    position: 'Forward', skillRating: 5, isVeteran: true, status: 'Veteran',
    isGm: false, isRef: false, buddyPick: '', ...extra
});
const league = (count, teamCount) => Array.from({ length: count }, (_, n) => player(n, {
    position: n % 3 === 0 ? 'Defense' : 'Forward',
    skillRating: 1 + ((n * 7) % 10),
    isGm: n < teamCount
}));
const asks = (people, a, b) => { people[a].buddyPick = `First${b} Last${b}`; };
/** A past season out of lists of player numbers, one list per team. */
const season = (name, ...teams) => ({ name, teams: teams.map(team => team.map(email)) });

const reducer = withUndo(documentReducer);

/** An auto-drafted board. `placed` is `{ teamId: [numbers] }`, put there by hand first. */
function drafted(people, teamCount, { placed = {}, history = [], seed = 1 } = {}) {
    const teams = buildTeams(teamCount).map(t => ({ ...t, players: (placed[t.id] || []).map(n => people[n]) }));
    const seated = new Set(teams.flatMap(t => t.players));
    const doc = {
        ...initialUndoableState(teamCount).present, isLive: true, teams,
        playerPool: people.filter(p => !seated.has(p)), buddyPickMap: buildBuddyPickMap(people)
    };
    const state = reducer(initialUndoableState(teamCount), { type: ACTIONS.HYDRATE, doc });
    return reducer(state, { type: ACTIONS.AUTO_DRAFT, plan: planAutoDraft({ ...doc, history, seed }), history });
}
const seatOf = (doc, n) => doc.teams.find(t => t.players.some(p => p.email === email(n)))?.id;
const concernIds = (doc) => boardConcerns(doc.playerPool, doc.teams, doc.buddyPickMap, doc.autoDraft?.history || []).map(c => c.id);
const plan = (doc, ids, movePlaced = false) => planFixes({ ...doc, recap: doc.autoDraft, ids, movePlaced });
const move = (state, n, to) => reducer(state, {
    type: ACTIONS.MOVE_PLAYERS, targetTeamId: to, players: state.present.teams.flatMap(t => t.players).filter(p => p.email === email(n))
});
const swapByHand = (state, a, b) => {
    const [from, to] = [seatOf(state.present, a), seatOf(state.present, b)];
    return move(move(state, a, to), b, from);
};
const apply = (state, fixes) => reducer(state, { type: ACTIONS.AUTO_FIX, moves: movesOf(fixes) });
const teamConcerns = (doc) => concernIds(doc).filter(id => id.startsWith('team:'));

// ---------------------------------------------------------------- past teams

test('a streak counts back from last season and stops at the first one apart', () => {
    const streaks = teammateStreaks([
        season('Fall', [1, 2, 3], [4, 5]),
        season('Summer', [1, 2], [3, 4, 5]),
        season('Winter', [1, 2, 3], [4, 5])
    ]);
    const of = (a, b) => streaks.get(`${email(a)}|${email(b)}`);
    assert.equal(of(1, 2), 3);
    assert.equal(of(4, 5), 3);
    assert.equal(of(1, 3), 1);          // apart in Summer, so Winter does not count
    assert.equal(of(3, 4), undefined);  // together in Summer, but not last season
});

test('past players are matched by email, then by a name only one person here has', () => {
    const people = [player(1), player(2), player(3, { firstName: 'Sam', lastName: 'Same' }), player(4, { firstName: 'Sam', lastName: 'Same' })];
    const past = (...team) => [{ name: 'Fall', teams: [team] }];
    const teams = (seasons) => resolvePastTeams(seasons, people)[0].teams;
    assert.deepEqual(teams(past({ name: 'First1 Last1', email: 'P1@Example.test ' }, { name: 'First2 Last2', email: 'old@example.test' })), [[email(1), email(2)]]);
    assert.deepEqual(teams(past({ name: 'First1 Last1', email: email(1) }, { name: 'Sam Same', email: 'old@example.test' })), []);
    // Somebody else had that name last season: the person here was on another team under their own email.
    assert.deepEqual(resolvePastTeams([{ name: 'Fall', teams: [
        [{ name: 'First1 Last1', email: email(1) }, { name: 'First2 Last2', email: 'old@example.test' }],
        [{ name: 'First2 Last2', email: email(2) }]
    ] }], people)[0].teams, []);
});

test('seasons before one with no teams on record do not count', () => {
    const people = [player(1), player(2)];
    const together = { teams: [[{ name: '', email: email(1) }, { name: '', email: email(2) }]] };
    const history = resolvePastTeams([{ name: 'A', ...together }, { name: 'B', teams: [] }, { name: 'C', ...together }], people);
    assert.deepEqual(history.map(s => s.name), ['A']);
});

test('auto-draft breaks up old teammates, unless they both asked to stay together', () => {
    const people = league(60, 6);
    asks(people, 20, 21);
    asks(people, 21, 20);
    // 36 of the 60 are back from last season, six from each team, and some pairs go back two.
    const lastSeason = Array.from({ length: 6 }, (_, t) => Array.from({ length: 36 }, (_, n) => n + 10).filter(n => Math.floor(n / 2) % 6 === t));
    const history = [season('Fall', ...lastSeason), season('Summer', ...Array.from({ length: 11 }, (_, i) => [12 + i * 2, 13 + i * 2]))];
    const count = (doc, atLeast) => repeatTeammates(doc.teams, history)
        .filter(r => r.seasons >= atLeast && r.key !== `${email(20)}|${email(21)}`).length;
    for (let seed = 1; seed <= 3; seed += 1) {
        const doc = drafted(people, 6, { history, seed }).present;
        assert.equal(count(doc, 2), 0);
        assert.ok(count(doc, 1) < count(drafted(people, 6, { seed }).present, 1) / 2);
        assert.equal(seatOf(doc, 20), seatOf(doc, 21));
        assert.deepEqual(teamConcerns(doc), []);
    }
});

test('a third season together is in the recap, and pairs who both asked share one line', () => {
    const people = league(40, 4);
    asks(people, 30, 31);
    asks(people, 31, 30);
    const history = [season('Fall', [10, 11], [30, 31], [12, 13]), season('Summer', [10, 11], [30, 31])];
    const doc = drafted(people, 4, { placed: { 1: [10, 11], 2: [12, 13] }, history }).present;
    const again = boardConcerns(doc.playerPool, doc.teams, doc.buddyPickMap, history).filter(c => c.section === 'again');
    assert.deepEqual(again.map(c => [c.title, !!c.fixable]), [
        ['First10 Last10 and First11 Last11', true],
        ['1 more pair who both asked to be together', false]
    ]);
    assert.equal(again[0].detail, 'Both on Team 1. They were also teammates in Fall and Summer.');
    assert.match(again[1].detail, /First30 Last30 and First31 Last31, season 3 in a row/);
});

// ---------------------------------------------------------------- auto-fix

test('problems made by hand moves are fixed without undoing those moves', () => {
    const people = league(80, 8);
    let state = drafted(people, 8);
    // Trade team 1's best defenders away for weak ones, and leave somebody on the wrong team.
    const defenders = (id) => state.present.teams.find(t => t.id === id).players
        .filter(p => p.position === 'Defense' && !p.isGm).sort((a, b) => a.skillRating - b.skillRating);
    const number = (p) => Number(p.email.slice(1, p.email.indexOf('@')));
    const handled = [];
    [2, 3].forEach(other => {
        const pair = [number(defenders(1).at(-1)), number(defenders(other)[0])];
        state = swapByHand(state, ...pair);
        handled.push(...pair);
    });
    const before = concernIds(state.present);
    const targets = teamConcerns(state.present);
    assert.ok(targets.length > 0);

    const { fixes, left } = plan(state.present, targets);
    assert.deepEqual(left, []);
    const after = apply(state, fixes);
    assert.deepEqual(teamConcerns(after.present), []);
    assert.deepEqual(concernIds(after.present).filter(id => !before.includes(id)), []);
    handled.forEach(n => assert.equal(seatOf(after.present, n), seatOf(state.present, n)));
    assert.deepEqual(after.present.teams.map(t => t.players.length).sort(), state.present.teams.map(t => t.players.length).sort());
});

test('what only moving a hand-placed player can fix is left until that is allowed', () => {
    const people = league(80, 8);
    const weakest = people.map((p, n) => ({ ...p, n })).filter(p => p.position === 'Defense' && !p.isGm)
        .sort((a, b) => a.skillRating - b.skillRating).slice(0, 4).map(p => p.n);
    const state = drafted(people, 8, { placed: { 1: weakest } });
    const id = 'team:1:weak-defence';
    assert.ok(concernIds(state.present).includes(id));

    assert.deepEqual(plan(state.present, [id]), { fixes: [], left: [{ id, needsPlaced: true }] });
    const { fixes, left } = plan(state.present, [id], true);
    assert.deepEqual(left, []);
    const after = apply(state, fixes).present;
    assert.ok(!concernIds(after).includes(id));
    assert.deepEqual(teamConcerns(after), teamConcerns(state.present).filter(c => c !== id && teamConcerns(after).includes(c)));
    assert.ok(after.teams.every(t => t.players.filter(p => p.isGm).length === 1));
});

test('a one-sided request can be granted, and a split pair rejoined, without splitting another', () => {
    const people = league(60, 6);
    [[20, 21], [21, 20], [30, 31], [31, 30], [40, 41]].forEach(([a, b]) => asks(people, a, b));
    let state = drafted(people, 6);
    const elsewhere = (n) => state.present.teams.find(t => t.id !== seatOf(state.present, n)).id;
    state = move(state, 20, elsewhere(20));
    if (seatOf(state.present, 40) === seatOf(state.present, 41)) state = move(state, 40, elsewhere(40));
    const ids = [`pair:${email(20)}|${email(21)}`, `one:${email(40)}|${email(41)}`];
    const { fixes, left } = plan(state.present, ids);
    assert.deepEqual(left, []);
    const after = apply(state, fixes).present;
    [[20, 21], [30, 31], [40, 41]].forEach(([a, b]) => assert.equal(seatOf(after, a), seatOf(after, b)));
});

test('old teammates can be split, and no fix puts any back together', () => {
    const people = league(60, 6);
    const history = [season('Fall', [20, 21], [40, 41]), season('Summer', [20, 21], [40, 41])];
    asks(people, 40, 41);
    const state = drafted(people, 6, { placed: { 1: [20] }, history });
    const together = move(state, 21, 1);
    const id = `again:${email(20)}|${email(21)}`;
    assert.ok(concernIds(together.present).includes(id));

    // Both were put there by hand, so it asks first.
    assert.deepEqual(plan(together.present, [id]).left, [{ id, needsPlaced: true }]);
    const { fixes } = plan(together.present, [id], true);
    const after = apply(together, fixes).present;
    assert.notEqual(seatOf(after, 20), seatOf(after, 21));

    // Granting this request would make a third season, so it is refused, hand-placed or not.
    const request = `one:${email(40)}|${email(41)}`;
    assert.deepEqual(plan(after, [request], true), { fixes: [], left: [{ id: request, needsPlaced: false, streak: 2 }] });
});

test('a one-sided request does not keep a long streak going', () => {
    const people = league(60, 6);
    asks(people, 20, 21);
    const history = [season('Fall', [20, 21]), season('Summer', [20, 21])];
    const state = drafted(people, 6, { placed: { 1: [20, 21] }, history });
    const id = `again:${email(20)}|${email(21)}`;
    const concern = boardConcerns(state.present.playerPool, state.present.teams, state.present.buddyPickMap, history).find(c => c.id === id);
    assert.match(concern.detail, /Only First20 asked for this\.$/);
    const { fixes, left } = plan(state.present, [id], true);
    assert.deepEqual(left, []);
    const after = apply(state, fixes).present;
    assert.notEqual(seatOf(after, 20), seatOf(after, 21));
});

test('one Undo takes a fix back, and what it moved is still the tool\'s to move', () => {
    const people = league(60, 6);
    asks(people, 40, 41);
    let state = drafted(people, 6);
    for (let seed = 2; seatOf(state.present, 40) === seatOf(state.present, 41); seed += 1) state = drafted(people, 6, { seed });
    const id = `one:${email(40)}|${email(41)}`;
    const { fixes } = plan(state.present, [id]);
    let next = apply(state, fixes);
    const item = (doc) => recapItems(doc.autoDraft, doc.playerPool, doc.teams, doc.buddyPickMap).items.find(c => c.id === id);
    assert.deepEqual([item(next.present).fixed, item(next.present).done], [true, true]);
    assert.equal(next.past.length, state.past.length + 1);

    // A check mark made after the fix survives the Undo; the seats go back.
    const other = next.present.autoDraft.concerns.find(c => c.id !== id)?.id || 'players:none';
    next = reducer(next, { type: ACTIONS.MARK_CONCERNS, ids: [other], mark: 'done' });
    next = reducer(next, { type: 'UNDO' });
    assert.deepEqual(next.present.teams, state.present.teams);
    assert.equal(next.present.autoDraft.marks[other], 'done');
    assert.deepEqual(plan(next.present, [id]).fixes.length, 1);
});
