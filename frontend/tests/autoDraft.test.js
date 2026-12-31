import assert from 'node:assert/strict';
import test from 'node:test';
import { planAutoDraft } from '../src/components/admin/draft/autoDraft.js';
import { boardConcerns, boardEvenness, buddyRequests, recapItems } from '../src/components/admin/draft/boardReview.js';
import { buildBuddyPickMap } from '../src/components/admin/draft/buddyGraph.js';
import {
    ACTIONS, buildTeams, documentReducer, fromDraftPayload, initialUndoableState, toDraftPayload, withUndo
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
const concerns = (doc) => boardConcerns(doc.playerPool, doc.teams, doc.buddyPickMap || {});
const ids = (doc) => concerns(doc).map(c => c.id);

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
    assert.deepEqual(ids(doc), ['players:goalies']);
});

test('a missing rating counts as average, not as zero, and is reported', () => {
    const pool = league(40, 4).map((p, n) => (n >= 30 && n < 34 ? { ...p, skillRating: 0 } : p));
    const doc = run(pool, buildTeams(4));
    assert.match(concerns(doc).find(c => c.id === 'players:unrated').title, /^4 players have no rating/);
    assert.ok(spread(boardEvenness(doc.teams).average) < 0.3);
});

test('too few GMs still drafts, and names the teams without one', () => {
    const doc = run(league(40, 3), buildTeams(4));
    assert.equal(doc.playerPool.length, 0);
    assert.equal(ids(doc).filter(id => id.endsWith(':gm')).length, 1);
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

// ---------------------------------------------------------------- defense first

test('every team gets as solid a defense as the ratings allow', () => {
    for (let seed = 1; seed <= 3; seed += 1) {
        const even = boardEvenness(run(league(110, 10), buildTeams(10), seed).teams);
        assert.ok(spread(even.defence) <= 1);
        assert.ok(spread(even.defenceAverage) <= 0.5, `defense gap ${spread(even.defenceAverage)}`);
        assert.ok(spread(even.forwardAverage) <= 0.5, `forward gap ${spread(even.forwardAverage)}`);
    }
});

test('players placed by hand stay put, and the rest are balanced around them', () => {
    // Team 1 has been handed four top defenders. It should get no more, and forwards should make up for it.
    const people = league(80, 8);
    const best = people.filter(p => p.position === 'Defense' && !p.isGm)
        .sort((a, b) => b.skillRating - a.skillRating).slice(0, 4);
    const teams = buildTeams(8).map(t => (t.id === 1 ? { ...t, players: best } : t));
    const doc = run(people.filter(p => !best.includes(p)), teams);

    const first = doc.teams[0];
    assert.deepEqual(first.players.slice(0, 4), best);
    assert.equal(first.players.filter(p => p.position === 'Defense').length, 4);
    const even = boardEvenness(doc.teams);
    assert.deepEqual(even.size, { min: 10, max: 10 });
    assert.deepEqual(even.gms, { min: 1, max: 1 });
    assert.ok(spread(even.average) < 0.3, `average gap ${spread(even.average)}`);
});

// ---------------------------------------------------------------- the recap

const squad = (id, defence, forwards) => ({
    id, name: `Team ${id}`, players: [
        ...defence.map((skillRating, n) => player(`${id}d${n}`, { position: 'Defense', skillRating, isGm: n === 0 })),
        ...forwards.map((skillRating, n) => player(`${id}f${n}`, { skillRating }))
    ]
});

test('an even board has nothing to say about its teams', () => {
    const teams = [1, 2, 3, 4].map(id => squad(id, [7, 6, 5], [8, 6, 6, 5, 5, 4]));
    assert.deepEqual(boardConcerns([], teams, {}), []);
});

test('weak and short teams are named, with the numbers behind it', () => {
    const teams = [
        squad(1, [7, 6, 5], [8, 6, 6, 5, 5, 4]),
        squad(2, [7, 6, 5], [5, 5, 4, 4, 4, 4]),
        squad(3, [4, 4, 4], [8, 6, 6, 5, 5, 4]),
        squad(4, [7], [8, 6, 6, 6, 6, 5, 5, 4])
    ];
    const byId = Object.fromEntries(boardConcerns([], teams, {}).map(c => [c.id, c]));
    assert.equal(byId['team:2:weak-forwards'].title, 'Team 2 is weak at forward');
    assert.match(byId['team:2:weak-forwards'].detail, /^Rated 4\.3 on average\. The league is at 5\.\d\.$/);
    assert.equal(byId['team:3:weak-defence'].title, 'Team 3 is weak on defense');
    assert.equal(byId['team:4:few-defence'].detail, '1 defender. Most teams have about 3.');
    assert.ok(!Object.keys(byId).some(id => id.startsWith('team:1:')));
});

test('buddy names nobody has make one line, and a shared name gets its own', () => {
    const people = league(20, 2);
    [[3, 'Nobody Here'], [4, 'Someone Else'], [5, 'Sam Same (name shared by two players)']].forEach(([n, name]) => { people[n].buddyPick = name; });
    [6, 7].forEach(n => Object.assign(people[n], { firstName: 'Sam', lastName: 'Same' }));
    const names = concerns(run(people, buildTeams(2))).filter(c => c.section === 'names');
    assert.deepEqual(names.map(c => c.title), ['First5 Last5 asked for “Sam Same”', '2 buddy names are not in this draft']);
    assert.match(names[1].detail, /First3 Last3 asked for “Nobody Here”; First4 Last4 asked for “Someone Else”\./);
});

/** Two teams, an auto-drafted board, and one request only one of them made. */
function drafted() {
    const reducer = withUndo(documentReducer);
    const pool = league(20, 2);
    asksFor(pool, 4, 5);
    let state = reducer(initialUndoableState(2), { type: ACTIONS.SET_POOL, players: pool });
    state = reducer(state, { type: ACTIONS.START_DRAFT });
    // Seed chosen so that the two are on different teams.
    for (let seed = 1; ; seed += 1) {
        const next = reducer(state, { type: ACTIONS.AUTO_DRAFT, plan: planAutoDraft({ ...state.present, seed }) });
        if (next.present.autoDraft.concerns.some(c => c.section === 'requests')) return { reducer, before: state.present, state: next };
    }
}
const items = (doc) => recapItems(doc.autoDraft, doc.playerPool, doc.teams, doc.buddyPickMap);
const ONE = 'one:p4@example.test|p5@example.test';
const item = (doc, id = ONE) => items(doc).items.find(c => c.id === id);
const move = (doc, email, to) => ({
    type: ACTIONS.MOVE_PLAYERS, targetTeamId: to, players: [doc.teams.flatMap(t => t.players).find(p => p.email === email)]
});

test('a concern can be checked off, ignored and put back, without using up an undo step', () => {
    const { reducer, state } = drafted();
    const { open } = items(state.present);
    const mark = (from, value) => reducer(from, { type: ACTIONS.MARK_CONCERNS, ids: [ONE], mark: value });

    const done = mark(state, 'done');
    assert.equal(item(done.present).done, true);
    assert.equal(items(done.present).open, open - 1);
    assert.equal(done.past.length, state.past.length);

    const ignored = mark(done, 'ignored');
    assert.deepEqual([item(ignored.present).done, item(ignored.present).ignored], [false, true]);
    assert.equal(items(mark(ignored, null).present).open, open);
});

test('a concern the board no longer shows ticks itself, and comes back if it returns', () => {
    const { reducer, state } = drafted();
    const moved = reducer(state, move(state.present, 'p4@example.test', teamOf(state.present, 'p5@example.test')));
    assert.deepEqual([item(moved.present).fixed, item(moved.present).done], [true, true]);
    assert.equal(item(reducer(moved, { type: 'UNDO' }).present).done, false);
});

test('a problem made by a later move is added to the recap as new', () => {
    const { reducer, state } = drafted();
    const gm = state.present.teams[0].players.find(p => p.isGm);
    const moved = reducer(state, move(state.present, gm.email, 2));
    assert.equal(item(moved.present, 'team:1:gm').isNew, true);
});

test('undoing a move keeps the check marks, and undoing the auto-draft takes its recap away', () => {
    const { reducer, before, state } = drafted();
    let next = reducer(state, move(state.present, 'p9@example.test', 1));
    next = reducer(next, { type: ACTIONS.MARK_CONCERNS, ids: [ONE], mark: 'ignored' });
    next = reducer(next, { type: 'UNDO' });
    assert.equal(item(next.present).ignored, true);

    next = reducer(next, { type: 'UNDO' });
    assert.equal(next.present, before);
    assert.equal(next.present.autoDraft, null);
});

test('another mix starts a new recap with no check marks', () => {
    const { reducer, state } = drafted();
    const marked = reducer(state, { type: ACTIONS.MARK_CONCERNS, ids: [ONE], mark: 'done' });
    const undone = reducer(marked, { type: 'UNDO' });
    const again = reducer(undone, { type: ACTIONS.AUTO_DRAFT, plan: planAutoDraft({ ...undone.present, seed: 99 }), mix: 2 });
    assert.deepEqual(again.present.autoDraft.marks, {});
    assert.equal(again.present.autoDraft.mix, 2);
});

test('the recap is saved with the board, and an auto-draft can be taken back after a reload', () => {
    const reducer = withUndo(documentReducer);
    const people = league(40, 4);
    const teams = buildTeams(4).map((t, i) => ({ ...t, players: i < 2 ? [people[i], people[i + 20]] : [] }));
    const seats = (doc) => Object.fromEntries(doc.teams.map(t => [t.id, t.players.map(p => p.email)]));
    let state = initialUndoableState(4);
    state = reducer(state, { type: ACTIONS.HYDRATE, doc: { ...state.present, teams, playerPool: people.filter(p => !teams.some(t => t.players.includes(p))), isLive: true } });
    const start = state.present;
    state = reducer(state, { type: ACTIONS.AUTO_DRAFT, plan: planAutoDraft({ ...start, seed: 1 }) });
    const marked = state.present.autoDraft.concerns[0]?.id || 'players:unrated';
    state = reducer(state, { type: ACTIONS.MARK_CONCERNS, ids: [marked], mark: 'done' });

    // The reload: a fresh page, no undo history, only what was saved.
    const saved = JSON.parse(JSON.stringify(toDraftPayload(state.present)));
    let fresh = reducer(initialUndoableState(4), { type: ACTIONS.HYDRATE, doc: fromDraftPayload(saved) });
    assert.equal(fresh.past.length, 0);
    assert.equal(fresh.present.autoDraft.marks[marked], 'done');

    // A rating typed in since then is kept; the seats go back to what they were.
    fresh = reducer(fresh, { type: ACTIONS.UPDATE_PLAYER, email: 'p30@example.test', field: 'skillRating', value: 9 });
    const back = reducer(fresh, { type: ACTIONS.TAKE_BACK_AUTO_DRAFT });
    assert.deepEqual(seats(back.present), seats(start));
    assert.deepEqual(back.present.playerPool.map(p => p.email).sort(), start.playerPool.map(p => p.email).sort());
    assert.equal(back.present.playerPool.find(p => p.email === 'p30@example.test').skillRating, 9);
    assert.equal(back.present.autoDraft, null);
    assert.deepEqual(seats(reducer(back, { type: 'UNDO' }).present), seats(fresh.present));
});

test('a board that was never auto-drafted is saved exactly as before', () => {
    assert.ok(!('autoDraft' in toDraftPayload(initialUndoableState(4).present)));
});

test('changing a status on the board changes what finalizing saves', () => {
    const teams = buildTeams(1).map(t => ({ ...t, players: [player(1, { isVeteran: false, status: 'Rookie' })] }));
    const board = fromDraftPayload({ teamCount: 1, teams, playerPool: [player(2)] });
    const change = (doc, email, value) => documentReducer(doc, { type: ACTIONS.UPDATE_PLAYER, email, field: 'status', value });
    const saved = toDraftPayload(change(change(board, 'p1@example.test', 'Veteran'), 'p2@example.test', 'Rookie'));
    const [onTeam] = saved.teams[0].players;
    assert.deepEqual([onTeam.status, onTeam.isVeteran], ['Veteran', true]);
    assert.deepEqual([saved.playerPool[0].status, saved.playerPool[0].isVeteran], ['Rookie', false]);
    // Any other change leaves the status alone.
    const moved = documentReducer(board, { type: ACTIONS.UPDATE_PLAYER, email: 'p2@example.test', field: 'position', value: 'Defense' });
    assert.equal(toDraftPayload(moved).playerPool[0].isVeteran, true);
});
