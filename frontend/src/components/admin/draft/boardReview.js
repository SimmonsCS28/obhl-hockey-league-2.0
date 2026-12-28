import { averageRating, isDraftable, isRookie, TOP_RATING } from './autoDraft.js';
import { collectAllPlayers, isReciprocal } from './buddyGraph.js';
import { POSITION_DEFENSE, POSITION_FORWARD } from './draftSelectors.js';
import { LONG_STREAK, bothAsked, pairKey, teammateStreaks } from './pastTeams.js';

/**
 * What the board looks like right now, in the terms rule 8 uses. Everything here is worked
 * out from the current board. The recap keeps its own list of what the auto-draft left behind,
 * and recapItems() sets that against the board as it is now.
 */

const range = (values) => ({ min: Math.min(...values), max: Math.max(...values) });

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

const isDefence = (p) => p.position === POSITION_DEFENSE;

/** One line of numbers per team. A missing rating counts as the average, as it does in the draft. */
export function teamNumbers(teams, fallback = averageRating(teams.flatMap(t => t.players))) {
    const rated = (players) => mean(players.map(p => (p.skillRating > 0 ? p.skillRating : fallback)));
    return teams.map(team => {
        const defenders = team.players.filter(isDefence);
        const forwards = team.players.filter(p => !isDefence(p));
        return {
            team,
            size: team.players.length,
            average: rated(team.players),
            defence: defenders.length,
            defenceAverage: rated(defenders),
            unratedDefence: defenders.filter(p => !(p.skillRating > 0)).length,
            forwards: forwards.length,
            forwardAverage: rated(forwards),
            gms: team.players.filter(p => p.isGm).length,
            referees: team.players.filter(p => p.isRef).length,
            topRated: team.players.filter(p => p.skillRating >= TOP_RATING).length,
            rookies: team.players.filter(isRookie).length,
            unrated: team.players.filter(p => !(p.skillRating > 0)).length
        };
    });
}

/** Lowest and highest team on each measure. */
export function boardEvenness(teams) {
    const rows = teamNumbers(teams);
    if (!rows.some(r => r.size > 0)) return null;
    const over = (key) => range(rows.map(r => r[key]).filter(v => v !== null));
    return {
        size: over('size'),
        average: over('average'),
        defence: over('defence'),
        defenceAverage: rows.some(r => r.defence) ? over('defenceAverage') : null,
        forwardAverage: rows.some(r => r.forwards) ? over('forwardAverage') : null,
        gms: over('gms'),
        referees: over('referees'),
        refereeTotal: rows.reduce((sum, r) => sum + r.referees, 0),
        topRated: over('topRated'),
        rookies: over('rookies')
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

/**
 * How far off the league a team has to be before it is worth a person's time. An auto-draft from
 * an empty board lands well inside all of these, so what they catch is a board that was partly
 * placed by hand, before or after, or a sign-up list that cannot be split evenly.
 */
const WEAK = { defence: 0.75, forwards: 0.5, team: 0.4 };

const fullName = (p) => `${p.firstName} ${p.lastName}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0]);
const SHARED_NAME = ' (name shared by two players)';

export const CONCERN_SECTIONS = [
    { id: 'teams', label: 'Teams' },
    { id: 'pairs', label: 'Both players asked, but they are apart' },
    { id: 'again', label: 'Together for a third season or more' },
    { id: 'players', label: 'Players' },
    { id: 'requests', label: 'Only one player asked' },
    { id: 'names', label: 'Buddy names the board could not match' }
];

/** Teammates now who were teammates last season too: `[{ key, a, b, team, seasons }]`, longest first. */
export function repeatTeammates(teams, history) {
    const seat = new Map(teams.flatMap(team => team.players.map(player => [player.email, { player, team }])));
    return [...teammateStreaks(history)].flatMap(([key, seasons]) => {
        const [a, b] = key.split('|').map(email => seat.get(email));
        return a && b && a.team === b.team ? [{ key, a: a.player, b: b.player, team: a.team, seasons }] : [];
    }).sort((x, y) => y.seasons - x.seasons);
}

/** What a team is held up against: its share of each count, and the league's average ratings. */
export function leagueNorms(teams) {
    const rows = teamNumbers(teams);
    const share = (key) => rows.reduce((sum, r) => sum + r[key], 0) / (rows.length || 1);
    return {
        usual: {
            size: share('size'), defence: share('defence'), forwards: share('forwards'), referees: share('referees'),
            topRated: share('topRated'), rookies: share('rookies'), unrated: share('unrated')
        },
        league: teamNumbers([{ id: 0, players: teams.flatMap(t => t.players) }])[0]
    };
}

/** What stands out about one team, given its row from teamNumbers. */
export function teamProblems(r, { usual, league }) {
    if (league.size === 0) return [];
    const found = [];
    const add = (key, title, detail) => found.push({ key, title, detail });
    const most = (n) => `Most teams have about ${Math.round(n)}.`;
    const rated = (value, against) => `Rated ${value.toFixed(1)} on average. The league is at ${against.toFixed(1)}.`;

    if (r.gms === 0) add('gm', 'has no GM', 'Every team needs one before the draft can be finalized.');
    if (r.gms > 1) add('gms', `has ${r.gms} GMs`, 'Another team may be left without one.');

    if (usual.defence - r.defence >= 1) add('few-defence', 'is short on defense', `${plural(r.defence, 'defender')}. ${most(usual.defence)}`);
    else if (r.defence && league.defenceAverage - r.defenceAverage >= WEAK.defence) add('weak-defence', 'is weak on defense', rated(r.defenceAverage, league.defenceAverage));
    if (r.defence - usual.defence >= 1.5) add('many-defence', 'has more than its share of defense', `${plural(r.defence, 'defender')}. ${most(usual.defence)}`);
    if (r.unratedDefence >= 2) add('unrated-defence', 'has a defense nobody has rated', `${r.unratedDefence} of its ${r.defence} defenders have no rating, so its strength there is a guess.`);

    if (usual.forwards - r.forwards >= 2) add('few-forwards', 'is short on forwards', `${plural(r.forwards, 'forward')}. ${most(usual.forwards)}`);
    else if (r.forwards && league.forwardAverage - r.forwardAverage >= WEAK.forwards) add('weak-forwards', 'is weak at forward', rated(r.forwardAverage, league.forwardAverage));

    if (r.size && league.average - r.average >= WEAK.team) add('weak', 'is weaker than the rest overall', rated(r.average, league.average));
    if (r.size && r.average - league.average >= WEAK.team) add('strong', 'is stronger than the rest overall', rated(r.average, league.average));
    if (usual.size - r.size >= 1.5) add('size', 'is short of players', `${plural(r.size, 'player')}. ${most(usual.size)}`);

    if (r.topRated - usual.topRated >= 2) add('top', `has ${r.topRated} players rated ${TOP_RATING} or 10`, most(usual.topRated));
    if (r.rookies - usual.rookies >= 2) add('rookies', `has ${r.rookies} rookies`, most(usual.rookies));
    if (r.unrated - usual.unrated >= 1.5) add('unrated', `has ${r.unrated} players without a rating`, 'That makes its strength mostly a guess.');
    if (r.referees === 0 && usual.referees >= 1) add('referee', 'has no referee', `${league.referees} are signed up, enough for one each.`);
    return found;
}

/**
 * Everything about a board a person may want to act on, most important first.
 *
 * Each has an id that stays the same for as long as the same thing is wrong, so a check mark
 * stays on it while the wording follows the numbers, and so the recap can tell when a move has
 * put it right. `show` says what on the board to jump to, and `fixable` that moving players
 * could settle it, which is what auto-fix goes by.
 */
export function boardConcerns(playerPool, teams, buddyPickMap, history = []) {
    const rows = teamNumbers(teams);
    const everyone = teams.flatMap(t => t.players);
    const found = [];
    const add = (section, id, title, detail, show, fixable) => found.push({
        id, section, title, detail, ...(show && { show }), ...(fixable && { fixable })
    });

    // ---- teams ----
    const norms = leagueNorms(teams);
    rows.forEach(r => teamProblems(r, norms).forEach(({ key, title, detail }) => add(
        'teams', `team:${r.team.id}:${key}`, `${r.team.name} ${title}`, detail, { team: r.team.id }, true
    )));

    // ---- requests ----
    const { mutual, oneSided, unmatched } = buddyRequests(playerPool, teams, buddyPickMap);
    const where = (team) => (team ? team.name : 'the pool');
    const apart = (r) => (r.fromTeam || r.toTeam
        ? `${r.from.firstName} is ${r.fromTeam ? 'on' : 'in'} ${where(r.fromTeam)}, ${r.to.firstName} is ${r.toTeam ? 'on' : 'in'} ${where(r.toTeam)}.`
        : 'Both are in the pool.');
    mutual.filter(r => !r.together).forEach(r => add(
        'pairs', `pair:${[r.from.email, r.to.email].sort().join('|')}`,
        `${fullName(r.from)} and ${fullName(r.to)}`, apart(r), { player: r.from.email }, true
    ));

    // ---- teammates season after season ----
    const longPairs = repeatTeammates(teams, history).filter(r => r.seasons >= LONG_STREAK);
    const askedFor = longPairs.filter(r => bothAsked(buddyPickMap, r.key));
    const toSplit = longPairs.filter(r => !askedFor.includes(r));
    toSplit.forEach(r => {
        const asker = oneSided.find(o => pairKey(o.from.email, o.to.email) === r.key)?.from;
        add('again', `again:${r.key}`, `${fullName(r.a)} and ${fullName(r.b)}`,
            `Both on ${r.team.name}. They were also teammates in ${listed(history.slice(0, r.seasons).map(s => s.name))}.${asker ? ` Only ${asker.firstName} asked for this.` : ''}`,
            { player: r.a.email }, true);
    });
    if (askedFor.length) {
        add('again', 'again:asked', `${plural(askedFor.length, toSplit.length ? 'more pair' : 'pair')} who both asked to be together`,
            `Auto-draft keeps these. ${askedFor.map(r => `${fullName(r.a)} and ${fullName(r.b)}, season ${r.seasons + 1} in a row`).join('; ')}.`);
    }

    // ---- players ----
    const names = (players) => players.map(fullName).join(', ');
    const left = playerPool.filter(isDraftable);
    const unrated = everyone.filter(p => !(p.skillRating > 0));
    const noPosition = everyone.filter(p => p.position !== POSITION_FORWARD && !isDefence(p));
    const goalies = playerPool.filter(p => !isDraftable(p));
    if (left.length) add('players', 'players:pool', `${plural(left.length, 'player is', 'players are')} not on a team`, `${names(left)}.`);
    if (unrated.length) {
        add('players', 'players:unrated', `${plural(unrated.length, 'player has', 'players have')} no rating`,
            `Auto-draft counted them as average, but the board shows them as 0, and anyone still blank is saved as a 1 when you finalize. ${names(unrated)}.`);
    }
    if (noPosition.length) add('players', 'players:position', `${plural(noPosition.length, 'player has', 'players have')} no position`, `Counted as forwards: ${names(noPosition)}.`);
    if (goalies.length) add('players', 'players:goalies', `${plural(goalies.length, 'goalie')} stayed in the pool`, `Goalies are not drafted: ${names(goalies)}.`);

    const streaks = teammateStreaks(history);
    oneSided.filter(r => !r.together).forEach(r => {
        const seasons = streaks.get(pairKey(r.from.email, r.to.email)) || 0;
        add('requests', `one:${r.key}`, `${fullName(r.from)} asked for ${fullName(r.to)}`,
            `${apart(r)}${seasons >= LONG_STREAK ? ` They were teammates the last ${seasons} seasons.` : ''}`,
            { player: r.from.email }, true);
    });
    // A name two players share is something to act on. The names of people who did not sign up
    // are not, and there can be a page of them, so together they make one line.
    unmatched.filter(u => u.name.endsWith(SHARED_NAME)).forEach(u => add(
        'names', `name:${u.key}`, `${fullName(u.from)} asked for “${u.name.slice(0, -SHARED_NAME.length)}”`,
        'Two players share that name. If they asked back, put them together yourself.', { player: u.from.email }
    ));
    const missing = unmatched.filter(u => !u.name.endsWith(SHARED_NAME));
    if (missing.length) {
        add('names', 'names:missing', `${plural(missing.length, 'buddy name is', 'buddy names are')} not in this draft`,
            `${missing.map(u => `${fullName(u.from)} asked for “${u.name}”`).join('; ')}.`);
    }

    const order = CONCERN_SECTIONS.map(s => s.id);
    return found.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
}

/**
 * The recap as it stands: what the auto-draft left to look at, plus anything that has turned up
 * since, each with where it has got to.
 *
 *   done     - ticked by hand, or `fixed`: the board no longer shows it, so it ticks itself
 *   ignored  - looked at and left alone on purpose
 *   isNew    - was not there when the auto-draft finished
 */
export function recapItems(recap, playerPool, teams, buddyPickMap) {
    const now = boardConcerns(playerPool, teams, buddyPickMap, recap.history || []);
    const current = new Map(now.map(c => [c.id, c]));
    const original = new Set(recap.concerns.map(c => c.id));
    const items = [
        ...recap.concerns.map(c => ({ ...(current.get(c.id) || c), fixed: !current.has(c.id) })),
        ...now.filter(c => !original.has(c.id)).map(c => ({ ...c, fixed: false, isNew: true }))
    ].map(c => ({
        ...c,
        ignored: recap.marks[c.id] === 'ignored',
        done: recap.marks[c.id] !== 'ignored' && (c.fixed || recap.marks[c.id] === 'done')
    }));
    return { items, open: items.filter(c => !c.done && !c.ignored).length };
}
