/**
 * The period model a game is scored under.
 *
 * LiveScoreEntry had this hardcoded in about a dozen places — `{1:'1',2:'2',3:'3',4:'OT'}`, a
 * `periodMaxMin` returning 20 or 5, and `['1','2','3','OT']` option lists. That is fine while every
 * game is three twenty-minute periods, and wrong the moment the C League Classic plays two fifteens.
 *
 * Extracting it rather than forking the component is deliberate: LiveScoreEntry is 1,800 lines with
 * no tests and three separate rounds of bug-fix history behind it (FINALIZE_GAME_HANDBACK,
 * UNFINALIZE_GAME_HANDBACK, PENALTY_ALERT_AND_UNSAVED_HANDBACK). A second copy would double that
 * surface. It takes `rules` as a prop defaulting to leagueRules, so every existing call site
 * behaves exactly as before.
 *
 * Period integers match what game_events stores (CHECK period BETWEEN 1 AND 5): regulation periods
 * count up from 1, then overtime, then shootout.
 */

/** Penalty lengths by how the clock is running (league game rule 14b). */
export const penaltyLengths = [
    { clock: 'Running time', lengths: [[3, 'Minor'], [6, 'Major']] },
    { clock: 'Stop time', lengths: [[2, 'Minor'], [4, 'Double minor'], [5, 'Major']] },
    { clock: 'Any time', lengths: [[10, 'Misconduct']] },
];

function makeRules({ regulationPeriods, regulationMinutes, otMinutes, allowsOT, suddenDeath, hasStopTime }) {
    const labels = [];
    for (let i = 1; i <= regulationPeriods; i++) labels.push(String(i));
    if (allowsOT) labels.push('OT');

    const intToLabel = {};
    const labelToInt = {};
    for (let i = 1; i <= regulationPeriods; i++) {
        intToLabel[i] = String(i);
        labelToInt[String(i)] = i;
    }
    intToLabel[regulationPeriods + 1] = 'OT';
    labelToInt.OT = regulationPeriods + 1;
    intToLabel[regulationPeriods + 2] = 'SO';
    labelToInt.SO = regulationPeriods + 2;

    const isOvertime = (period) =>
        period === 'OT' || period === labelToInt.OT || period === 'SO' || period === labelToInt.SO;

    // The clock stops in overtime and for the last three minutes of regulation, unless a team leads
    // by four or more (league game rules 2 and 5).
    const isStopTime = (period, clock, lead) => {
        if (!hasStopTime) return false;
        if (isOvertime(period)) return true;
        if (!clock || String(period) !== String(regulationPeriods) || lead >= 4) return false;
        const [minutes, seconds] = clock.split(':').map(Number);
        return minutes * 60 + seconds <= 3 * 60;
    };

    return {
        regulationPeriods,
        /** Ordered labels for pickers: ['1','2','3','OT'] or ['1','2'] when there is no overtime. */
        periods: labels,
        intToLabel: (p) => intToLabel[p] || '1',
        labelToInt: (l) => labelToInt[l] ?? 1,
        /** Sort key, so period lists order correctly regardless of label. */
        order: (label) => labelToInt[label] ?? 99,
        maxMinutes: (period) => (isOvertime(period) ? otMinutes : regulationMinutes),
        isOvertime,
        /**
         * Minutes a new minor penalty starts on: 3 in running time, 2 in stop time.
         * @param clock valid time left as "M:SS", or empty while the scorekeeper is still typing it
         * @param lead goals separating the teams
         */
        minorMinutes: (period, clock, lead) => (isStopTime(period, clock, lead) ? 2 : 3),
        allowsOT,
        /** Overtime ends on the first goal — the scorer should say so rather than imply a clock. */
        suddenDeath,
    };
}

/** Three twenty-minute periods plus a five-minute overtime. Unchanged behaviour. */
export const leagueRules = makeRules({
    regulationPeriods: 3,
    regulationMinutes: 20,
    otMinutes: 5,
    allowsOT: true,
    suddenDeath: false,
    hasStopTime: true,
});

/**
 * C League Classic rules for one game.
 *
 * Group-stage games have no overtime and may end tied — that is what the points system is for.
 * Elimination games (bracket, placement, consolation) go to sudden death, because somebody has to
 * advance or be placed.
 *
 * Every period is running time, overtime included: the league's stop-time window does not apply.
 *
 * @param game the game row; reads tournamentStage, periodCount and periodMinutes. The game is the
 *   preferred source for both period fields: they are stamped onto it when the schedule is
 *   generated, so a game keeps the rules it was played under and the scorekeeper needs nothing but
 *   the game itself. That matters here because no caller passes the tournament -- LiveScoreEntry
 *   resolves its own rules from the game it loaded.
 * @param tournament optional fallback for games predating those columns. The final fallback of 20
 *   is the Classic's own format, confirmed against previous years' schedules.
 */
export function tournamentRules(game, tournament) {
    const groupStages = ['POOL', 'ROUND_ROBIN'];
    const isGroupGame = groupStages.includes(game?.tournamentStage);

    return makeRules({
        regulationPeriods: game?.periodCount ?? tournament?.periodCount ?? 2,
        regulationMinutes: game?.periodMinutes ?? tournament?.periodMinutes ?? 20,
        otMinutes: game?.periodMinutes ?? tournament?.periodMinutes ?? 20,
        allowsOT: !isGroupGame,
        suddenDeath: !isGroupGame,
        hasStopTime: false,
    });
}

/** Picks the right rules for a game without the caller needing to know the game type. */
export function rulesForGame(game, tournament) {
    return game?.gameType === 'TOURNAMENT' ? tournamentRules(game, tournament) : leagueRules;
}
