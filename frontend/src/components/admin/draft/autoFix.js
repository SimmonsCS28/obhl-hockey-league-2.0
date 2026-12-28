import { WEIGHTS, averageRating } from './autoDraft.js';
import { buddyRequests, leagueNorms, teamNumbers, teamProblems } from './boardReview.js';
import { isReciprocal } from './buddyGraph.js';
import { LONG_STREAK, bothAsked, pairKey, teammateStreaks } from './pastTeams.js';

/**
 * Auto-fix: works out the fewest swaps that put right what the recap lists.
 *
 * It takes the concerns one at a time and, for each, looks for one swap, then two, and so on.
 * A set of swaps only counts when it leaves the board with nothing it did not already have:
 * no new problem on any team, nobody who is with somebody they asked for pulled apart, and no
 * two players put together for a third season running who did not both ask for it. So
 * it never fixes one line of the recap by adding another, and when it cannot, it says so.
 *
 * It only plans. The operator sees the swaps first, and the reducer makes them.
 */

const MAX_SWAPS = 3;
/** A favor for one player is not worth moving six people over. */
const MAX_SWAPS_FOR_A_REQUEST = 2;
/** How many half-finished answers to carry from one swap to the next. */
const KEEP = 4;
/** Outweighs any unevenness, so an answer that breaks something is never the better one. */
const BROKEN = 100000;

/** True for anyone who is where a person, not the tool, put them. */
export const isHandPlaced = (player, teamId, recap) => recap.seats?.[player.email] !== teamId;

const unevenness = (r, { usual, league }) => {
    const off = (value, target) => (value === null ? 0 : (value - target) ** 2);
    return WEIGHTS.defenceAverage * off(r.defenceAverage, league.defenceAverage)
        + WEIGHTS.average * off(r.average, league.average)
        + WEIGHTS.forwardAverage * off(r.forwardAverage, league.forwardAverage)
        + WEIGHTS.referee * off(r.referees, usual.referees)
        + WEIGHTS.topRated * off(r.topRated, usual.topRated)
        + WEIGHTS.unrated * off(r.unrated, usual.unrated)
        + WEIGHTS.rookie * off(r.rookies, usual.rookies);
};

/**
 * Returns `{ fixes, left }`.
 *
 *   fixes - `[{ id, swaps }]`, in the order to read them. `swaps` is empty when an earlier fix
 *           settled this one too. A swap is `{ player, from, to, back }`, with team ids, where
 *           `back` is who comes the other way, or null when one player simply moves over.
 *   left  - `[{ id, needsPlaced, streak }]`, what it could not fix. needsPlaced means it could,
 *           if it were allowed to move people who were placed by hand. streak is set on a
 *           request it will not grant: how many seasons in a row those two already had.
 */
export function planFixes({ teams, playerPool, buddyPickMap, recap, ids, movePlaced = false }) {
    const fallback = averageRating(teams.flatMap(t => t.players));
    const norms = leagueNorms(teams);

    // Pairs of emails that ought to be together, or ought not to be. A two-way request and a
    // one-sided one that happens to be met are both worth keeping, so both are watched. A
    // one-sided one between two with a long streak is not: ending the streak comes first.
    const { mutual, oneSided } = buddyRequests(playerPool, teams, buddyPickMap);
    const links = new Map();
    // Last season's teammates are only a preference, as they are in the draft: `soft`.
    const wishes = new Map();
    const streaks = teammateStreaks(recap.history);
    [
        ...[...streaks].filter(([key]) => !bothAsked(buddyPickMap, key)).map(([key, seasons]) => ({
            id: `again:${key}`, a: key.split('|')[0], b: key.split('|')[1], apart: true, soft: seasons < LONG_STREAK
        })),
        ...mutual.map(r => ({ id: `pair:${[r.from.email, r.to.email].sort().join('|')}`, a: r.from.email, b: r.to.email })),
        ...oneSided.map(r => ({
            id: `one:${r.key}`, a: r.from.email, b: r.to.email,
            outweighed: streaks.get(pairKey(r.from.email, r.to.email)) >= LONG_STREAK
        }))
    ].forEach(link => {
        wishes.set(link.id, link);
        if (link.outweighed) return;
        [link.a, link.b].forEach(email => links.set(email, [...(links.get(email) || []), link]));
    });

    const teamState = (id, players) => {
        const [row] = teamNumbers([{ id, players }], fallback);
        return { id, players, problems: new Set(teamProblems(row, norms).map(p => p.key)), gms: row.gms, cost: unevenness(row, norms) };
    };
    let board = new Map(teams.map(t => [t.id, teamState(t.id, t.players)]));
    const seat = new Map(teams.flatMap(t => t.players.map(p => [p.email, t.id])));
    const moved = new Set();

    const isMet = (wish, seatOf) => (seatOf(wish.a) === seatOf(wish.b)) !== !!wish.apart;
    const isSettled = (id) => {
        if (wishes.has(id)) return seat.has(wishes.get(id).a) && isMet(wishes.get(id), email => seat.get(email));
        const [, team, key] = id.split(':');
        return !board.get(Number(team))?.problems.has(key);
    };

    /** The fewest swaps that settle one concern, or null. */
    const search = (id, allowPlaced) => {
        const wish = wishes.get(id);
        const [, target, key] = wish ? [] : id.split(':');
        const targetTeam = Number(target);
        if (wish && !(seat.has(wish.a) && seat.has(wish.b))) return null;

        const mayMove = (player, teamId, gms) => !moved.has(player.email)
            && (!player.isGm || gms > 1)
            && (allowPlaced || !isHandPlaced(player, teamId, recap));

        const start = { changed: new Map(), over: new Map(), swaps: [], score: 0, trouble: [] };
        const teamIn = (state, teamId) => state.changed.get(teamId) || board.get(teamId);
        const seatIn = (state, email) => (state.over.has(email) ? state.over.get(email) : seat.get(email));

        const step = (state, player, from, back, to) => {
            const swapIn = (teamId, out, into) => teamState(teamId, [
                ...teamIn(state, teamId).players.filter(p => p !== out), ...(into ? [into] : [])
            ]);
            const changed = new Map(state.changed)
                .set(from, swapIn(from, player, back))
                .set(to, swapIn(to, back, player));
            const over = new Map(state.over).set(player.email, to);
            if (back) over.set(back.email, from);
            const next = { changed, over, swaps: [...state.swaps, { player, from, to, back }], score: 0, trouble: [] };

            changed.forEach((team, teamId) => {
                const before = board.get(teamId);
                next.score += team.cost - before.cost;
                team.problems.forEach(problem => {
                    if (before.problems.has(problem) && !(teamId === targetTeam && problem === key)) return;
                    next.score += BROKEN;
                    next.trouble.push(teamId);
                });
            });
            over.forEach((teamId, email) => (links.get(email) || []).forEach(link => {
                const met = isMet(link, who => seatIn(next, who));
                const wasMet = isMet(link, who => seat.get(who));
                if (link.soft) {
                    next.score += WEIGHTS.lastSeason * (Number(wasMet) - Number(met));
                    return;
                }
                if (met || (link.id !== id && !wasMet)) return;
                next.score += BROKEN;
                next.trouble.push(seatIn(next, link.a), seatIn(next, link.b));
            }));
            return next;
        };

        /**
         * Every swap with somebody on `teamId`, and every move that does not make sizes worse.
         * `joins` or `leaves` narrows it to one player coming to that team, or leaving it.
         */
        const around = (state, teamId, { joins, leaves }, consider) => {
            const here = teamIn(state, teamId);
            const free = (player, team) => !state.over.has(player.email) && mayMove(player, team.id, team.gms);
            const mine = here.players.filter(p => free(p, here) && (!leaves || p === leaves));
            board.forEach((_, otherId) => {
                if (otherId === teamId) return;
                const there = teamIn(state, otherId);
                const theirs = there.players.filter(p => free(p, there) && (!joins || p === joins));
                theirs.forEach(q => {
                    mine.forEach(p => consider(step(state, q, otherId, p, teamId)));
                    if (!leaves && there.players.length > here.players.length) consider(step(state, q, otherId, null, teamId));
                });
                if (joins || here.players.length <= there.players.length) return;
                mine.forEach(p => consider(step(state, p, teamId, null, otherId)));
            });
        };

        let states = [start];
        const limit = id.startsWith('one:') ? MAX_SWAPS_FOR_A_REQUEST : MAX_SWAPS;
        for (let depth = 1; depth <= limit; depth += 1) {
            let best = [];
            const consider = (state) => {
                if (best.length === KEEP && state.score >= best[KEEP - 1].score) return;
                best = [...best, state].sort((x, y) => x.score - y.score).slice(0, KEEP);
            };
            states.forEach(state => {
                if (state === start && wish) {
                    // The only first step worth taking moves one of the two: to the other, or away.
                    [[wish.a, wish.b], [wish.b, wish.a]].forEach(([moves, stays]) => {
                        const player = board.get(seat.get(moves)).players.find(p => p.email === moves);
                        around(state, seat.get(stays), wish.apart ? { leaves: player } : { joins: player }, next => {
                            if (isMet(wish, email => seatIn(next, email))) consider(next);
                        });
                    });
                    return;
                }
                new Set(state === start ? [targetTeam] : state.trouble).forEach(teamId => around(state, teamId, {}, consider));
            });
            if (best.length === 0) return null;
            if (best[0].trouble.length === 0) return best[0];
            states = best;
        }
        return null;
    };

    const fixes = [];
    const left = [];
    ids.forEach(id => {
        if (isSettled(id)) {
            fixes.push({ id, swaps: [] });
            return;
        }
        const wish = wishes.get(id);
        const streak = wish && !wish.apart && !isReciprocal(buddyPickMap, wish.a, wish.b) ? streaks.get(pairKey(wish.a, wish.b)) : 0;
        if (streak >= LONG_STREAK) {
            left.push({ id, needsPlaced: false, streak });
            return;
        }
        // Leaving the hand-placed players alone comes first even when moving them is allowed.
        const answer = search(id, false) || (movePlaced ? search(id, true) : null);
        if (!answer) {
            left.push({ id, needsPlaced: !movePlaced && !!search(id, true) });
            return;
        }
        board = new Map([...board].map(([teamId, team]) => [teamId, answer.changed.get(teamId) || team]));
        answer.over.forEach((teamId, email) => { seat.set(email, teamId); moved.add(email); });
        fixes.push({ id, swaps: answer.swaps });
    });
    return { fixes, left };
}

/** The plan as the reducer takes it. */
export const movesOf = (fixes) => fixes.flatMap(f => f.swaps.flatMap(s => [
    { email: s.player.email, to: s.to },
    ...(s.back ? [{ email: s.back.email, to: s.from }] : [])
]));
