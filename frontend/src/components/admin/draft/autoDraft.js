import { isReciprocal } from './buddyGraph.js';
import { POSITION_DEFENSE } from './draftSelectors.js';

/**
 * Auto-draft: places everyone in the pool so the teams come out even.
 *
 * It follows league rule 8 rather than imitating GMs taking turns, because the rule says the
 * draft is not one: talent is spread evenly while also spreading defenders, referees and GMs
 * and keeping together the pairs who asked for each other.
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
 * One GM per team outranks everything, because finalize refuses a board without it. Then a
 * two-way same-team request, which is worth more than any small imbalance the trade causes.
 */
const WEIGHTS = {
    gm: 500,
    pair: 80,
    average: 400,
    positionAverage: 60,
    noOneAtPosition: 200,
    defence: 20,
    referee: 12,
    unrated: 12,
    topRated: 10,
    ratingSpread: 1.5,
    rookie: 5
};

const TRADES_PER_ATTEMPT = 60000;
const ATTEMPTS = 8;
const START_HEAT = 30;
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
export function planAutoDraft({ playerPool, teams, buddyPickMap = {}, seed = 1 }) {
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
    const defenceRating = info.reduce((sum, p) => sum + (p.defence ? p.rating : 0), 0);
    const ideal = {
        average: total('rating') / count,
        square: total('square') / count,
        defenceAverage: defenders ? defenceRating / defenders : 0,
        forwardAverage: count > defenders ? (total('rating') - defenceRating) / (count - defenders) : 0,
        defence: defenders / teamCount,
        gm: total('gm') / teamCount,
        referee: total('referee') / teamCount,
        unrated: total('unrated') / teamCount,
        topRated: total('topRated') / teamCount,
        rookie: total('rookie') / teamCount
    };

    // Rule 8b: a same-team request counts only when both players made it.
    const indexByEmail = new Map(everyone.map((p, i) => [p.email, i]));
    const partners = everyone.map((p, i) =>
        (buddyPickMap[p.email] || [])
            .filter(email => email !== p.email && isReciprocal(buddyPickMap, p.email, email))
            .map(email => indexByEmail.get(email))
            .filter(j => j !== undefined && j !== i));

    const teamCost = (members, t, teamOf) => {
        let rating = 0; let square = 0; let defence = 0; let defenceSum = 0;
        let gm = 0; let referee = 0; let unrated = 0; let topRated = 0; let rookie = 0; let together = 0;
        for (const i of members) {
            const p = info[i];
            rating += p.rating;
            square += p.square;
            if (p.defence) { defence += 1; defenceSum += p.rating; }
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

        return WEIGHTS.average * off(rating / size, ideal.average)
            + (defence
                ? WEIGHTS.positionAverage * off(defenceSum / defence, ideal.defenceAverage)
                : WEIGHTS.noOneAtPosition)
            + (forwards
                ? WEIGHTS.positionAverage * off((rating - defenceSum) / forwards, ideal.forwardAverage)
                : WEIGHTS.noOneAtPosition)
            + WEIGHTS.ratingSpread * off(square / size, ideal.square)
            + WEIGHTS.defence * off(defence, ideal.defence)
            + WEIGHTS.gm * off(gm, ideal.gm)
            + WEIGHTS.referee * off(referee, ideal.referee)
            + WEIGHTS.unrated * off(unrated, ideal.unrated)
            + WEIGHTS.topRated * off(topRated, ideal.topRated)
            + WEIGHTS.rookie * off(rookie, ideal.rookie)
            - WEIGHTS.pair * together;
    };

    const pick = () => firstFree + Math.floor(random() * (count - firstFree));
    let best = null;

    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        const teamOf = seated.map(s => s.team);
        const members = teams.map(() => []);
        seated.forEach((s, i) => members[s.team].push(i));

        const sizes = targetSizes(members.map(m => m.length), pool.length, random);
        const queue = shuffled(pool.map((_, i) => firstFree + i), random);
        sizes.forEach((size, t) => {
            while (members[t].length < size) {
                const i = queue.pop();
                members[t].push(i);
                teamOf[i] = t;
            }
        });

        const cost = members.map((m, t) => teamCost(m, t, teamOf));

        for (let n = 0; teamCount > 1 && n < TRADES_PER_ATTEMPT; n += 1) {
            const heat = START_HEAT * (END_HEAT / START_HEAT) ** (n / TRADES_PER_ATTEMPT);
            const i = pick();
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
                j = pick();
                // Some swaps go straight for a partner's team. Left to chance, a pair can stay
                // apart only because the one swap that would join them never came up.
                if (kind < 0.25 && partners[i].length > 0) {
                    const mate = partners[i][Math.floor(random() * partners[i].length)];
                    const there = members[teamOf[mate]].filter(m => m >= firstFree && m !== mate);
                    if (there.length === 0) continue;
                    j = there[Math.floor(random() * there.length)];
                }
                to = teamOf[j];
                if (to === from) continue;
            }

            teamOf[i] = to;
            if (j >= 0) teamOf[j] = from;
            const nextFrom = members[from].filter(m => m !== i);
            const nextTo = members[to].filter(m => m !== j);
            nextTo.push(i);
            if (j >= 0) nextFrom.push(j);

            const costFrom = teamCost(nextFrom, from, teamOf);
            const costTo = teamCost(nextTo, to, teamOf);
            const change = costFrom + costTo - cost[from] - cost[to];

            if (change <= 0 || random() < Math.exp(-change / heat)) {
                members[from] = nextFrom;
                members[to] = nextTo;
                cost[from] = costFrom;
                cost[to] = costTo;
            } else {
                teamOf[i] = from;
                if (j >= 0) teamOf[j] = to;
            }
        }

        const score = cost.reduce((sum, c) => sum + c, 0);
        if (!best || score < best.score) best = { score, teamOf };
    }

    pool.forEach((player, i) => {
        plan[teams[best.teamOf[firstFree + i]].id].push(player);
    });
    return plan;
}
