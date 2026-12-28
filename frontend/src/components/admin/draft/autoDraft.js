import { isReciprocal } from './buddyGraph.js';
import { POSITION_DEFENSE } from './draftSelectors.js';
import { LONG_STREAK, bothAsked, teammateStreaks } from './pastTeams.js';

/**
 * Auto-draft: places everyone in the pool so the teams come out even.
 *
 * It follows league rule 8 rather than imitating GMs taking turns, because the rule says the
 * draft is not one: talent is spread evenly while also spreading defenders, referees and GMs
 * and keeping together the pairs who asked for each other. Beyond the rule, it tries not to put
 * last season's teammates back together, and tries harder the longer it has been going on.
 *
 * How it works: deal everyone out at random to equal-sized teams, then make a long run of
 * small trades, keeping the ones that make the board more even (and, early on, a few that do
 * not, so it does not get stuck on the first decent answer). Every rule below is one line in
 * teamCost(), so changing what matters means changing a weight, not the method.
 *
 * Anyone already on a team when it runs stays there. The operator put them there on purpose.
 */

/** Rule 11: players rated 9 and up get a goal limit, so they are worth spreading by count. */
export const TOP_RATING = 9;
export const POSITION_GOALIE = 'Goalie';

/**
 * What one unit of unevenness costs. Only the sizes relative to each other matter.
 *
 * One GM per team outranks everything, because finalize refuses a board without it, and a
 * two-way same-team request is worth more than the imbalance it causes. After those comes the
 * league's own order (Cole, 2026-12-27): a solid defense on every team first, then forwards.
 */
export const WEIGHTS = {
    gm: 20000,
    // Defense: how many, how good, and not made up of people nobody has rated. The number comes
    // before the ratings by a long way. Otherwise a team that was handed strong defenders would
    // be given weak ones on top, because those pull its average back toward everyone else's.
    defenceCount: 10000,
    defenceAverage: 300,
    unratedDefence: 15,
    pair: 200,
    // Teammates again. Two who both asked for each other are not counted.
    longStreak: 100,
    lastSeason: 12,
    // Then the team as a whole, and forwards. With the defense settled an even team means even
    // forwards, so theirs is only a nudge: on a team that was handed a strong defense, it is
    // better for the forwards to be lighter and the team level than the other way round.
    forwardAverage: 20,
    average: 400,
    noOneAtPosition: 200,
    topRated: 15,
    referee: 12,
    unrated: 12,
    rookie: 5,
    ratingSpread: 1.5
};

const TRADES_PER_ATTEMPT = 60000;
const ATTEMPTS = 8;
const START_HEAT = 120;
const END_HEAT = 0.02;

/** Small seeded generator, so a given seed always gives the same teams and tests can rely on it. */
function seededRandom(seed) {
    let state = seed | 0;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const isRookie = (player) =>
    (player.status ? player.status === 'Rookie' : !player.isVeteran);

/** Goalies are assigned to games week by week, never drafted onto a team. */
export const isDraftable = (player) => player.position !== POSITION_GOALIE;

/** The average rating of everyone who has one. Stands in for a missing rating, because
 *  counting it as zero would make that player look like the weakest in the league. */
export function averageRating(players) {
    const rated = players.filter(p => p.skillRating > 0);
    return rated.length ? rated.reduce((sum, p) => sum + p.skillRating, 0) / rated.length : 0;
}

/**
 * How many players each team should end up with: the pool goes to whichever team is smallest,
 * so teams finish level, and one the operator already overfilled simply gets nobody.
 */
function targetSizes(startingSizes, poolSize, random) {
    const sizes = [...startingSizes];
    for (let n = 0; n < poolSize; n += 1) {
        const smallest = Math.min(...sizes);
        const candidates = sizes.flatMap((size, i) => (size === smallest ? [i] : []));
        sizes[candidates[Math.floor(random() * candidates.length)]] += 1;
    }
    return sizes;
}

function shuffled(list, random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * Returns `{ [teamId]: [players to add] }`. Does not touch the board: the reducer applies it,
 * which is what makes the whole thing one Undo.
 */
export function planAutoDraft({ playerPool, teams, buddyPickMap = {}, history = [], seed = 1 }) {
    const pool = playerPool.filter(isDraftable);
    const plan = Object.fromEntries(teams.map(t => [t.id, []]));
    if (teams.length === 0 || pool.length === 0) return plan;

    const random = seededRandom(seed);
    const seated = teams.flatMap((team, t) => team.players.map(player => ({ player, team: t })));
    const everyone = [...seated.map(s => s.player), ...pool];
    const firstFree = seated.length;
    const count = everyone.length;
    const teamCount = teams.length;

    // Plain numbers, worked out once: the loop below reads these a few million times.
    const fallback = averageRating(everyone);
    const info = everyone.map(p => {
        const rating = p.skillRating > 0 ? p.skillRating : fallback;
        return {
            rating,
            square: rating * rating,
            defence: p.position === POSITION_DEFENSE ? 1 : 0,
            unratedDefence: p.position === POSITION_DEFENSE && !(p.skillRating > 0) ? 1 : 0,
            gm: p.isGm ? 1 : 0,
            referee: p.isRef ? 1 : 0,
            // Counted as well as averaged: an average hides a team made mostly of guesses, and
            // the board shows a missing rating as 0, so a bunch of them reads as a weak team.
            unrated: p.skillRating > 0 ? 0 : 1,
            topRated: rating >= TOP_RATING ? 1 : 0,
            rookie: isRookie(p) ? 1 : 0
        };
    });
    const total = (key) => info.reduce((sum, p) => sum + p[key], 0);
    const defenders = total('defence');
    const defenceRating = info.reduce((sum, p) => sum + p.defence * p.rating, 0);
    const ideal = {
        average: total('rating') / count,
        square: total('square') / count,
        defenceAverage: defenders ? defenceRating / defenders : 0,
        unratedDefence: total('unratedDefence') / teamCount,
        forwardAverage: count > defenders ? (total('rating') - defenceRating) / (count - defenders) : 0,
        gm: total('gm') / teamCount,
        referee: total('referee') / teamCount,
        unrated: total('unrated') / teamCount,
        topRated: total('topRated') / teamCount,
        rookie: total('rookie') / teamCount
    };

    // The fewestDefence and most defenders a team should end up with, allowing for the ones already
    // seated: a team that has more than its share gets no more, and the others split the rest.
    const seatedDefence = teams.map(team => team.players.filter(p => p.position === POSITION_DEFENSE).length);
    const levelled = targetSizes(seatedDefence, defenders - seatedDefence.reduce((sum, n) => sum + n, 0), random);
    const fewestDefence = Math.min(...levelled);
    const mostDefence = Math.max(fewestDefence, ...levelled.filter((n, i) => n > seatedDefence[i]));

    // Rule 8b: a same-team request counts only when both players made it.
    const indexByEmail = new Map(everyone.map((p, i) => [p.email, i]));
    const partners = everyone.map((p, i) =>
        (buddyPickMap[p.email] || [])
            .filter(email => email !== p.email && isReciprocal(buddyPickMap, p.email, email))
            .map(email => indexByEmail.get(email))
            .filter(j => j !== undefined && j !== i));

    // Everyone each player should rather not be with again, as [who, what it costs].
    const again = everyone.map(() => []);
    teammateStreaks(history).forEach((seasons, key) => {
        if (bothAsked(buddyPickMap, key)) return;
        const [a, b] = key.split('|').map(email => indexByEmail.get(email));
        if (a === undefined || b === undefined) return;
        const costs = seasons >= LONG_STREAK ? WEIGHTS.longStreak : WEIGHTS.lastSeason;
        again[a].push([b, costs]);
        again[b].push([a, costs]);
    });
    /** What it costs player i, in repeated teammates, to be on team t. */
    const repeats = (i, t, teamOf, except) => {
        let cost = 0;
        for (const [j, costs] of again[i]) if (teamOf[j] === t && j !== except) cost += costs;
        return cost;
    };

    const teamCost = (members, t, teamOf) => {
        let rating = 0; let square = 0;
        let defence = 0; let defenceSum = 0; let unratedDefence = 0;
        let gm = 0; let referee = 0; let unrated = 0; let topRated = 0; let rookie = 0; let together = 0;
        for (const i of members) {
            const p = info[i];
            rating += p.rating;
            square += p.square;
            if (p.defence) {
                defence += 1;
                defenceSum += p.rating;
                unratedDefence += p.unratedDefence;
            }
            gm += p.gm;
            referee += p.referee;
            unrated += p.unrated;
            topRated += p.topRated;
            rookie += p.rookie;
            for (const j of partners[i]) if (teamOf[j] === t) together += 0.5;
        }
        const size = members.length || 1;
        const forwards = members.length - defence;
        // Squared, so one team far out costs more than several teams slightly out.
        const off = (value, target) => (value - target) * (value - target);

        return WEIGHTS.defenceCount * off(defence, Math.min(Math.max(defence, fewestDefence), mostDefence))
            + (defence
                ? WEIGHTS.defenceAverage * off(defenceSum / defence, ideal.defenceAverage)
                : WEIGHTS.noOneAtPosition)
            + WEIGHTS.unratedDefence * off(unratedDefence, ideal.unratedDefence)
            + (forwards
                ? WEIGHTS.forwardAverage * off((rating - defenceSum) / forwards, ideal.forwardAverage)
                : WEIGHTS.noOneAtPosition)
            + WEIGHTS.average * off(rating / size, ideal.average)
            + WEIGHTS.ratingSpread * off(square / size, ideal.square)
            + WEIGHTS.gm * off(gm, ideal.gm)
            + WEIGHTS.referee * off(referee, ideal.referee)
            + WEIGHTS.unrated * off(unrated, ideal.unrated)
            + WEIGHTS.topRated * off(topRated, ideal.topRated)
            + WEIGHTS.rookie * off(rookie, ideal.rookie)
            - WEIGHTS.pair * together;
    };

    const oneOf = (list) => list[Math.floor(random() * list.length)];
    const movable = pool.map((_, i) => firstFree + i);
    const sameKind = [0, 1].map(defence => movable.filter(i => info[i].defence === defence));
    let best = null;

    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        const teamOf = seated.map(s => s.team);
        const members = teams.map(() => []);
        seated.forEach((s, i) => members[s.team].push(i));

        const sizes = targetSizes(members.map(m => m.length), pool.length, random);
        const queue = shuffled(movable, random);
        sizes.forEach((size, t) => {
            while (members[t].length < size) {
                const i = queue.pop();
                members[t].push(i);
                teamOf[i] = t;
            }
        });

        const cost = members.map((m, t) => teamCost(m, t, teamOf));
        // Kept apart from the rest because it is a sum over pairs, so a trade changes it only by
        // what the two players traded bring, and there is no need to go over both teams again.
        let repeatCost = everyone.reduce((sum, _, i) => sum + repeats(i, teamOf[i], teamOf), 0) / 2;

        for (let n = 0; teamCount > 1 && n < TRADES_PER_ATTEMPT; n += 1) {
            const heat = START_HEAT * (END_HEAT / START_HEAT) ** (n / TRADES_PER_ATTEMPT);
            const i = oneOf(movable);
            const from = teamOf[i];

            // Mostly swaps. Now and then one player moves over instead, but only from a team
            // with one more player than the other, which keeps the set of roster sizes the same.
            let j = -1;
            let to;
            const kind = random();
            if (kind < 0.1) {
                to = Math.floor(random() * teamCount);
                if (members[from].length !== members[to].length + 1) continue;
            } else {
                // Half the time like for like, a defender for a defender. That is the only kind of
                // swap that can still improve one group once every team has the right number.
                j = oneOf(kind < 0.6 ? sameKind[info[i].defence] : movable);
                // Some swaps go straight for a partner's team. Left to chance, a pair can stay
                // apart only because the one swap that would join them never came up.
                if (kind < 0.25 && partners[i].length > 0) {
                    const mate = oneOf(partners[i]);
                    const there = members[teamOf[mate]].filter(m => m >= firstFree && m !== mate);
                    if (there.length === 0) continue;
                    j = oneOf(there);
                }
                to = teamOf[j];
                if (to === from) continue;
            }

            const moreRepeats = repeats(i, to, teamOf, j) - repeats(i, from, teamOf)
                + (j >= 0 ? repeats(j, from, teamOf, i) - repeats(j, to, teamOf) : 0);

            teamOf[i] = to;
            if (j >= 0) teamOf[j] = from;
            const nextFrom = members[from].filter(m => m !== i);
            const nextTo = members[to].filter(m => m !== j);
            nextTo.push(i);
            if (j >= 0) nextFrom.push(j);

            const costFrom = teamCost(nextFrom, from, teamOf);
            const costTo = teamCost(nextTo, to, teamOf);
            const change = costFrom + costTo - cost[from] - cost[to] + moreRepeats;

            if (change <= 0 || random() < Math.exp(-change / heat)) {
                members[from] = nextFrom;
                members[to] = nextTo;
                cost[from] = costFrom;
                cost[to] = costTo;
                repeatCost += moreRepeats;
            } else {
                teamOf[i] = from;
                if (j >= 0) teamOf[j] = to;
            }
        }

        const score = cost.reduce((sum, c) => sum + c, 0) + repeatCost;
        if (!best || score < best.score) best = { score, teamOf };
    }

    pool.forEach((player, i) => {
        plan[teams[best.teamOf[firstFree + i]].id].push(player);
    });
    return plan;
}
