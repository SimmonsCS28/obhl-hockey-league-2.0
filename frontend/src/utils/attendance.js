import { fmtGameDate, parseGameDate } from './gameTime.js';

// Wording and grouping for game attendance, shared by the player's dashboard, the GM's Game day list
// and the admin's suspension list. No reply is null everywhere, never a third kind of answer.

export const WORD = { GOING: 'Going', OUT: 'Out' };

// A night is a date with no time ('2027-01-07'). Noon keeps it on that date in Central.
const onNight = (night, opts) => fmtGameDate(`${night}T18:00:00Z`, opts);
export const longNight = night => onNight(night, { weekday: 'long', month: 'long', day: 'numeric' });
export const shortNight = night => onNight(night, { month: 'short', day: 'numeric' });
export const dayText = night => `${onNight(night, { weekday: 'long' })}, ${shortNight(night)}`;

const REASONS = {
    THREE_PENALTIES: 'three penalties in one game',
    FOUR_IN_TWO_GAMES: 'four penalties in two games',
    GAME_MISCONDUCT: 'game misconduct',
    TWO_MAJORS: 'two major penalties',
    MATCH_PENALTY: 'match penalty',
    FIGHTING: 'fighting',
    SECOND_SUSPENSION: 'second suspension this season',
    LEAGUE_DECISION: 'league decision',
};
const capital = text => text[0].toUpperCase() + text.slice(1);
export const reasonText = reason => capital(REASONS[reason] || REASONS.LEAGUE_DECISION);

/** A second suspension has no number of games either, but nobody has to decide it: the rules end their season. */
const restOfSeason = s => s.games == null && s.reason === 'SECOND_SUSPENSION';
export const needsDecision = s => s.games == null && !restOfSeason(s);

const hasStarted = (game, now) => parseGameDate(game.startsAt) <= now;

function closedText(game, now) {
    return hasStarted(game, now) ? 'The game has started, so' : 'Answers are closed for this game, so';
}

// ---- The player's own answer ----

function suspendedText(s) {
    const why = `${REASONS[s.reason] || REASONS.LEAGUE_DECISION} on ${shortNight(s.night)}`;
    if (restOfSeason(s)) return `You're suspended for the rest of the season: ${why}.`;
    if (s.games == null) return `You're suspended until you've met with the league: ${why}.`;
    const left = s.games - s.game;
    const back = left > 1 ? `you miss this one and the next ${left}` : left ? 'you miss this one and the next' : "you're back after this one";
    return `You're suspended for this game: ${why}. ${s.games > 1 ? `Game ${s.game} of ${s.games}, so ${back}` : capital(back)}.`;
}

export function question(game) {
    if (game.reply) return game.reply === 'GOING' ? "You're going" : "You're out";
    if (game.suspension) return needsDecision(game.suspension) ? "You can't play yet" : "You can't play this one";
    return game.movedFrom ? 'Are you still playing?' : 'Are you playing?';
}

/**
 * What to say beside the buttons, or null. `result` is what became of the last tap when it was not
 * saved: 'failed', 'closed' or 'moved', with the choice they made.
 */
export function playerNote(game, result, now = new Date()) {
    const still = game.reply && `You're still marked ${WORD[game.reply]}.`;
    if (result?.kind === 'closed') {
        if (still) return { tone: 'wait', text: `${closedText(game, now)} that wasn't saved. ${still}` };
        return { tone: 'wait', text: hasStarted(game, now) ? 'The game has started, so answers are closed.' : 'Answers are closed for this game.' };
    }
    if (result?.kind === 'moved') return { tone: 'bad', text: `This game is now on ${longNight(game.gameNight)}, so that wasn't saved.` };
    if (result?.kind === 'failed') {
        return { tone: 'bad', text: `Couldn't save that. ${still ? `${still} Tap ${WORD[result.choice]} to try again.` : 'Tap again to retry.'}` };
    }
    if (game.suspension) return { tone: 'stop', text: suspendedText(game.suspension) };
    if (game.open && game.movedFrom && !game.reply) {
        return { tone: 'wait', text: `This game moved from ${longNight(game.movedFrom)} to a new night, so we need your answer again.` };
    }
    return null;
}

// ---- The page a reminder links to ----

/** The question by name, because someone may open a link that was meant for a teammate. */
export function linkHeading(game, firstName) {
    if (!game.open && !game.reply) return 'Answers are closed';
    return question(game).replace(/\??$/, mark => `, ${firstName}${mark}`);
}

/** The line under the buttons, or in their place once the game is closed. */
export function linkFoot(game, justSaved, now = new Date()) {
    if (game.open) {
        if (game.reply) return `${justSaved ? 'Saved. ' : ''}You can switch here until the game starts.`;
        return game.suspension ? '' : 'Nothing is saved until you tap one.';
    }
    if (hasStarted(game, now)) return game.reply ? 'The game has started, so answers are closed.' : 'The game has started.';
    return game.reply ? 'Answers are closed for this game. Check the schedule, it may have changed.' : 'Check the schedule. This game may have changed.';
}

// ---- The GM's list ----

export const positionText = position => ({ F: 'Forward', D: 'Defense' })[position] || '';

export const suspensionTag = s => restOfSeason(s) ? 'Rest of the season'
    : s.games == null ? 'Until the league decides' : `Game ${s.game} of ${s.games}`;

export const fullName = person => `${person.firstName || ''} ${person.lastName || ''}`.trim();

/** Jersey order, like the roster below it. Players with no number come last, by name. */
export function groupSkaters(skaters) {
    const ordered = [...skaters].sort((a, b) => (a.jerseyNumber ?? Infinity) - (b.jerseyNumber ?? Infinity)
        || String(a.lastName).localeCompare(String(b.lastName)) || a.playerId - b.playerId);
    const groups = { NONE: [], OUT: [], GOING: [], SUSPENDED: [] };
    for (const skater of ordered) groups[groupOf(skater)].push(skater);
    return groups;
}
export const groupOf = skater => skater.suspension ? 'SUSPENDED' : skater.reply || 'NONE';

export function toReach(going, needed, open) {
    if (going >= needed) return `You have your ${needed}`;
    if (!open) return '';
    return going ? `${needed - going} more to reach ${needed}` : `Aim for ${needed}`;
}

/** Why the answer a GM just gave for `skater` was not saved. The skater is as they stand now. */
export function gmNote(skater, result, game, now = new Date()) {
    const name = fullName(skater);
    const stands = skater.reply ? `is still marked ${WORD[skater.reply]}` : 'still has no reply';
    if (result.kind === 'closed') return { tone: 'wait', text: `${closedText(game, now)} that wasn't saved. ${name} ${stands}.` };
    if (result.kind === 'moved') {
        return { tone: 'bad', text: `This game is now on ${longNight(result.gameNight)}, so that wasn't saved. Everyone is being asked again.` };
    }
    if (result.kind === 'suspended') return { tone: 'bad', text: `${name} is suspended now, so that wasn't saved.` };
    return { tone: 'bad', text: `Couldn't save that. ${name} ${stands}. Tap again to retry.` };
}

/** What a refused answer means, from the 409 the API sends back. */
export function refusal(body, shownNight) {
    if (!body.open) return 'closed';
    return body.gameNight !== shownNight ? 'moved' : 'suspended';
}

// ---- The league's suspension list ----

export const countGames = n => n === 1 ? '1 game' : `${n} games`;

/** What the rules alone say, e.g. "2 games". A league can also suspend someone no rule covers. */
export function rulesText(s) {
    if (s.ruleGames != null) return countGames(s.ruleGames);
    if (s.reason === 'LEAGUE_DECISION') return 'no suspension';
    return s.reason === 'SECOND_SUSPENSION' ? 'the rest of the season' : 'until the league decides';
}

export function standing(s) {
    if (s.games === 0) return 'Lifted by the league';
    if (s.games != null) return `${Math.min(s.served, s.games)} of ${s.games} served`;
    return restOfSeason(s) ? 'Out for the rest of the season' : 'Until the league decides';
}

export function standingDetail(s) {
    if (s.decidedByLeague) return `${s.games ? 'Set by the league. ' : ''}By the rules: ${rulesText(s)}.`;
    if (s.games != null) return '';
    return s.served ? `${countGames(s.served)} missed so far` : 'No games missed yet';
}

/** What applies now, for when a change was not saved. */
export function stillText(s) {
    const name = fullName(s);
    if (s.games === 0) return `${name}'s suspension is still lifted.`;
    if (s.games != null) return `${name} is still suspended for ${countGames(s.games)}.`;
    return `${name} is still out ${restOfSeason(s) ? 'for the rest of the season' : 'until the league decides'}.`;
}

export function suspensionGroups(list) {
    const over = list.filter(s => s.over);
    const running = list.filter(s => !s.over);
    return { decide: running.filter(needsDecision), serving: running.filter(s => !needsDecision(s)), finished: over };
}

/** What going back to the rules would mean for them. */
export function rulesResult(s) {
    if (s.ruleGames != null) return `The rules say: out for ${countGames(s.ruleGames)}.`;
    if (s.reason === 'LEAGUE_DECISION') return `The rules say: ${rulesText(s)}. ${s.firstName} can play the next game.`;
    return `The rules say: out ${s.reason === 'SECOND_SUSPENSION' ? 'for ' : ''}${rulesText(s)}.`;
}

/** What choosing `games` would mean for them. Games already missed count toward it. */
export function decisionResult(s, games) {
    const who = s.firstName, missed = s.served, left = games - missed;
    if (games === 0) return `This lifts the suspension. ${who} can play the next game.`;
    if (left <= 0) return `${who} has already missed ${missed}, so ${who} can play the next game.`;
    const remaining = left === 1 ? '1 is left' : `${left} are left`;
    return missed ? `${who} has already missed ${missed}, so ${remaining}.` : `${who} hasn't missed any yet, so ${remaining}.`;
}
