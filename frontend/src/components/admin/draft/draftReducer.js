import { buildBuddyPickMap } from './buddyGraph.js';
import { applyOrder } from './draftOrder.js';
import { boardConcerns } from './boardReview.js';

/**
 * Draft board state.
 *
 * The state is split in two, and that split is the point of this file:
 *
 *   DOCUMENT state (here) - the board itself. Undoable, and auto-saved.
 *   SESSION state (still useState in the component) - density, filters, search,
 *     modal flags, save status. Never undone, never saved.
 *
 * The old component kept all thirty pieces of state in one bag and hand-rolled undo
 * with a saveHistory() call that every mutating handler had to remember to make. Undo
 * therefore restored the pool filter along with the roster, and adding a field to the
 * snapshot meant auditing every call site. Splitting the two means undo can only ever
 * touch the board, and it falls out of withUndo() for free.
 */

export const HISTORY_LIMIT = 20;

export const DEFAULT_TEAM_COLOR = 'White';
export const DEFAULT_TEAM_SORT = 'Position + Rating';

export const ACTIONS = {
    SET_SEASON: 'SET_SEASON',
    SET_TEAM_COUNT: 'SET_TEAM_COUNT',
    START_DRAFT: 'START_DRAFT',
    SET_POOL: 'SET_POOL',
    HYDRATE: 'HYDRATE',
    NEW_DRAFT: 'NEW_DRAFT',
    FINALIZED: 'FINALIZED',
    SET_TEAM_NAME: 'SET_TEAM_NAME',
    SET_TEAM_COLOR: 'SET_TEAM_COLOR',
    SET_TEAM_SORT: 'SET_TEAM_SORT',
    REORDER_TEAMS: 'REORDER_TEAMS',
    MARK_CONCERNS: 'MARK_CONCERNS',
    // Undoable from here down.
    ADD_POOL_PLAYER: 'ADD_POOL_PLAYER',
    MOVE_PLAYERS: 'MOVE_PLAYERS',
    RETURN_TO_POOL: 'RETURN_TO_POOL',
    ASSIGN_GMS: 'ASSIGN_GMS',
    AUTO_DRAFT: 'AUTO_DRAFT',
    TAKE_BACK_AUTO_DRAFT: 'TAKE_BACK_AUTO_DRAFT',
    AUTO_FIX: 'AUTO_FIX',
    RESET_BOARD: 'RESET_BOARD',
    UPDATE_PLAYER: 'UPDATE_PLAYER'
};

/**
 * The operations that change who is where, or what is on a card. Kept as an explicit list rather than a flag on each action so the undoable surface is reviewable
 * in one place.
 */
export const UNDOABLE_ACTIONS = new Set([
    ACTIONS.ADD_POOL_PLAYER,
    ACTIONS.MOVE_PLAYERS,
    ACTIONS.RETURN_TO_POOL,
    ACTIONS.ASSIGN_GMS,
    ACTIONS.AUTO_DRAFT,
    ACTIONS.TAKE_BACK_AUTO_DRAFT,
    ACTIONS.AUTO_FIX,
    ACTIONS.RESET_BOARD,
    ACTIONS.UPDATE_PLAYER
]);

export function buildTeams(teamCount) {
    return Array.from({ length: parseInt(teamCount, 10) || 0 }, (_, i) => ({
        id: i + 1,
        name: `Team ${i + 1}`,
        players: []
    }));
}

export function defaultTeamMaps(teams) {
    const teamColors = {};
    const teamSortOptions = {};
    teams.forEach(team => {
        teamColors[team.id] = DEFAULT_TEAM_COLOR;
        teamSortOptions[team.id] = DEFAULT_TEAM_SORT;
    });
    return { teamColors, teamSortOptions };
}

/** Buddy links are derived from the free text on the cards, so they are recomputed
 *  centrally after anything that changes a roster or a buddyPick value. The old code
 *  did this from a useEffect plus a second bespoke path for inline edits. */
function withBuddies(doc) {
    return { ...doc, buddyPickMap: buildBuddyPickMap(doc.playerPool, doc.teams) };
}

export function initialDocument(teamCount = 4) {
    const teams = buildTeams(teamCount);
    return {
        seasonName: '',
        seasonId: null,
        teamCount,
        isLive: false,
        playerPool: [],
        teams,
        buddyPickMap: {},
        // { mix, before: {teamId: [emails]}, seats: {email: teamId}, concerns,
        //   marks: {concernId: 'done' | 'ignored'}, history: see pastTeams.js, or null if unknown }
        autoDraft: null,
        ...defaultTeamMaps(teams)
    };
}

export function documentReducer(doc, action) {
    switch (action.type) {
        case ACTIONS.SET_SEASON:
            return { ...doc, seasonName: action.seasonName, seasonId: action.seasonId };

        case ACTIONS.SET_TEAM_COUNT: {
            // Rebuilding the board would throw away rosters, so once the draft is live
            // the count is display-only. The old effect had the same guard.
            if (doc.isLive) return { ...doc, teamCount: action.teamCount };
            const teams = buildTeams(action.teamCount);
            return { ...doc, teamCount: action.teamCount, teams, ...defaultTeamMaps(teams) };
        }

        case ACTIONS.START_DRAFT:
            return { ...doc, isLive: true };

        case ACTIONS.FINALIZED:
            return { ...doc, isLive: false };

        case ACTIONS.SET_POOL:
            return withBuddies({ ...doc, playerPool: action.players });

        case ACTIONS.HYDRATE:
            return withBuddies({ ...initialDocument(action.doc.teamCount), ...action.doc });

        case ACTIONS.NEW_DRAFT:
            return initialDocument(4);

        case ACTIONS.SET_TEAM_NAME:
            return {
                ...doc,
                teams: doc.teams.map(t => (t.id === action.teamId ? { ...t, name: action.name } : t))
            };

        case ACTIONS.SET_TEAM_COLOR:
            return { ...doc, teamColors: { ...doc.teamColors, [action.teamId]: action.color } };

        case ACTIONS.REORDER_TEAMS:
            return { ...doc, teams: applyOrder(doc.teams, action.orderedIds) };

        case ACTIONS.SET_TEAM_SORT:
            return {
                ...doc,
                teamSortOptions: { ...doc.teamSortOptions, [action.teamId]: action.sortOption }
            };

        case ACTIONS.ADD_POOL_PLAYER:
            // Someone who forgot to register, or a rookie the sheet missed. Appended to
            // the pool exactly as an imported player would be, so everything downstream -
            // buddy resolution, balance, finalize - treats them identically.
            return withBuddies({ ...doc, playerPool: [...doc.playerPool, action.player] });

        case ACTIONS.MOVE_PLAYERS: {
            // Players may come from the pool or from another team, so they are removed
            // from everywhere before being added to the target. That is what makes a
            // team-to-team move safe against duplication.
            const moving = action.players;
            const emails = new Set(moving.map(p => p.email));
            const teams = doc.teams.map(team => {
                const remaining = team.players.filter(p => !emails.has(p.email));
                return team.id === action.targetTeamId
                    ? { ...team, players: [...remaining, ...moving] }
                    : { ...team, players: remaining };
            });
            // Deliberately does NOT re-order the columns. The board used to re-sort on
            // every pick, which moves the column just dropped onto out from under the
            // cursor. Ordering is now an explicit REORDER_TEAMS, at moments the operator
            // chose - see draftOrder.
            return withBuddies({
                ...doc,
                playerPool: doc.playerPool.filter(p => !emails.has(p.email)),
                teams
            });
        }

        case ACTIONS.RETURN_TO_POOL: {
            const { player, sourceTeamId } = action;
            return withBuddies({
                ...doc,
                teams: doc.teams.map(t =>
                    t.id === sourceTeamId
                        ? { ...t, players: t.players.filter(p => p.email !== player.email) }
                        : t
                ),
                playerPool: [...doc.playerPool, player]
            });
        }

        case ACTIONS.ASSIGN_GMS: {
            // The shuffle happens in the caller so this stays pure and testable; the
            // reducer just seats the list it is given, one per GM-less team, in order.
            const queue = [...action.gms];
            const teams = doc.teams.map(team => {
                if (team.players.some(p => p.isGm) || queue.length === 0) return team;
                return { ...team, players: [...team.players, queue.shift()] };
            });
            const seated = new Set(
                action.gms.slice(0, action.gms.length - queue.length).map(g => g.email)
            );
            // Assign GMs is a deliberate batch action, so the caller follows it with a
            // REORDER_TEAMS on whatever axis is current, and says so.
            return withBuddies({
                ...doc,
                playerPool: doc.playerPool.filter(p => !seated.has(p.email)),
                teams
            });
        }

        case ACTIONS.AUTO_DRAFT: {
            // The picking happens in planAutoDraft, so this stays pure: it seats the plan
            // it is given. One action for the whole board, so one Undo takes it all back.
            // Matched by object rather than email, so a player who is staying in the pool
            // can never be removed for sharing a blank address with one who was placed.
            const placed = new Set(Object.values(action.plan).flat());
            const next = withBuddies({
                ...doc,
                playerPool: doc.playerPool.filter(p => !placed.has(p)),
                teams: doc.teams.map(t => ({
                    ...t,
                    players: [...t.players, ...(action.plan[t.id] || [])]
                }))
            });
            // A new recap every time, so another mix never carries the last one's check marks.
            return {
                ...next,
                autoDraft: {
                    mix: action.mix || 1,
                    before: Object.fromEntries(doc.teams.map(t => [t.id, t.players.map(p => p.email)])),
                    // Whom the tool seated, and where. Anyone sitting somewhere else was put there
                    // by hand, which is how auto-fix knows whom to leave alone.
                    seats: {
                        ...doc.autoDraft?.seats,
                        ...Object.fromEntries(Object.entries(action.plan).flatMap(([id, players]) => players.map(p => [p.email, Number(id)])))
                    },
                    concerns: boardConcerns(next.playerPool, next.teams, next.buddyPickMap, action.history || []),
                    marks: {},
                    history: action.history || null
                }
            };
        }

        case ACTIONS.TAKE_BACK_AUTO_DRAFT: {
            // Undo only reaches back twenty steps and not past a reload, and the board saves
            // itself, so this is what makes an auto-draft something that can always be undone.
            // Who sat where is remembered rather than the players themselves, so a rating or a
            // name fixed since then is kept, and anybody added since then goes to the pool.
            if (!doc.autoDraft) return doc;
            const everyone = [...doc.playerPool, ...doc.teams.flatMap(t => t.players)];
            const byEmail = new Map(everyone.map(p => [p.email, p]));
            const teams = doc.teams.map(t => ({
                ...t,
                players: (doc.autoDraft.before[t.id] || []).map(email => byEmail.get(email)).filter(Boolean)
            }));
            const seated = new Set(teams.flatMap(t => t.players));
            return withBuddies({
                ...doc, teams, playerPool: everyone.filter(p => !seated.has(p)), autoDraft: null
            });
        }

        case ACTIONS.AUTO_FIX: {
            // `moves` is [{ email, to }] from planFixes. One action however many swaps there are,
            // so one Undo puts everybody back.
            if (!doc.autoDraft || action.moves.length === 0) return doc;
            const to = Object.fromEntries(action.moves.map(m => [m.email, m.to]));
            const moving = doc.teams.flatMap(t => t.players).filter(p => p.email in to);
            return withBuddies({
                ...doc,
                teams: doc.teams.map(t => ({
                    ...t,
                    players: [...t.players.filter(p => !(p.email in to)), ...moving.filter(p => to[p.email] === t.id)]
                })),
                autoDraft: { ...doc.autoDraft, seats: { ...doc.autoDraft.seats, ...to } }
            });
        }

        case ACTIONS.MARK_CONCERNS: {
            if (!doc.autoDraft) return doc;
            const marks = { ...doc.autoDraft.marks };
            action.ids.forEach(id => {
                if (action.mark) marks[id] = action.mark;
                else delete marks[id];
            });
            return { ...doc, autoDraft: { ...doc.autoDraft, marks } };
        }

        case ACTIONS.RESET_BOARD: {
            // Everyone goes back to the pool. isLive deliberately stays true - this
            // clears the board, it does not end the draft.
            const returning = doc.teams.flatMap(t => t.players);
            const teams = buildTeams(doc.teamCount);
            return withBuddies({
                ...doc,
                playerPool: [...doc.playerPool, ...returning],
                teams,
                autoDraft: null,
                ...defaultTeamMaps(teams)
            });
        }

        case ACTIONS.UPDATE_PLAYER: {
            const { email, field, value } = action;
            // The status is saved twice, and finalizing reads isVeteran, so the two have to move together.
            const change = field === 'status' ? { status: value, isVeteran: value === 'Veteran' } : { [field]: value };
            const apply = p => (p.email === email ? { ...p, ...change } : p);
            return withBuddies({
                ...doc,
                playerPool: doc.playerPool.map(apply),
                teams: doc.teams.map(t => ({ ...t, players: t.players.map(apply) }))
            });
        }

        default:
            return doc;
    }
}

/**
 * Check marks on the recap are not moves, so they add no undo step, and undoing a move must not
 * wipe the ones made since. Only within one recap: undoing the auto-draft itself takes its
 * recap, marks and all, with it.
 */
function keepMarks(from, to) {
    if (!from.autoDraft || !to.autoDraft || from.autoDraft.concerns !== to.autoDraft.concerns) return to;
    if (from.autoDraft.marks === to.autoDraft.marks) return to;
    return { ...to, autoDraft: { ...to.autoDraft, marks: from.autoDraft.marks } };
}

/**
 * Wraps a reducer with an undo stack. Only actions in UNDOABLE_ACTIONS push a snapshot,
 * and an action that produces no change pushes nothing - so undo never burns a step on a
 * no-op (dropping a player back onto the team they are already on, for example).
 */
export function withUndo(reducer) {
    return function undoableReducer(state, action) {
        if (action.type === 'UNDO') {
            if (state.past.length === 0) return state;
            const previous = state.past[state.past.length - 1];
            return {
                past: state.past.slice(0, -1),
                present: keepMarks(state.present, previous),
                future: [state.present, ...state.future]
            };
        }

        if (action.type === 'REDO') {
            if (state.future.length === 0) return state;
            const [next, ...rest] = state.future;
            return {
                past: [...state.past, state.present].slice(-HISTORY_LIMIT),
                present: keepMarks(state.present, next),
                future: rest
            };
        }

        const present = reducer(state.present, action);
        if (present === state.present) return state;

        if (!UNDOABLE_ACTIONS.has(action.type)) {
            // A non-undoable change invalidates any redo branch, but does not add a step.
            return { past: state.past, present, future: [] };
        }

        return {
            past: [...state.past, state.present].slice(-HISTORY_LIMIT),
            present,
            future: []
        };
    };
}

export function initialUndoableState(teamCount = 4) {
    return { past: [], present: initialDocument(teamCount), future: [] };
}

/**
 * The payload persisted to draft_saves. Kept here next to the state it serialises so the
 * two cannot drift; the shape is what DraftStateDTO on league-service expects.
 */
export function toDraftPayload(doc) {
    const mapPlayer = p => ({
        ...p,
        firstName: p.firstName,
        lastName: p.lastName,
        email: p.email,
        position: p.position,
        skillRating: p.skillRating,
        isVeteran: !!p.isVeteran,
        isGm: !!p.isGm,
        isRef: !!p.isRef,
        status: p.status || (p.isVeteran ? 'Veteran' : 'Rookie'),
        buddyPick: p.buddyPick || ''
    });

    return {
        seasonName: doc.seasonName,
        seasonId: doc.seasonId,
        teamCount: doc.teamCount,
        isLive: doc.isLive,
        playerPool: doc.playerPool.map(mapPlayer),
        teams: doc.teams.map(t => ({
            id: t.id,
            name: t.name,
            color: doc.teamColors[t.id] || DEFAULT_TEAM_COLOR,
            sortOption: doc.teamSortOptions[t.id] || DEFAULT_TEAM_SORT,
            players: t.players.map(mapPlayer)
        })),
        ...(doc.autoDraft && { autoDraft: doc.autoDraft })
    };
}

/** Inverse of toDraftPayload, for resuming a saved draft. */
export function fromDraftPayload(payload) {
    const teams = (payload.teams || []).map(t => ({
        id: t.id,
        name: t.name,
        players: t.players || []
    }));
    const teamColors = {};
    const teamSortOptions = {};
    (payload.teams || []).forEach(t => {
        teamColors[t.id] = t.color || DEFAULT_TEAM_COLOR;
        teamSortOptions[t.id] = t.sortOption || DEFAULT_TEAM_SORT;
    });

    return {
        seasonName: payload.seasonName || '',
        seasonId: payload.seasonId ?? null,
        teamCount: payload.teamCount || teams.length || 4,
        isLive: payload.isLive !== undefined ? payload.isLive : true,
        playerPool: payload.playerPool || [],
        teams,
        teamColors,
        teamSortOptions,
        autoDraft: payload.autoDraft || null
    };
}
