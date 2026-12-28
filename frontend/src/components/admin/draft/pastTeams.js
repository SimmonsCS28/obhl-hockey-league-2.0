import { isReciprocal } from './buddyGraph.js';

/**
 * Who has been on a team with whom, season after season.
 *
 * Teams are redrafted every season, so "the same team again" means the same people, not the
 * same name on the sweater. A streak is counted back from the league's last season and ends at
 * the first one the two did not share.
 */

/** Past seasons in a row that make a pair worth breaking up: this one would be their third. */
export const LONG_STREAK = 2;

const clean = (text) => (text || '').trim().toLowerCase();

export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Past seasons from the site, latest first, reduced to the people in this draft and keyed the
 * way the board keys them. Somebody who has changed their email since is found by name instead,
 * as long as nobody else in the draft has it.
 *
 * Stops at a season with no teams on record: what happened before a gap says nothing certain
 * about seasons in a row.
 */
export function resolvePastTeams(seasons, people) {
    const byEmail = new Map(people.map(p => [clean(p.email), p.email]));
    const byName = new Map();
    people.forEach(p => {
        const name = clean(`${p.firstName} ${p.lastName}`);
        byName.set(name, byName.has(name) ? null : p.email);
    });

    const gap = seasons.findIndex(s => s.teams.length === 0);
    return (gap < 0 ? seasons : seasons.slice(0, gap)).map(season => {
        const here = new Set(season.teams.flat().map(p => byEmail.get(clean(p.email))).filter(Boolean));
        const find = (p) => {
            const known = byEmail.get(clean(p.email));
            if (known) return known;
            const named = byName.get(clean(p.name));
            return named && !here.has(named) ? named : null;
        };
        return {
            name: season.name,
            teams: season.teams.map(team => [...new Set(team.map(find).filter(Boolean))]).filter(team => team.length > 1)
        };
    });
}

/** Map of pairKey -> how many seasons in a row, up to the last one, those two were teammates. */
export function teammateStreaks(history) {
    const streaks = new Map();
    let running = null;
    (history || []).every((season, back) => {
        const together = new Set(season.teams.flatMap(team => team.flatMap((a, i) => team.slice(i + 1).map(b => pairKey(a, b)))));
        running = running === null ? [...together] : running.filter(key => together.has(key));
        running.forEach(key => streaks.set(key, back + 1));
        return running.length > 0;
    });
    return streaks;
}

/** Two players who both asked for each other are meant to be together, however long it has been. */
export const bothAsked = (buddyPickMap, key) => {
    const [a, b] = key.split('|');
    return isReciprocal(buddyPickMap, a, b);
};
