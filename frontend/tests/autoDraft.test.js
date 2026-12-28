import assert from 'node:assert/strict';
import test from 'node:test';
import { planAutoDraft } from '../src/components/admin/draft/autoDraft.js';
import { boardEvenness, boardProblems, buddyRequests } from '../src/components/admin/draft/boardReview.js';
import { buildBuddyPickMap } from '../src/components/admin/draft/buddyGraph.js';
import {
    ACTIONS, buildTeams, documentReducer, initialUndoableState, withUndo
} from '../src/components/admin/draft/draftReducer.js';

const player = (n, extra = {}) => ({
    firstName: `First${n}`, lastName: `Last${n}`, email: `p${n}@example.test`,
    position: 'Forward', skillRating: 5, isVeteran: true, status: 'Veteran',
    isGm: false, isRef: false, buddyPick: '', ...extra
});

/** A made-up division: a third on defence, a spread of ratings, some referees and rookies. */
function league(count, teamCount) {
    return Array.from({ length: count }, (_, n) => player(n, {
        position: n % 3 === 0 ? 'Defense' : 'Forward',
        skillRating: 1 + ((n * 7) % 10),
        isGm: n < teamCount,
        isRef: n % 8 === 0,
        status: n % 9 === 0 ? 'Rookie' : 'Veteran',
        isVeteran: n % 9 !== 0
    }));
}

const asksFor = (pool, from, to) => {
    pool[from] = { ...pool[from], buddyPick: `${pool[to].firstName} ${pool[to].lastName}` };
};

function run(playerPool, teams, seed = 1) {
    const buddyPickMap = buildBuddyPickMap(playerPool, teams);
    const doc = { playerPool, teams, buddyPickMap };
    const plan = planAutoDraft({ ...doc, seed });
    return documentReducer(doc, { type: ACTIONS.AUTO_DRAFT, plan });
}

const teamOf = (doc, email) => doc.teams.find(t => t.players.some(p => p.email === email))?.id;
const spread = ({ min, max }) => max - min;

test('everyone is placed exactly once and the teams come out even', () => {
    const pool = league(98, 10);
    const doc = run(pool, buildTeams(10));

    assert.equal(doc.playerPool.length, 0);
    const placed = doc.teams.flatMap(t => t.players.map(p => p.email));
    assert.deepEqual([...placed].sort(), pool.map(p => p.email).sort());

    const even = boardEvenness(doc.teams);
    assert.deepEqual(even.size, { min: 9, max: 10 });
    assert.deepEqual(even.gms, { min: 1, max: 1 });
    assert.ok(spread(even.average) < 0.3, `average rating gap ${spread(even.average)}`);
    assert.ok(spread(even.defence) <= 1);
    assert.ok(spread(even.referees) <= 1);
    assert.ok(spread(even.topRated) <= 1);
});

test('two players who asked for each other are kept together', () => {
    const pool = league(60, 6);
    [[20, 21], [30, 45], [50, 51]].forEach(([a, b]) => {
        asksFor(pool, a, b);
        asksFor(pool, b, a);
    });
    const doc = run(pool, buildTeams(6));
    const { mutual } = buddyRequests(doc.playerPool, doc.teams, doc.buddyPickMap);
    assert.equal(mutual.length, 3);
    assert.ok(mutual.every(m => m.together));
});

test('a draft full of pairs keeps every one of them, whichever mix comes up', () => {
    // Shaped like a real one: the wizard has already given each team its GM, and about half
    // the league asked for somebody, usually somebody as good as they are.
    const people = league(110, 10);
    for (let n = 0; n < 30; n += 1) {
        asksFor(people, n, n + 30);
        asksFor(people, n + 30, n);
    }
    const teams = buildTeams(10).map((t, i) => ({ ...t, players: [people[i]] }));
    for (let seed = 1; seed <= 6; seed += 1) {
        const doc = run(people.slice(10), teams, seed);
        const { mutual } = buddyRequests(doc.playerPool, doc.teams, doc.buddyPickMap);
        assert.equal(mutual.length, 30);
        assert.deepEqual(mutual.filter(m => !m.together).map(m => m.key), [], `seed ${seed}`);
        assert.ok(spread(boardEvenness(doc.teams).average) < 0.4);
    }
});

test('a one-sided request does not change who goes where, and is listed for review', () => {
    const pool = league(60, 6);
    const without = run(pool, buildTeams(6));
    const asked = [...pool];
    asksFor(asked, 20, 21);
    const withRequest = run(asked, buildTeams(6));

    const rosters = (doc) => doc.teams.map(t => t.players.map(p => p.email));
    assert.deepEqual(rosters(withRequest), rosters(without));

    const { mutual, oneSided } = buddyRequests(withRequest.playerPool, withRequest.teams, withRequest.buddyPickMap);
    assert.equal(mutual.length, 0);
    assert.deepEqual(oneSided.map(r => [r.from.email, r.to.email]), [['p20@example.test', 'p21@example.test']]);
});

test('players without a rating are spread out, not bunched on one team', () => {
    const pool = league(98, 10).map((p, n) => (n % 5 === 2 ? { ...p, skillRating: 0 } : p));
    for (const seed of [1, 2, 3]) {
        const counts = run(pool, buildTeams(10), seed).teams
            .map(t => t.players.filter(p => !p.skillRating).length);
        assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `unrated per team: ${counts}`);
    }
});

test('two GMs who asked for each other still get a team each', () => {
    const pool = league(40, 4);
    asksFor(pool, 0, 1);
    asksFor(pool, 1, 0);
    const doc = run(pool, buildTeams(4));
    assert.deepEqual(boardEvenness(doc.teams).gms, { min: 1, max: 1 });
    assert.notEqual(teamOf(doc, 'p0@example.test'), teamOf(doc, 'p1@example.test'));
});

test('players already on a team stay there, and the rest fill in around them', () => {
    const everyone = league(40, 4);
    const teams = buildTeams(4);
    teams[0].players = everyone.slice(20, 25);
    teams[2].players = [everyone[0]];
    const pool = everyone.filter(p => !teams.some(t => t.players.includes(p)));

    const doc = run(pool, teams);
    everyone.slice(20, 25).forEach(p => assert.equal(teamOf(doc, p.email), 1));
    assert.equal(teamOf(doc, everyone[0].email), 3);
    assert.deepEqual(boardEvenness(doc.teams).size, { min: 10, max: 10 });
    assert.deepEqual(boardEvenness(doc.teams).gms, { min: 1, max: 1 });
});

test('a team that was already overfilled gets nobody else', () => {
    const everyone = league(20, 0);
    const teams = buildTeams(3);
    teams[1].players = everyone.slice(0, 10);
    const doc = run(everyone.slice(10), teams);
    assert.deepEqual(doc.teams.map(t => t.players.length), [5, 10, 5]);
});

test('goalies stay in the pool', () => {
    const pool = [...league(20, 2), player(99, { position: 'Goalie' })];
    const doc = run(pool, buildTeams(2));
    assert.deepEqual(doc.playerPool.map(p => p.email), ['p99@example.test']);
    assert.equal(boardProblems(doc.playerPool, doc.teams).goaliesInPool.length, 1);
});

test('a missing rating counts as average, not as zero, and is reported', () => {
    const pool = league(40, 4).map((p, n) => (n >= 30 && n < 34 ? { ...p, skillRating: 0 } : p));
    const doc = run(pool, buildTeams(4));
    assert.equal(boardProblems(doc.playerPool, doc.teams).unrated.length, 4);
    assert.ok(spread(boardEvenness(doc.teams).average) < 0.3);
});

test('too few GMs still drafts, and names the teams without one', () => {
    const doc = run(league(40, 3), buildTeams(4));
    assert.equal(doc.playerPool.length, 0);
    assert.equal(boardProblems(doc.playerPool, doc.teams).teamsWithoutGm.length, 1);
});

test('the same seed repeats the draft and another seed gives different teams', () => {
    const pool = league(60, 6);
    const rosters = (seed) => run(pool, buildTeams(6), seed).teams.map(t => t.players.map(p => p.email));
    assert.deepEqual(rosters(3), rosters(3));
    assert.notDeepEqual(rosters(3), rosters(4));
});

test('one Undo takes the whole auto-draft back', () => {
    const reducer = withUndo(documentReducer);
    const pool = league(40, 4);
    let state = initialUndoableState(4);
    state = reducer(state, { type: ACTIONS.SET_POOL, players: pool });
    state = reducer(state, { type: ACTIONS.START_DRAFT });
    const before = state.present;

    state = reducer(state, { type: ACTIONS.AUTO_DRAFT, plan: planAutoDraft({ ...before, seed: 1 }) });
    assert.equal(state.present.playerPool.length, 0);
    assert.equal(state.past.length, 1);
    assert.equal(reducer(state, { type: 'UNDO' }).present, before);
});

test('an empty pool, and a single team, are handled', () => {
    assert.deepEqual(planAutoDraft({ playerPool: [], teams: buildTeams(2) }), { 1: [], 2: [] });
    const doc = run(league(12, 1), buildTeams(1));
    assert.equal(doc.teams[0].players.length, 12);
});

test('a typed name that matches nobody is reported', () => {
    const pool = league(20, 2);
    pool[5] = { ...pool[5], buddyPick: 'Mikey Last6' };
    const { unmatched } = buddyRequests(pool, buildTeams(2), buildBuddyPickMap(pool));
    assert.deepEqual(unmatched.map(u => [u.from.email, u.name]), [['p5@example.test', 'Mikey Last6']]);
});
