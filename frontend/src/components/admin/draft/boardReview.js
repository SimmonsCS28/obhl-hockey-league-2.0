import { averageRating, isDraftable, isRookie, TOP_RATING } from './autoDraft.js';
import { collectAllPlayers, isReciprocal } from './buddyGraph.js';
import { POSITION_DEFENSE, POSITION_FORWARD } from './draftSelectors.js';

/**
 * What the board looks like right now, in the terms rule 8 uses. Everything here is worked
 * out from the current board, not remembered from the auto-draft, so it stays true while the
 * operator moves people by hand and can be opened again at any point in the draft.
 */

const range = (values) => ({ min: Math.min(...values), max: Math.max(...values) });

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Lowest and highest team on each measure. */
export function boardEvenness(teams) {
    const staffed = teams.filter(t => t.players.length > 0);
    if (staffed.length === 0) return null;

    const fallback = averageRating(teams.flatMap(t => t.players));
    const rating = (p) => (p.skillRating > 0 ? p.skillRating : fallback);
    const averages = (keep) => staffed
        .map(t => mean(t.players.filter(keep).map(rating)))
        .filter(v => v !== null);
    const counts = (keep) => range(teams.map(t => t.players.filter(keep).length));
    const isDefence = (p) => p.position === POSITION_DEFENSE;

    return {
        size: counts(() => true),
        average: range(averages(() => true)),
        defence: counts(isDefence),
        gms: counts(p => p.isGm),
        referees: counts(p => p.isRef),
        refereeTotal: teams.flatMap(t => t.players).filter(p => p.isRef).length,
        topRated: counts(p => p.skillRating >= TOP_RATING),
        rookies: counts(isRookie)
    };
}

/**
 * Every same-team request, sorted into what rule 8b does with it.
 *
 *   mutual    - both asked. Kept together when the teams allow it.
 *   oneSided  - only `from` asked. Not acted on; listed so the board can decide by hand.
 *   unmatched - the typed name is nobody in this draft. Usually a nickname or a misspelling,
 *               which matters because it can hide a pair who did both ask.
 */
export function buddyRequests(playerPool, teams, buddyPickMap) {
    const everyone = collectAllPlayers(playerPool, teams);
    const byEmail = new Map(everyone.map(p => [p.email, p]));
    const teamOf = new Map(teams.flatMap(t => t.players.map(p => [p.email, t])));
    const names = new Set(everyone.map(p => `${p.firstName} ${p.lastName}`.toLowerCase().trim()));

    const mutual = [];
    const oneSided = [];
    const seen = new Set();
    Object.entries(buddyPickMap).forEach(([email, picks]) => {
        [...new Set(picks)].forEach(other => {
            if (other === email || !byEmail.has(email) || !byEmail.has(other)) return;
            const entry = {
                key: `${email}|${other}`,
                from: byEmail.get(email),
                to: byEmail.get(other),
                fromTeam: teamOf.get(email) || null,
                toTeam: teamOf.get(other) || null
            };
            entry.together = !!entry.fromTeam && entry.fromTeam === entry.toTeam;
            if (!isReciprocal(buddyPickMap, email, other)) {
                oneSided.push(entry);
                return;
            }
            const pair = [email, other].sort().join('|');
            if (seen.has(pair)) return;
            seen.add(pair);
            mutual.push(entry);
        });
    });

    const unmatched = everyone.flatMap(player => (player.buddyPick || '')
        .split(',')
        .map(name => name.trim())
        .filter(name => name && !names.has(name.toLowerCase()))
        .map(name => ({ key: `${player.email}|${name}`, from: player, name })));

    return { mutual, oneSided, unmatched };
}

/** Things that would make the result less trustworthy than it looks. */
export function boardProblems(playerPool, teams) {
    const drafted = teams.flatMap(t => t.players);
    return {
        teamsWithoutGm: teams.filter(t => !t.players.some(p => p.isGm)),
        unrated: drafted.filter(p => !(p.skillRating > 0)),
        noPosition: drafted.filter(p =>
            p.position !== POSITION_FORWARD && p.position !== POSITION_DEFENSE),
        goaliesInPool: playerPool.filter(p => !isDraftable(p))
    };
}
