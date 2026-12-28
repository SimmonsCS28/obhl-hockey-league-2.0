import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import * as XLSX from 'xlsx';

import DraftService from '../../../services/DraftService';
import leagueDraftApi from '../../../services/leagueDraftApi';
import api from '../../../services/api';

import {
    ACTIONS, documentReducer, withUndo, initialUndoableState, fromDraftPayload,
    DEFAULT_TEAM_COLOR, DEFAULT_TEAM_SORT
} from './draftReducer';
import { useAutoSave, SAVE_STATES } from './useAutoSave';
import { useBoardSearch } from './useBoardSearch';
import { boardBalance } from './draftBalance';
import { isDraftable, planAutoDraft } from './autoDraft';
import {
    CARD_SIZE, DENSITY, LAYOUT, GRID_ROSTERS, COLUMN_GAP,
    TEAM_COLORS, TEAM_COLOR_NAMES,
    boardGeometry, cardMetrics, columnWidth, columnWidthCss
} from './draftLayout';
import { getFilteredPlayers, needsRating } from './draftSelectors';
import { transitiveBuddyEmails, isReciprocal } from './buddyGraph';
import { loadViewPrefs, saveViewPrefs } from './draftViewPrefs';
import {
    DIRECTION, ORDER_AXES, ORDER_AXIS, axisById, desiredOrder, directionLabel,
    directionSentence, outOfPlaceCount, rankDeltas, reorderMessage
} from './draftOrder';

import DraftToolbar from './DraftToolbar';
import TeamColumn from './TeamColumn';
import PlayerCard from './PlayerCard';
import DraftModal from './DraftModal';
import DraftReview, { AutoDraftBar } from './DraftReview';
import './DraftBoard.css';

const undoableDraftReducer = withUndo(documentReducer);

const POOL_FILTERS = ['All', 'Forwards', 'Defense', 'Refs', 'GMs', 'Has Buddy'];
const POOL_SORTS = ['Name', 'Position', 'Skill', 'Veteran'];

const csvCell = (value) => {
    const s = value == null ? '' : String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export default function DraftDashboard() {
    const [boardState, dispatch] = useReducer(undoableDraftReducer, undefined, () => initialUndoableState(4));
    const doc = boardState.present;
    const {
        seasonName, seasonId, teamCount, isLive,
        playerPool, teams, teamColors, teamSortOptions, buddyPickMap
    } = doc;
    const undoDepth = boardState.past.length;

    // ---- session state: how the board is being looked at. ----
    //
    // Never undone - undoing a roster move must not move the view out from under the
    // operator - but DO remembered between visits, so resuming a draft comes back looking
    // the way it was left instead of resetting to defaults every time.
    const savedView = useRef(loadViewPrefs()).current;
    const [density, setDensity] = useState(savedView.density);
    const [cardSize, setCardSize] = useState(savedView.cardSize);
    const [layout, setLayout] = useState(savedView.layout);
    const [perRow, setPerRow] = useState(savedView.perRow);
    const [gridRosters, setGridRosters] = useState(savedView.gridRosters);
    const [poolOpen, setPoolOpen] = useState(savedView.poolOpen);
    const [poolFilter, setPoolFilter] = useState(savedView.poolFilter);
    const [poolSort, setPoolSort] = useState(savedView.poolSort);
    const [sortAsc, setSortAsc] = useState(savedView.sortAsc);
    const [orderAxis, setOrderAxis] = useState(savedView.orderAxis);
    const [orderDirections, setOrderDirections] = useState(savedView.orderDirections);
    const [autoReorder, setAutoReorder] = useState(savedView.autoReorder);
    // Columns that actually moved in the last re-order, ringed briefly so the movement is
    // legible instead of surprising.
    const [justMoved, setJustMoved] = useState([]);
    // Set by batch actions (Assign GMs, GM buddies) so the re-order runs against the board
    // as it is AFTER the dispatch, not the stale one in this render.
    const [pendingBatchReorder, setPendingBatchReorder] = useState(false);
    const [selectedEmail, setSelectedEmail] = useState(null);
    const [draggingEmail, setDraggingEmail] = useState(null);
    const [dropTarget, setDropTarget] = useState(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [message, setMessage] = useState(null);

    // ---- seasons ----
    const [seasons, setSeasons] = useState([]);
    const [seasonsLoading, setSeasonsLoading] = useState(true);
    const [seasonModal, setSeasonModal] = useState(false);
    const [seasonForm, setSeasonForm] = useState({ name: '', startDate: '', endDate: '', status: 'upcoming', isActive: false });
    const [seasonSaving, setSeasonSaving] = useState(false);

    // ---- persistence ----
    const [draftId, setDraftId] = useState(null);
    const [savedDraft, setSavedDraft] = useState(null);
    const [resumePrompt, setResumePrompt] = useState(false);

    // ---- flows ----
    const [importStep, setImportStep] = useState(null);   // null | 1 | 2
    const [matchRows, setMatchRows] = useState([]);
    const [ratingRows, setRatingRows] = useState([]);
    const [step1Summary, setStep1Summary] = useState(null);
    const [buddyModal, setBuddyModal] = useState(null);    // {anchor, targetTeamId, source, buddies, selected, queue}
    const [confirm, setConfirm] = useState(null);          // {kind, title, body, confirmLabel, onConfirm}
    const [duplicateRows, setDuplicateRows] = useState([]);
    const [reviewOpen, setReviewOpen] = useState(false);
    const [autoDraftedFrom, setAutoDraftedFrom] = useState(null);   // the board as it was before
    const [revealEmail, setRevealEmail] = useState(null);
    const [quietFind, setQuietFind] = useState(false);              // found from the review, not typed
    const [addPlayer, setAddPlayer] = useState(null);   // the late-registration form
    const [addError, setAddError] = useState('');
    // A name clash is a question, not a verdict - two real people can share a name - so it
    // is held separately from addError and can be answered with "Add anyway".
    const [addWarning, setAddWarning] = useState('');

    // The read-only link GMs watch on. `token` is only ever populated straight after minting —
    // the server keeps a hash, so once this modal closes the raw value is gone for good.
    const [shareModal, setShareModal] = useState(null);   // { shared, token, busy, error }

    const fileInputRef = useRef(null);

    const say = useCallback((kind, text) => setMessage({ kind, text }), []);

    // ---- autosave ----
    const autoSave = useAutoSave({
        doc,
        enabled: isLive && !!seasonId,
        draftId,
        onDraftId: setDraftId,
        onError: (err) => console.error('Autosave failed:', err)
    });

    // useBlocker is given a STABLE function reading a ref, not the boolean directly.
    // Passing the changing boolean makes react-router tear down and re-register the blocker
    // on every autosave transition, and that churn throws "Should have a queue" out of
    // React's hook dispatcher. The function form registers once and is asked each time.
    const dirtyRef = useRef(false);
    dirtyRef.current = autoSave.isDirty;
    const shouldBlock = useCallback(
        ({ currentLocation, nextLocation }) =>
            dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
        []
    );
    const blocker = useBlocker(shouldBlock);

    useEffect(() => {
        if (!autoSave.isDirty) return undefined;
        const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [autoSave.isDirty]);

    useEffect(() => {
        saveViewPrefs({
            density, cardSize, layout, perRow, gridRosters,
            poolOpen, poolFilter, poolSort, sortAsc,
            orderAxis, orderDirections, autoReorder
        });
    }, [density, cardSize, layout, perRow, gridRosters, poolOpen, poolFilter, poolSort, sortAsc,
        orderAxis, orderDirections, autoReorder]);

    // Success and info fade; errors stay until dismissed or replaced.
    useEffect(() => {
        if (!message || message.kind === 'error') return undefined;
        const t = setTimeout(() => setMessage(null), 9000);
        return () => clearTimeout(t);
    }, [message]);

    // ---- search ----
    const rawSearch = useBoardSearch({ playerPool, teams, density, cardSize, layout });
    const colourOf = useCallback(
        (teamId) => TEAM_COLORS[teamColors[teamId] || DEFAULT_TEAM_COLOR],
        [teamColors]
    );
    const onClearSearch = useCallback(() => {
        const { restored } = rawSearch.clear();
        say('info', restored ? 'Find cleared — board returned to where you were.' : 'Find cleared.');
    }, [rawSearch, say]);
    // A find that came from the review already names one player, so the results list stays
    // shut: it would only cover the toolbar the operator is about to go back to.
    const typeSearch = useCallback((value) => {
        setQuietFind(false);
        rawSearch.search(value);
    }, [rawSearch]);
    const search = useMemo(
        () => ({ ...rawSearch, search: typeSearch, quiet: quietFind, colourOf, onClear: onClearSearch }),
        [rawSearch, typeSearch, quietFind, colourOf, onClearSearch]
    );

    // Showing a player from the review is a find for their name plus a jump. The jump waits
    // for the render after the find, because that is when the match exists to jump to.
    useEffect(() => {
        if (!revealEmail) return;
        rawSearch.jumpToPlayer(revealEmail);
        setRevealEmail(null);
    }, [revealEmail, rawSearch]);

    // ---- geometry ----
    const geometry = useMemo(
        () => boardGeometry({ density, cardSize, layout, gridRosters }),
        [density, cardSize, layout, gridRosters]
    );
    const metrics = useMemo(() => cardMetrics(density, cardSize), [density, cardSize]);
    const colW = useMemo(() => columnWidth(density, cardSize), [density, cardSize]);
    const colWCss = useMemo(
        () => columnWidthCss(density, cardSize, layout, perRow),
        [density, cardSize, layout, perRow]
    );

    const balance = useMemo(() => boardBalance(teams), [teams]);
    const balanceById = useMemo(() => {
        const map = {};
        balance.perTeam.forEach(entry => { map[entry.team.id] = entry.balance; });
        return map;
    }, [balance]);

    // ---- column order ----
    //
    // desired is what the axis says; the board only catches up at deliberate moments. The
    // gap between them is what the strip counts and the headers report.
    const orderDirection = orderDirections[orderAxis] || axisById(orderAxis).defaultDirection;
    const desiredIds = useMemo(
        () => desiredOrder(teams, orderAxis, orderDirection),
        [teams, orderAxis, orderDirection]
    );
    const deltas = useMemo(() => rankDeltas(teams, desiredIds), [teams, desiredIds]);
    const pendingCount = outOfPlaceCount(deltas);

    const applyReorder = useCallback((announce = true) => {
        const moved = Object.keys(deltas).map(Number);
        if (moved.length === 0) {
            if (announce) say('info', reorderMessage(orderAxis, orderDirection, 0));
            return;
        }
        dispatch({ type: ACTIONS.REORDER_TEAMS, orderedIds: desiredIds });
        setJustMoved(moved);
        if (announce) say('success', reorderMessage(orderAxis, orderDirection, moved.length));
    }, [deltas, desiredIds, orderAxis, orderDirection, say]);

    // Auto re-order settles the board AFTER the interaction finishes - never during a
    // drag and never while a card is selected, because the whole point is that a column
    // must not move out from under the operator's hand. The delay lets the drop land.
    useEffect(() => {
        if (!autoReorder || !isLive) return undefined;
        if (orderAxis === ORDER_AXIS.FIXED) return undefined;
        if (draggingEmail || selectedEmail) return undefined;
        if (pendingCount === 0) return undefined;
        const t = setTimeout(() => applyReorder(false), 700);
        return () => clearTimeout(t);
    }, [autoReorder, isLive, orderAxis, draggingEmail, selectedEmail, pendingCount, applyReorder]);

    useEffect(() => {
        if (!pendingBatchReorder) return;
        setPendingBatchReorder(false);
        // Auto-draft has its own strip, so its re-order does not announce itself on top.
        if (orderAxis !== ORDER_AXIS.FIXED) applyReorder(pendingBatchReorder !== 'quiet');
    }, [pendingBatchReorder, orderAxis, applyReorder]);

    // Clear the "just moved" rings once the animation has run its course.
    useEffect(() => {
        if (justMoved.length === 0) return undefined;
        const t = setTimeout(() => setJustMoved([]), 1900);
        return () => clearTimeout(t);
    }, [justMoved]);

    const chooseAxis = (axisId) => {
        setOrderAxis(axisId);
        // Auto follows the axis: on for skill (the long-standing behaviour), off for the
        // others, which would otherwise move columns mid-pick for reasons nobody asked for.
        const auto = axisById(axisId).autoByDefault;
        setAutoReorder(auto);
        const next = desiredOrder(teams, axisId, orderDirections[axisId] || axisById(axisId).defaultDirection);
        const moved = Object.keys(rankDeltas(teams, next)).map(Number);
        if (moved.length > 0) {
            dispatch({ type: ACTIONS.REORDER_TEAMS, orderedIds: next });
            setJustMoved(moved);
        }
        if (axisId === ORDER_AXIS.FIXED) {
            say('info', 'Columns are fixed in setup order and will not move.');
        } else if (auto) {
            say('info', `Ordered by ${directionSentence(axisId, orderDirections[axisId] || axisById(axisId).defaultDirection)}. The board keeps this order as you pick.`);
        } else {
            say('info', `Ordered by ${directionSentence(axisId, orderDirections[axisId] || axisById(axisId).defaultDirection)}. Columns will stay put from here — the strip counts how many are out of place, and Re-order now moves them when you're ready.`);
        }
    };

    const flipDirection = () => {
        const next = orderDirection === DIRECTION.ASC ? DIRECTION.DESC : DIRECTION.ASC;
        const directions = { ...orderDirections, [orderAxis]: next };
        setOrderDirections(directions);
        const ids = desiredOrder(teams, orderAxis, next);
        const moved = Object.keys(rankDeltas(teams, ids)).map(Number);
        if (moved.length > 0) {
            dispatch({ type: ACTIONS.REORDER_TEAMS, orderedIds: ids });
            setJustMoved(moved);
        }
        say('info', `Ordered by ${directionSentence(orderAxis, next)}.`);
    };

    const filteredPool = useMemo(() => {
        const base = getFilteredPlayers(playerPool, {
            searchQuery: '', filter: poolFilter, sortOption: poolSort, sortAsc
        });
        if (!search.hasQuery) return base;
        const hits = new Set(search.poolHits.map(h => h.player.email));
        return base.filter(p => hits.has(p.email));
    }, [playerPool, poolFilter, poolSort, sortAsc, search.hasQuery, search.poolHits]);

    const selectedPlayer = useMemo(() => {
        if (!selectedEmail) return null;
        const inPool = playerPool.find(p => p.email === selectedEmail);
        if (inPool) return inPool;
        for (const t of teams) {
            const found = (t.players || []).find(p => p.email === selectedEmail);
            if (found) return found;
        }
        return null;
    }, [selectedEmail, playerPool, teams]);

    // ---- seasons ----
    const loadSeasons = useCallback(async (autoSelectId = null) => {
        setSeasonsLoading(true);
        try {
            // getSeasons() filters by TYPE, not status, and defaults to league seasons -
            // which is what we want here. Status is filtered client-side: a draft can only
            // target a season that has not already been played.
            const all = await api.getSeasons();
            const combined = (all || []).filter(s => s.status === 'active' || s.status === 'upcoming');
            setSeasons(combined);
            if (autoSelectId) {
                const created = combined.find(s => s.id === autoSelectId);
                if (created) dispatch({ type: ACTIONS.SET_SEASON, seasonId: created.id, seasonName: created.name });
            }
        } catch (err) {
            console.error('Error fetching seasons:', err);
            say('error', 'Could not load seasons.');
        } finally {
            setSeasonsLoading(false);
        }
    }, [say]);

    const checkSavedDraft = useCallback(async () => {
        try {
            const latest = await leagueDraftApi.getLatest();
            if (latest && latest.status === 'saved') {
                setSavedDraft(latest);
                setResumePrompt(true);
            }
        } catch (err) {
            console.error('Error checking for saved draft:', err);
        }
    }, []);

    useEffect(() => {
        loadSeasons();
        checkSavedDraft();
    }, [loadSeasons, checkSavedDraft]);

    // ---- keyboard: Escape unwinds one layer at a time ----
    useEffect(() => {
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            if (menuOpen) { setMenuOpen(false); return; }
            if (search.hasQuery) { onClearSearch(); return; }
            if (selectedEmail) setSelectedEmail(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [menuOpen, search.hasQuery, selectedEmail, onClearSearch]);

    // ---- import ----
    const onFile = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const players = await DraftService.importRegistration(file);
            dispatch({ type: ACTIONS.SET_POOL, players });
            setMessage(null);

            const matches = players.filter(p => p.potentialMatchFound);
            if (matches.length > 0) {
                setMatchRows(matches.map(m => ({ ...m, adoptRating: true })));
                setImportStep(1);
            } else {
                const unrated = players.filter(needsRating);
                if (unrated.length > 0) {
                    setRatingRows(unrated.map(v => ({ ...v, skillRating: v.skillRating || 1 })));
                    setStep1Summary(null);
                    setImportStep(2);
                } else {
                    say('success', `Imported ${players.length} players.`);
                }
            }
        } catch (err) {
            say('error', `Upload failed: ${err.message}`);
        } finally {
            e.target.value = null;
        }
    };

    const applyStep1 = () => {
        const pool = playerPool.map(p => {
            const row = matchRows.find(m => m.email === p.email);
            if (!row) return p;
            return row.adoptRating
                ? { ...p, skillRating: row.potentialMatchSkill, dbId: row.potentialMatchId, adoptedMatchSkill: true, duplicateResolved: true }
                : { ...p, dbId: null, adoptedMatchSkill: false };
        });
        dispatch({ type: ACTIONS.SET_POOL, players: pool });

        const adopted = matchRows.filter(m => m.adoptRating).length;
        setStep1Summary(`${adopted} of ${matchRows.length} kept their existing rating.`);

        const unrated = pool.filter(needsRating);
        if (unrated.length > 0) {
            setRatingRows(unrated.map(v => ({ ...v, skillRating: v.skillRating || 1 })));
            setImportStep(2);
        } else {
            setImportStep(null);
            say('success', `Imported ${pool.length} players.`);
        }
    };

    const applyStep2 = () => {
        const pool = playerPool.map(p => {
            const row = ratingRows.find(v => v.email === p.email);
            return row ? { ...p, skillRating: row.skillRating } : p;
        });
        dispatch({ type: ACTIONS.SET_POOL, players: pool });
        setImportStep(null);
        setRatingRows([]);
        say('success', `Imported ${pool.length} players.`);
    };

    /**
     * Cancel never discards silently and never keeps half-resolved data invisibly.
     * At step 1 nothing has been decided yet, so the operator chooses. At step 2 the step-1
     * decisions are already real, so they are kept and the rest lands on the board flagged;
     * finalize refuses while anything is still flagged.
     */
    const cancelImport = () => {
        if (importStep === 1) {
            setConfirm({
                kind: 'import-cancel',
                title: 'Cancel the import?',
                body: `You have ${playerPool.length} players loaded and ${matchRows.length} still to review.`,
                confirmLabel: 'Discard the import',
                cancelLabel: `Keep the ${playerPool.length} players`,
                destructive: true,
                onConfirm: () => {
                    dispatch({ type: ACTIONS.SET_POOL, players: [] });
                    setImportStep(null); setMatchRows([]); setConfirm(null);
                    say('info', 'Import discarded.');
                },
                onCancel: () => {
                    setImportStep(null); setMatchRows([]); setConfirm(null);
                    say('info', `Kept ${playerPool.length} players. Unresolved matches are flagged on their cards.`);
                }
            });
            return;
        }
        setImportStep(null);
        setRatingRows([]);
        say('info', 'Kept everything decided so far. Players still needing a rating are flagged on their cards.');
    };

    const unresolvedCount = useMemo(() => {
        const all = [...playerPool, ...teams.flatMap(t => t.players || [])];
        return all.filter(p => (p.potentialMatchFound && !p.duplicateResolved) || (needsRating(p) && !p.skillRating)).length;
    }, [playerPool, teams]);

    // ---- draft actions ----
    const readyToStart = seasonName.trim() !== '' && !!seasonId && playerPool.length > 0;
    const startHint = !seasonId
        ? 'Pick a season first — autosave needs somewhere to write.'
        : playerPool.length === 0
            ? 'Upload the registration file to fill the pool.'
            : `Ready — ${playerPool.length} players, ${teamCount} teams.`;

    const startDraft = async () => {
        if (!readyToStart) return;
        dispatch({ type: ACTIONS.START_DRAFT });
        setMessage(null);
        const liveDoc = documentReducer(doc, { type: ACTIONS.START_DRAFT });
        await autoSave.createNow(liveDoc);
        say('success', 'Draft started. Autosave is on.');
    };

    const assignGMs = () => {
        const everyone = [...playerPool, ...teams.flatMap(t => t.players || [])];
        const gms = everyone.filter(p => p.isGm);
        if (gms.length < teams.length) {
            say('error', `Not enough GMs — found ${gms.length}, need ${teams.length}.`);
            return;
        }
        const without = teams.filter(t => !(t.players || []).some(p => p.isGm));
        if (without.length === 0) { say('info', 'Every team already has a GM.'); return; }
        const available = gms.filter(gm => playerPool.some(p => p.email === gm.email));
        if (available.length < without.length) {
            say('error', `Only ${available.length} GMs left in the pool but ${without.length} teams still need one.`);
            return;
        }
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        dispatch({ type: ACTIONS.ASSIGN_GMS, gms: shuffled });
        // A deliberate batch action, so it re-orders on whatever axis is current and
        // announces it rather than letting the columns move silently.
        setPendingBatchReorder(true);
        say('info', `Assigned ${without.length} GMs.`);
    };

    // ---- auto-draft ----
    //
    // `from` is the board to fill. It is passed in rather than read from this render so that
    // "Try another mix" can start again from the board as it was before the first one.
    //
    // That is only offered while the auto-draft is still the last thing that happened. Once
    // somebody has been moved by hand, going back would throw that away too.
    const justAutoDrafted = !!autoDraftedFrom
        && boardState.past[boardState.past.length - 1] === autoDraftedFrom;

    const runAutoDraft = (from) => {
        const plan = planAutoDraft({
            playerPool: from.playerPool,
            teams: from.teams,
            buddyPickMap: from.buddyPickMap,
            seed: Math.floor(Math.random() * 2 ** 31)
        });
        dispatch({ type: ACTIONS.AUTO_DRAFT, plan });
        setAutoDraftedFrom(from);
        setSelectedEmail(null);
        setMessage(null);
        setPendingBatchReorder('quiet');
    };

    const retryAutoDraft = () => {
        dispatch({ type: 'UNDO' });
        runAutoDraft(autoDraftedFrom);
    };

    const findFromReview = (player) => {
        setReviewOpen(false);
        rawSearch.search(`${player.firstName} ${player.lastName}`);
        setQuietFind(true);
        setRevealEmail(player.email);
    };

    const assignGMBuddies = () => {
        const queue = [];
        teams.forEach(team => {
            const gm = (team.players || []).find(p => p.isGm);
            if (!gm) return;
            const emails = transitiveBuddyEmails(buddyPickMap, gm.email);
            const buddies = emails.map(e => playerPool.find(p => p.email === e)).filter(Boolean);
            if (buddies.length > 0) queue.push({ anchor: gm, targetTeamId: team.id, buddies });
        });
        if (queue.length === 0) { say('info', 'No GM buddy requests left in the pool.'); return; }
        const [first, ...rest] = queue;
        setBuddyModal({ ...first, source: `team-${first.targetTeamId}`, selected: first.buddies.map(b => b.email), queue: rest });
    };

    const advanceBuddyQueue = (queue) => {
        if (!queue || queue.length === 0) { setBuddyModal(null); say('success', 'Buddy pass complete.'); return; }
        const [next, ...rest] = queue;
        setBuddyModal({ ...next, source: `team-${next.targetTeamId}`, selected: next.buddies.map(b => b.email), queue: rest });
    };

    const confirmBuddies = () => {
        const { anchor, targetTeamId, buddies, selected, queue } = buddyModal;
        const chosen = buddies.filter(b => selected.includes(b.email));
        const onTeam = (teams.find(t => t.id === targetTeamId)?.players || []).some(p => p.email === anchor.email);
        if (onTeam) {
            if (chosen.length > 0) dispatch({ type: ACTIONS.MOVE_PLAYERS, players: chosen, targetTeamId });
        } else {
            dispatch({ type: ACTIONS.MOVE_PLAYERS, players: [anchor, ...chosen], targetTeamId });
        }
        if (queue) advanceBuddyQueue(queue); else setBuddyModal(null);
        setSelectedEmail(null);
    };

    // ---- moving players ----
    const movePlayer = useCallback((player, source, targetTeamId) => {
        if (targetTeamId === 'pool') {
            if (source === 'pool') return;
            dispatch({ type: ACTIONS.RETURN_TO_POOL, player, sourceTeamId: parseInt(String(source).split('-')[1], 10) });
            setSelectedEmail(null);
            return;
        }

        // Direct and reverse buddy picks still in the pool or on the source team.
        const direct = buddyPickMap[player.email] || [];
        const reverse = Object.entries(buddyPickMap)
            .filter(([email, picks]) => picks.includes(player.email) && !direct.includes(email))
            .map(([email]) => email);
        const candidates = [...direct, ...reverse];

        if (candidates.length > 0) {
            const pool = playerPool.filter(p => candidates.includes(p.email));
            const fromSource = source !== 'pool'
                ? ((teams.find(t => `team-${t.id}` === source)?.players) || []).filter(p => candidates.includes(p.email))
                : [];
            const available = [...pool, ...fromSource].filter(b => b.email !== player.email);
            if (available.length > 0) {
                setBuddyModal({
                    anchor: player, targetTeamId, source, buddies: available,
                    selected: available.map(b => b.email), queue: null
                });
                return;
            }
        }

        dispatch({ type: ACTIONS.MOVE_PLAYERS, players: [player], targetTeamId });
        setSelectedEmail(null);
    }, [buddyPickMap, playerPool, teams]);

    const onDragStart = (e, player, source) => {
        e.dataTransfer.setData('player-email', player.email);
        e.dataTransfer.setData('source', source);
        setDraggingEmail(player.email);
    };

    const resolveDragged = (e) => {
        const email = e.dataTransfer.getData('player-email');
        const source = e.dataTransfer.getData('source');
        const live = source === 'pool'
            ? playerPool.find(p => p.email === email)
            : ((teams.find(t => `team-${t.id}` === source)?.players) || []).find(p => p.email === email);
        return { player: live, source };
    };

    const onDropTeam = (e, teamId) => {
        e.preventDefault();
        setDropTarget(null);
        setDraggingEmail(null);
        const { player, source } = resolveDragged(e);
        if (player) movePlayer(player, source, teamId);
    };

    const onDropPool = (e) => {
        e.preventDefault();
        setDropTarget(null);
        setDraggingEmail(null);
        const { player, source } = resolveDragged(e);
        if (player) movePlayer(player, source, 'pool');
    };

    const selectPlayer = (email) => setSelectedEmail(prev => (prev === email ? null : email));

    const assignSelected = (teamId) => {
        if (!selectedPlayer) return;
        const source = playerPool.some(p => p.email === selectedPlayer.email)
            ? 'pool'
            : `team-${teams.find(t => (t.players || []).some(p => p.email === selectedPlayer.email))?.id}`;
        movePlayer(selectedPlayer, source, teamId);
    };

    const updateField = (email, field, value) =>
        dispatch({ type: ACTIONS.UPDATE_PLAYER, email, field, value });

    // ---- adding somebody the registration sheet missed ----
    //
    // People forget to register, and rookies get missed. Before this the only route was to
    // edit the spreadsheet and re-import, which throws away a draft already in progress.
    const blankPlayer = () => ({
        firstName: '', lastName: '', email: '',
        position: 'Forward', skillRating: 5, status: 'Rookie',
        isGm: false, isRef: false, buddyPick: ''
    });

    // Every edit clears both messages. That is what stops an "Add anyway" answer from
    // outliving the name it was given about: change a letter and the clash is re-checked.
    const updateForm = (patch) => {
        setAddPlayer(f => ({ ...f, ...(typeof patch === 'function' ? patch(f) : patch) }));
        setAddError('');
        setAddWarning('');
    };

    // Where a matched player currently sits, so the message can point at them. Both checks
    // deliberately span the pool AND every roster: someone already drafted is exactly the
    // case the operator cannot see from the pool they are looking at.
    const whereIs = (player) => {
        const team = teams.find(t => (t.players || []).some(p => p.email === player.email));
        return team ? `on ${team.name}` : 'in the pool';
    };

    const submitNewPlayer = () => {
        const form = addPlayer;
        const first = (form.firstName || '').trim();
        const last = (form.lastName || '').trim();
        const email = (form.email || '').trim().toLowerCase();

        if (!first || !last) { setAddError('First and last name are both needed.'); return; }
        // Email is not optional here, and not for tidiness: it is the identity key on the
        // board, the React key on the card, and what finalize matches against. A blank or
        // duplicate one silently collapses two people into one.
        if (!email) { setAddError('An email is needed — it is how this player is identified everywhere else.'); return; }

        const everyone = [...playerPool, ...teams.flatMap(t => t.players || [])];

        // A duplicate email is refused outright rather than warned about. It is not a
        // matter of taste: moves filter by email, so dragging one of two players sharing
        // an address pulls BOTH out of their slots, inline edits write to both, and the
        // two cards collide as React keys. There is no "add anyway" that survives that.
        const taken = everyone.find(p => (p.email || '').toLowerCase() === email);
        if (taken) {
            setAddError(`${taken.firstName} ${taken.lastName} is already ${whereIs(taken)} with that email.`);
            return;
        }

        // A name clash is only probably a mistake, so it asks instead of refusing. The
        // warning is cleared by any edit to the form, so answering it cannot carry over to
        // a different name than the one it was raised about.
        const sameName = everyone.find(p =>
            (p.firstName || '').trim().toLowerCase() === first.toLowerCase()
            && (p.lastName || '').trim().toLowerCase() === last.toLowerCase());
        if (sameName && !addWarning) {
            setAddWarning(`${sameName.firstName} ${sameName.lastName} is already ${whereIs(sameName)}`
                + `${sameName.email ? ` (${sameName.email})` : ''}. `
                + 'Add anyway only if this is a different person.');
            return;
        }

        const player = {
            ...form,
            firstName: first,
            lastName: last,
            email,
            skillRating: Math.min(10, Math.max(1, parseInt(form.skillRating, 10) || 1)),
            isVeteran: form.status === 'Veteran',
            buddyPick: (form.buddyPick || '').trim()
        };

        dispatch({ type: ACTIONS.ADD_POOL_PLAYER, player });
        setAddPlayer(null);
        setAddError('');
        setAddWarning('');

        // A pool filter that hides the player you just added looks exactly like a failure.
        const hidden = (poolFilter === 'Forwards' && player.position !== 'Forward')
            || (poolFilter === 'Defense' && player.position !== 'Defense')
            || (poolFilter === 'Refs' && !player.isRef)
            || (poolFilter === 'GMs' && !player.isGm)
            || (poolFilter === 'Has Buddy' && !player.buddyPick);
        if (hidden) {
            setPoolFilter('All');
            say('success', `Added ${first} ${last} to the pool. The pool filter was cleared so you can see them.`);
        } else {
            say('success', `Added ${first} ${last} to the pool.`);
        }
    };

    // ---- read-only share link ----
    //
    // Scoped by an unguessable link rather than by role, because a GM is not flagged as one in
    // the system until finalize — which happens after the draft they want to watch.
    const openShare = async () => {
        setMenuOpen(false);
        if (!draftId) {
            say('error', 'Start the draft before sharing a view link — there is no board to share yet.');
            return;
        }
        setShareModal({ shared: false, token: '', busy: true, error: '' });
        try {
            const status = await leagueDraftApi.shareStatus(draftId);
            setShareModal({ shared: !!status.shared, token: '', busy: false, error: '' });
        } catch {
            setShareModal({ shared: false, token: '', busy: false, error: 'Could not check the share status.' });
        }
    };

    const mintShareLink = async () => {
        setShareModal(m => ({ ...m, busy: true, error: '' }));
        try {
            const result = await leagueDraftApi.createShare(draftId);
            setShareModal({ shared: true, token: result.token, busy: false, error: '' });
        } catch {
            setShareModal(m => ({ ...m, busy: false, error: 'Could not create the link.' }));
        }
    };

    const revokeShareLink = async () => {
        setShareModal(m => ({ ...m, busy: true, error: '' }));
        try {
            await leagueDraftApi.revokeShare(draftId);
            setShareModal({ shared: false, token: '', busy: false, error: '' });
            say('success', 'Sharing is off. Any link already handed out has stopped working.');
        } catch {
            setShareModal(m => ({ ...m, busy: false, error: 'Could not turn sharing off.' }));
        }
    };

    const shareUrl = shareModal && shareModal.token
        ? `${window.location.origin}/draft/watch?t=${encodeURIComponent(shareModal.token)}`
        : '';

    // ---- export / template ----
    const exportCsv = () => {
        const header = ['Team Name', 'Team Abbr', 'Is GM', 'First Name', 'Last Name', 'Position', 'Skill Rating', 'Status', 'Email', 'Buddy'];
        const abbr = (n) => (n || '').slice(0, 3).toUpperCase();
        const rows = [header.join(',')];
        teams.forEach(team => {
            (team.players || []).forEach(p => {
                rows.push([
                    team.name, abbr(team.name), p.isGm ? 'Yes' : 'No',
                    p.firstName, p.lastName, p.position, p.skillRating,
                    p.status || (p.isVeteran ? 'Veteran' : 'Rookie'), p.email, p.buddyPick || ''
                ].map(csvCell).join(','));
            });
        });
        const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `OBHL_Draft_${seasonName || 'season'}_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        say('success', 'Draft exported.');
    };

    const downloadTemplate = () => {
        const sample = [
            { 'First Name': 'John', 'Last Name': 'Smith', Email: 'john.smith@example.com', 'preferred position': 'Forward', 'Skill Rating': '7', 'Veteran Status': 'veteran', 'Buddy Pick': '', Ref: 'n', GM: 'n' },
            { 'First Name': 'Jane', 'Last Name': 'Doe', Email: 'jane.doe@example.com', 'preferred position': 'Defense', 'Skill Rating': '5', 'Veteran Status': 'rookie', 'Buddy Pick': 'John Smith', Ref: 'n', GM: 'y' }
        ];
        const ws = XLSX.utils.json_to_sheet(sample);
        ws['!cols'] = [15, 15, 25, 20, 12, 15, 18, 5, 5].map(wch => ({ wch }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Player Template');
        const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const url = URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'OBHL_Registration_Template.xlsx';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        say('success', 'Template downloaded.');
        setMenuOpen(false);
    };

    // ---- finalize ----
    const startFinalize = () => {
        setMenuOpen(false);
        if (!draftId) { say('error', 'Save the draft before finalizing.'); return; }
        const missing = teams.filter(t => !(t.players || []).some(p => p.isGm));
        if (missing.length > 0) {
            say('error', `These teams have no GM: ${missing.map(t => t.name).join(', ')}.`);
            return;
        }
        const dupes = [...playerPool, ...teams.flatMap(t => t.players || [])]
            .filter(p => p.potentialMatchFound && !p.duplicateResolved);
        if (dupes.length > 0) {
            setDuplicateRows(dupes.map(d => ({ ...d, resolveAction: 'update' })));
            return;
        }
        askFinalize();
    };

    const askFinalize = () => {
        const left = playerPool.length;
        setConfirm({
            kind: 'finalize',
            title: 'Finalize this draft?',
            body: left > 0
                ? `This creates the season's teams and players. ${left} player${left === 1 ? '' : 's'} still in the pool will not be placed on a team.`
                : "This creates the season's teams and players. It cannot be undone.",
            confirmLabel: 'Finalize draft',
            destructive: true,
            onConfirm: async () => {
                setConfirm(null);
                try {
                    const result = await leagueDraftApi.finalize(draftId);
                    dispatch({ type: ACTIONS.FINALIZED });
                    say('success', `Draft finalized. Season ID: ${result.seasonId}`);
                } catch (err) {
                    say('error', `Could not finalize: ${err.message}`);
                }
            }
        });
    };

    const applyDuplicates = () => {
        const apply = (list) => list.map(p => {
            const row = duplicateRows.find(d => d.email === p.email);
            if (!row) return p;
            return { ...p, duplicateResolved: true, dbId: row.resolveAction === 'update' ? row.potentialMatchId : null };
        });
        dispatch({
            type: ACTIONS.HYDRATE,
            doc: { ...doc, playerPool: apply(playerPool), teams: teams.map(t => ({ ...t, players: apply(t.players || []) })) }
        });
        setDuplicateRows([]);
        askFinalize();
    };

    // ---- season creation ----
    const createSeason = async () => {
        if (!seasonForm.name.trim()) { say('error', 'The season needs a name.'); return; }
        setSeasonSaving(true);
        try {
            const created = await api.createSeason(seasonForm);
            setSeasonModal(false);
            setSeasonForm({ name: '', startDate: '', endDate: '', status: 'upcoming', isActive: false });
            await loadSeasons(created.id);
            say('success', `Created ${created.name}.`);
        } catch (err) {
            say('error', `Could not create the season: ${err.message}`);
        } finally {
            setSeasonSaving(false);
        }
    };

    // ---- resume / reset / new ----
    const resumeDraft = () => {
        if (!savedDraft) return;
        try {
            const restored = fromDraftPayload(JSON.parse(savedDraft.draftData));
            dispatch({ type: ACTIONS.HYDRATE, doc: restored });
            setDraftId(savedDraft.id);
            autoSave.markClean(restored);
            setResumePrompt(false);
            say('success', 'Draft resumed.');
        } catch (err) {
            console.error(err);
            say('error', 'That saved draft could not be read.');
        }
    };

    const askReset = () => {
        setMenuOpen(false);
        setConfirm({
            kind: 'reset',
            title: 'Reset the board?',
            body: `Every player goes back to the pool and all ${teams.length} teams are emptied. The draft stays open.`,
            confirmLabel: 'Reset the board',
            destructive: true,
            onConfirm: () => {
                dispatch({ type: ACTIONS.RESET_BOARD });
                setConfirm(null);
                say('info', 'Board reset — everyone is back in the pool. Undo still works.');
            }
        });
    };

    const askNewDraft = () => {
        setMenuOpen(false);
        setConfirm({
            kind: 'new',
            title: 'Start a new draft?',
            body: 'This clears the season, the pool and every roster. The saved draft on the server is left alone.',
            confirmLabel: 'Start a new draft',
            destructive: true,
            onConfirm: () => {
                dispatch({ type: ACTIONS.NEW_DRAFT });
                autoSave.reset();
                setDraftId(null);
                setSavedDraft(null);
                setConfirm(null);
                say('info', 'New draft started.');
            }
        });
    };

    // ---- off-screen match tabs (Rows only; Grid uses the header chip) ----
    const offscreen = useMemo(() => {
        if (layout !== LAYOUT.ROWS || !search.hasQuery || quietFind) return { left: 0, right: 0 };
        const board = search.boardRef.current;
        if (!board) return { left: 0, right: 0 };
        const step = colW + COLUMN_GAP;
        let left = 0; let right = 0;
        search.teamHits.forEach(hit => {
            const x = hit.teamIndex * step;
            if (x + step < board.scrollLeft) left += 1;
            else if (x > board.scrollLeft + board.clientWidth) right += 1;
        });
        return { left, right };
    }, [layout, search.hasQuery, quietFind, search.teamHits, search.boardRef, colW]);

    const jumpToEdge = (direction) => {
        const board = search.boardRef.current;
        if (!board) return;
        const step = colW + COLUMN_GAP;
        const candidates = search.teamHits
            .map((hit, i) => ({ i, x: hit.teamIndex * step }))
            .filter(c => (direction === 'left' ? c.x + step < board.scrollLeft : c.x > board.scrollLeft + board.clientWidth));
        if (candidates.length === 0) return;
        const pick = direction === 'left' ? candidates[candidates.length - 1] : candidates[0];
        const globalIndex = search.matches.findIndex(m => m.player.email === search.teamHits[pick.i].player.email);
        if (globalIndex >= 0) search.jumpTo(globalIndex);
    };

    const showAssignGMs = isLive && teams.some(t => !(t.players || []).some(p => p.isGm));
    const showAssignBuddies = isLive && teams.some(team => {
        const gm = (team.players || []).find(p => p.isGm);
        return gm && transitiveBuddyEmails(buddyPickMap, gm.email).some(e => playerPool.some(p => p.email === e));
    });

    return (
        <div className="obi-draft-root">
            <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                hidden
                onChange={onFile}
            />

            <DraftToolbar
                phase={isLive ? 'live' : 'setup'}
                seasons={seasons}
                seasonId={seasonId}
                seasonsLoading={seasonsLoading}
                onSeasonChange={(e) => {
                    const id = e.target.value ? Number(e.target.value) : null;
                    const s = seasons.find(x => x.id === id);
                    dispatch({ type: ACTIONS.SET_SEASON, seasonId: id, seasonName: s ? s.name : '' });
                }}
                onCreateSeason={() => setSeasonModal(true)}
                teamCount={Number(teamCount)}
                onTeamCount={(n) => dispatch({ type: ACTIONS.SET_TEAM_COUNT, teamCount: Math.min(14, Math.max(1, n)) })}
                onUpload={() => { setMenuOpen(false); fileInputRef.current?.click(); }}
                onTemplate={downloadTemplate}
                onStart={startDraft}
                startDisabled={!readyToStart}
                startHint={startHint}
                ready={readyToStart}
                onAssignGMs={assignGMs}
                onAssignBuddies={assignGMBuddies}
                showAssignGMs={showAssignGMs}
                showAssignBuddies={showAssignBuddies}
                onUndo={() => { dispatch({ type: 'UNDO' }); say('info', 'Action undone.'); }}
                undoDepth={undoDepth}
                onExport={exportCsv}
                onAutoDraft={() => runAutoDraft(doc)}
                canAutoDraft={playerPool.some(isDraftable)}
                onReview={() => setReviewOpen(true)}
                canReview={teams.some(t => t.players.length > 0)}
                onFinalize={startFinalize}
                saveStatus={autoSave.status}
                lastSavedAt={autoSave.lastSavedAt}
                onSaveNow={() => autoSave.saveNow()}
                onRetry={() => autoSave.saveNow()}
                density={density} onDensity={setDensity}
                cardSize={cardSize} onCardSize={setCardSize}
                layout={layout} onLayout={setLayout}
                perRow={perRow} onPerRow={(n) => setPerRow(Math.min(7, Math.max(3, n)))}
                gridRosters={gridRosters} onGridRosters={setGridRosters}
                search={search}
                onShare={openShare}
                menuOpen={menuOpen}
                onToggleMenu={setMenuOpen}
                onNewDraft={askNewDraft}
                onReset={askReset}
            />

            {message && (
                <div
                    className={`obi-draft-msg is-${message.kind}`}
                    role={message.kind === 'error' ? 'alert' : 'status'}
                    aria-live={message.kind === 'error' ? 'assertive' : 'polite'}
                >
                    <span className="obi-draft-msg-kind">{message.kind}</span>
                    <span className="obi-draft-msg-text">{message.text}</span>
                    <button type="button" className="obi-draft-msg-x" onClick={() => setMessage(null)} aria-label="Dismiss">✕</button>
                </div>
            )}

            {isLive && (
                <div className="obi-draft-strip">
                    <span className="obi-draft-eyebrow">Board balance · order by</span>
                    {ORDER_AXES.map(axis => {
                        const active = axis.id === orderAxis;
                        const chip = balance.chips.find(c => c.axisId === axis.id);
                        const flagged = chip && chip.band !== 'ok';
                        return (
                            <span key={axis.id} style={{ display: 'flex', flex: 'none' }}>
                                <button
                                    type="button"
                                    className={`obi-draft-chip ${active ? 'is-active' : flagged ? `is-${chip.band}` : ''}`}
                                    title={active
                                        ? `Ordering columns by ${axis.label.toLowerCase()}`
                                        : `Order the columns by ${axis.label.toLowerCase()}`}
                                    aria-pressed={active}
                                    onClick={() => chooseAxis(axis.id)}
                                >
                                    <span className="obi-draft-chip-axis">{axis.label}</span>
                                    {chip && <span className="obi-draft-chip-text">{chip.text}</span>}
                                    {axis.id === ORDER_AXIS.FIXED && !chip && (
                                        <span className="obi-draft-chip-text">as set up</span>
                                    )}
                                    {active && axis.id !== ORDER_AXIS.FIXED && (
                                        <span
                                            className="obi-draft-chip-dir"
                                            role="button"
                                            tabIndex={0}
                                            title="Flip the direction"
                                            onClick={(e) => { e.stopPropagation(); flipDirection(); }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault(); e.stopPropagation(); flipDirection();
                                                }
                                            }}
                                        >
                                            {orderDirection === DIRECTION.ASC ? '↑' : '↓'} {directionLabel(orderAxis, orderDirection)}
                                        </span>
                                    )}
                                </button>
                                {/* The jump only exists on an axis you are NOT ordering by:
                                    order by it and the worst offender is column one, so a
                                    jump would go nowhere. */}
                                {!active && flagged && chip.teamId && (
                                    <button
                                        type="button"
                                        className="obi-draft-chip-jump"
                                        title={chip.title}
                                        aria-label={`Jump to ${chip.title}`}
                                        onClick={() => {
                                            const el = search.columnRefs.current[chip.teamId];
                                            const board = search.boardRef.current;
                                            if (!el || !board) return;
                                            const cr = el.getBoundingClientRect();
                                            const br = board.getBoundingClientRect();
                                            if (layout === LAYOUT.GRID) board.scrollTop += (cr.top - br.top) - 24;
                                            else board.scrollLeft += (cr.left - br.left) - 24;
                                        }}
                                    >
                                        →
                                    </button>
                                )}
                            </span>
                        );
                    })}

                    {orderAxis !== ORDER_AXIS.FIXED && (
                        <span className="obi-draft-strip-end">
                            {pendingCount > 0 ? (
                                <button type="button" className="obi-draft-reorder" onClick={() => applyReorder(true)}>
                                    ⇄ Re-order now · {pendingCount} column{pendingCount === 1 ? '' : 's'} out of place
                                </button>
                            ) : (
                                <span className="obi-draft-strip-state">Columns in order</span>
                            )}
                            <button
                                type="button"
                                className={`obi-draft-auto ${autoReorder ? 'is-on' : ''}`}
                                aria-pressed={autoReorder}
                                title={autoReorder
                                    ? 'The board re-orders itself as you pick. Click to stop it.'
                                    : 'Columns stay put until you press Re-order now. Click to let the board re-order itself.'}
                                onClick={() => {
                                    const next = !autoReorder;
                                    setAutoReorder(next);
                                    if (next) applyReorder(false);
                                    say('info', next
                                        ? 'Auto re-order on — the columns will settle themselves after each pick.'
                                        : 'Auto re-order off — the columns will stay where they are.');
                                }}
                            >
                                <span className="obi-draft-auto-dot" />
                                {autoReorder ? 'Auto re-order' : 'Manual'}
                            </button>
                        </span>
                    )}
                </div>
            )}

            {isLive && justAutoDrafted && !selectedPlayer && (
                <AutoDraftBar
                    playerPool={playerPool}
                    teams={teams}
                    buddyPickMap={buddyPickMap}
                    onRetry={retryAutoDraft}
                    onReview={() => setReviewOpen(true)}
                    onDismiss={() => setAutoDraftedFrom(null)}
                />
            )}

            {selectedPlayer && (
                <div className="obi-draft-selbar" role="status" aria-live="polite">
                    <span className="obi-draft-selbar-tag">Assigning</span>
                    <span className="obi-draft-selbar-name">{selectedPlayer.firstName} {selectedPlayer.lastName}</span>
                    <span className="obi-draft-selbar-meta">
                        {selectedPlayer.position === 'Defense' ? 'D' : 'F'}:{selectedPlayer.skillRating}
                    </span>
                    <span className="obi-draft-selbar-keys">Pick a team column below · Enter assigns · Esc cancels</span>
                    <div style={{ flex: 1 }} />
                    <button type="button" className="obi-draft-btn is-accent" onClick={() => setSelectedEmail(null)}>Cancel</button>
                </div>
            )}

            <div className="obi-draft-body">
                {poolOpen ? (
                    <div
                        className={`obi-draft-pool ${dropTarget === 'pool' ? 'is-drop-target' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); setDropTarget('pool'); }}
                        onDragLeave={() => setDropTarget(null)}
                        onDrop={onDropPool}
                    >
                        <div className="obi-draft-pool-head">
                            <div className="obi-draft-pool-title">
                                <span className="obi-draft-pool-name">PLAYER POOL</span>
                                <span className="obi-draft-pool-count">{playerPool.length}</span>
                                <div style={{ flex: 1 }} />
                                {isLive && (
                                    <button
                                        type="button"
                                        className="obi-draft-pool-add"
                                        onClick={() => { setAddPlayer(blankPlayer()); setAddError(''); setAddWarning(''); }}
                                        title="Add somebody the registration sheet missed"
                                    >
                                        + Add
                                    </button>
                                )}
                                <button type="button" className="obi-draft-pool-collapse" onClick={() => setPoolOpen(false)} title="Collapse pool">«</button>
                            </div>
                            <div className="obi-draft-pool-controls">
                                <select className="obi-draft-select" value={poolFilter} onChange={(e) => setPoolFilter(e.target.value)} aria-label="Filter the pool">
                                    {POOL_FILTERS.map(o => <option key={o} value={o}>{o}</option>)}
                                </select>
                                <select className="obi-draft-select" value={poolSort} onChange={(e) => setPoolSort(e.target.value)} aria-label="Sort the pool">
                                    {POOL_SORTS.map(o => <option key={o} value={o}>{o}</option>)}
                                </select>
                                <button type="button" className="obi-draft-pool-dir" onClick={() => setSortAsc(v => !v)} title="Sort direction">
                                    {sortAsc ? '↑' : '↓'}
                                </button>
                            </div>
                            {search.hasQuery && (
                                <div className="obi-draft-pool-filtered">
                                    <span className="obi-draft-pool-filtered-tag">Filtered by find</span>
                                    <span className="obi-draft-pool-filtered-q">“{search.query}”</span>
                                    <button type="button" className="obi-draft-find-clear" onClick={search.onClear}>✕</button>
                                </div>
                            )}
                        </div>
                        <div className="obi-draft-pool-list">
                            {filteredPool.length === 0 && (
                                <div className="obi-draft-empty">
                                    <div className="obi-draft-empty-title">
                                        {playerPool.length === 0 ? 'No players yet' : 'Nothing matches'}
                                    </div>
                                    <div className="obi-draft-empty-body">
                                        {playerPool.length === 0
                                            ? 'Upload the registration spreadsheet to fill the pool.'
                                            : 'Try a different filter, or clear the find box.'}
                                    </div>
                                </div>
                            )}
                            {filteredPool.map(player => (
                                <PlayerCard
                                    key={player.email}
                                    player={player}
                                    source="pool"
                                    density={density}
                                    colW={264}
                                    metrics={metrics}
                                    isLive={isLive}
                                    isSelected={selectedEmail === player.email}
                                    matchMark={search.matchMarks[player.email] || 0}
                                    isDragging={draggingEmail === player.email}
                                    onSelect={selectPlayer}
                                    onDragStart={onDragStart}
                                    onFieldChange={updateField}
                                    registerRef={search.registerCard}
                                />
                            ))}
                        </div>
                    </div>
                ) : (
                    <button type="button" className="obi-draft-pool-tab" onClick={() => setPoolOpen(true)}>
                        <span>»</span>
                        <span className="obi-draft-pool-tab-label">Pool {playerPool.length}</span>
                    </button>
                )}

                <div className="obi-draft-boardwrap">
                    <div
                        className="obi-draft-board"
                        aria-label={`Team board, ${teams.length} teams`}
                        style={{
                            overflowX: geometry.overflowX,
                            overflowY: geometry.overflowY,
                            flexWrap: geometry.flexWrap,
                            alignItems: geometry.alignItems
                        }}
                        ref={search.registerBoard}
                    >
                        {teams.map(team => (
                            <TeamColumn
                                key={team.id}
                                team={team}
                                balance={balanceById[team.id] || { size: 0, stats: [], flagged: false }}
                                colour={TEAM_COLORS[teamColors[team.id] || DEFAULT_TEAM_COLOR]}
                                colourName={teamColors[team.id] || DEFAULT_TEAM_COLOR}
                                colourOptions={TEAM_COLOR_NAMES}
                                sortOption={teamSortOptions[team.id] || DEFAULT_TEAM_SORT}
                                width={colWCss}
                                height={geometry.columnHeight}
                                maxHeight={geometry.columnMaxHeight}
                                rosterMinHeight={geometry.rosterMinHeight}
                                rosterMaxHeight={geometry.rosterMaxHeight}
                                density={density}
                                colW={colW}
                                metrics={metrics}
                                isLive={isLive}
                                isDropTarget={dropTarget === team.id}
                                matchCount={search.teamMatchCounts[team.id] || 0}
                                matchMarks={search.matchMarks}
                                selectedEmail={selectedEmail}
                                draggingEmail={draggingEmail}
                                hasSelection={!!selectedPlayer}
                                showMeta={density !== DENSITY.OVERVIEW}
                                rankDelta={deltas[team.id] || 0}
                                justMoved={justMoved.includes(team.id)}
                                isGrid={layout === LAYOUT.GRID}
                                onDragOver={(e) => { e.preventDefault(); setDropTarget(team.id); }}
                                onDragLeave={() => setDropTarget(prev => (prev === team.id ? null : prev))}
                                onDrop={(e) => onDropTeam(e, team.id)}
                                onAssign={assignSelected}
                                onRename={(id, name) => dispatch({ type: ACTIONS.SET_TEAM_NAME, teamId: id, name })}
                                onColour={(id, colour) => dispatch({ type: ACTIONS.SET_TEAM_COLOR, teamId: id, color: colour })}
                                onSort={(id, sortOption) => dispatch({ type: ACTIONS.SET_TEAM_SORT, teamId: id, sortOption })}
                                onSelect={selectPlayer}
                                onDragStart={onDragStart}
                                onFieldChange={updateField}
                                registerColumn={search.registerColumn}
                                registerRoster={search.registerRoster}
                                registerCard={search.registerCard}
                            />
                        ))}
                    </div>

                    {offscreen.left > 0 && (
                        <button type="button" className="obi-draft-edge is-left" onClick={() => jumpToEdge('left')}>
                            ◀ {offscreen.left} match{offscreen.left === 1 ? '' : 'es'}
                        </button>
                    )}
                    {offscreen.right > 0 && (
                        <button type="button" className="obi-draft-edge is-right" onClick={() => jumpToEdge('right')}>
                            {offscreen.right} match{offscreen.right === 1 ? '' : 'es'} ▶
                        </button>
                    )}
                </div>
            </div>

            {/* ------------------------------- modals ------------------------------- */}

            {blocker.state === 'blocked' && (
                <DraftModal
                    title="Leave with unsaved changes?"
                    destructive
                    onClose={() => blocker.reset()}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => blocker.reset()}>Stay</button>
                        <button type="button" className="obi-draft-btn is-accent" onClick={async () => { await autoSave.saveNow(); blocker.proceed(); }}>Save and leave</button>
                    </>}
                >
                    Autosave has not finished writing the latest change.
                </DraftModal>
            )}

            {resumePrompt && savedDraft && (
                <DraftModal
                    title="Resume the saved draft?"
                    onClose={() => setResumePrompt(false)}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => setResumePrompt(false)}>Start fresh</button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={resumeDraft}>Resume draft</button>
                    </>}
                >
                    <div><strong>{savedDraft.seasonName}</strong></div>
                    <div style={{ marginTop: 6, color: 'var(--obi-text-muted)' }}>
                        Last saved {savedDraft.updatedAt ? new Date(savedDraft.updatedAt).toLocaleString() : 'recently'}.
                    </div>
                </DraftModal>
            )}

            {importStep === 1 && (
                <DraftModal
                    title="These names already exist"
                    step="Step 1 of 2"
                    wide
                    onClose={cancelImport}
                    note={`${matchRows.filter(m => m.adoptRating).length} of ${matchRows.length} will keep their rating`}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={cancelImport}>Cancel</button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={applyStep1}>Continue</button>
                    </>}
                >
                    <p style={{ marginTop: 0 }}>
                        Each of these matches an existing player by name but registered with a different email.
                        Keeping the old rating links them to that history.
                    </p>
                    {matchRows.map(row => (
                        <div key={row.email} className="obi-draft-row">
                            <span className="obi-draft-row-name">{row.firstName} {row.lastName}</span>
                            <span className="obi-draft-row-meta">{row.potentialMatchEmail} · was {row.potentialMatchSkill}</span>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                                <input
                                    type="checkbox"
                                    checked={row.adoptRating}
                                    onChange={(e) => setMatchRows(rows => rows.map(r => r.email === row.email ? { ...r, adoptRating: e.target.checked } : r))}
                                />
                                <span style={{ fontSize: 12 }}>Keep rating {row.potentialMatchSkill}</span>
                            </label>
                        </div>
                    ))}
                </DraftModal>
            )}

            {importStep === 2 && (
                <DraftModal
                    title="Players with no rating"
                    step="Step 2 of 2"
                    wide
                    onClose={cancelImport}
                    note={`${ratingRows.length} to rate`}
                    footer={<>
                        {step1Summary && <button type="button" className="obi-draft-btn" onClick={() => setImportStep(1)}>Back</button>}
                        <button type="button" className="obi-draft-btn" onClick={cancelImport}>Cancel</button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={applyStep2}>Finish import</button>
                    </>}
                >
                    {step1Summary && (
                        <div className="obi-draft-summary">
                            <span>✓ {step1Summary}</span>
                            <button type="button" className="obi-draft-linkbtn" onClick={() => setImportStep(1)}>Change</button>
                        </div>
                    )}
                    <p style={{ marginTop: 0 }}>
                        Veterans we hold no rating for, and rookies who did not give one. A rookie
                        left at zero is not neutral — it drags their team's average down, and the
                        board will then order the columns as though that team needs the next pick.
                    </p>
                    {ratingRows.map(row => (
                        <div key={row.email} className="obi-draft-row">
                            <span className="obi-draft-row-name">{row.firstName} {row.lastName}</span>
                            {/* The list holds two populations now, and they are different
                                judgments: a veteran whose record we simply cannot find, versus
                                a rookie nobody has seen play. Say which. */}
                            <span className={`obi-draft-row-tag ${row.isVeteran ? 'is-vet' : 'is-rookie'}`}>
                                {row.isVeteran ? 'Veteran' : 'Rookie'}
                            </span>
                            <input
                                className="obi-draft-input"
                                style={{ width: 70, height: 28 }}
                                type="number"
                                min="1"
                                max="10"
                                value={row.skillRating}
                                onChange={(e) => setRatingRows(rows => rows.map(r => r.email === row.email ? { ...r, skillRating: Math.min(10, Math.max(1, parseInt(e.target.value, 10) || 1)) } : r))}
                                aria-label={`Rating for ${row.firstName} ${row.lastName}`}
                            />
                        </div>
                    ))}
                </DraftModal>
            )}

            {duplicateRows.length > 0 && (
                <DraftModal
                    title="Resolve these before finalizing"
                    wide
                    onClose={() => setDuplicateRows([])}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => setDuplicateRows([])}>Cancel</button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={applyDuplicates}>Continue to finalize</button>
                    </>}
                >
                    {duplicateRows.map(row => (
                        <div key={row.email} className="obi-draft-row">
                            <span className="obi-draft-row-name">{row.firstName} {row.lastName}</span>
                            <select
                                className="obi-draft-select"
                                style={{ width: 180, height: 28 }}
                                value={row.resolveAction}
                                onChange={(e) => setDuplicateRows(rows => rows.map(r => r.email === row.email ? { ...r, resolveAction: e.target.value } : r))}
                            >
                                <option value="update">Update existing profile</option>
                                <option value="create">Create a new player</option>
                            </select>
                        </div>
                    ))}
                </DraftModal>
            )}

            {buddyModal && (
                <DraftModal
                    title={buddyModal.queue ? `Buddies for ${buddyModal.anchor.firstName}` : 'Bring their buddies too?'}
                    step={buddyModal.queue ? `${buddyModal.queue.length} GM${buddyModal.queue.length === 1 ? '' : 's'} left` : undefined}
                    onClose={() => (buddyModal.queue ? advanceBuddyQueue(buddyModal.queue) : setBuddyModal(null))}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => {
                            if (buddyModal.queue) { advanceBuddyQueue(buddyModal.queue); return; }
                            dispatch({ type: ACTIONS.MOVE_PLAYERS, players: [buddyModal.anchor], targetTeamId: buddyModal.targetTeamId });
                            setBuddyModal(null);
                            setSelectedEmail(null);
                        }}>
                            {buddyModal.queue ? 'Skip' : 'Just this player'}
                        </button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={confirmBuddies} disabled={buddyModal.selected.length === 0 && !buddyModal.queue}>
                            {buddyModal.queue ? `Add ${buddyModal.selected.length}` : `Add ${buddyModal.selected.length} and move`}
                        </button>
                    </>}
                >
                    <p style={{ marginTop: 0 }}>
                        {buddyModal.anchor.firstName} {buddyModal.anchor.lastName} has buddy requests still in the pool.
                    </p>
                    {buddyModal.buddies.map(b => (
                        <div key={b.email} className="obi-draft-row">
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                                <input
                                    type="checkbox"
                                    checked={buddyModal.selected.includes(b.email)}
                                    onChange={(e) => setBuddyModal(m => ({
                                        ...m,
                                        selected: e.target.checked
                                            ? [...m.selected, b.email]
                                            : m.selected.filter(x => x !== b.email)
                                    }))}
                                />
                                <span className="obi-draft-row-name">{b.firstName} {b.lastName}</span>
                            </label>
                            {isReciprocal(buddyPickMap, buddyModal.anchor.email, b.email) && (
                                <span className="obi-draft-badge is-buddy">↔ mutual</span>
                            )}
                            <span className="obi-draft-row-meta">{b.position === 'Defense' ? 'D' : 'F'}:{b.skillRating}</span>
                        </div>
                    ))}
                </DraftModal>
            )}

            {reviewOpen && (
                <DraftReview
                    playerPool={playerPool}
                    teams={teams}
                    buddyPickMap={buddyPickMap}
                    onClose={() => setReviewOpen(false)}
                    onFind={findFromReview}
                />
            )}

            {addPlayer && (
                <DraftModal
                    title="Add a player to the pool"
                    onClose={() => { setAddPlayer(null); setAddError(''); setAddWarning(''); }}
                    note="They join the pool as any imported player would"
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => { setAddPlayer(null); setAddError(''); setAddWarning(''); }}>Cancel</button>
                        <button
                            type="button"
                            className={`obi-draft-btn ${addWarning ? 'is-accent' : 'is-primary'}`}
                            onClick={submitNewPlayer}
                        >
                            {addWarning ? 'Add anyway' : 'Add to pool'}
                        </button>
                    </>}
                >
                    <p className="obi-draft-form-lede">
                        For somebody who forgot to register, or a rookie the sheet missed. The draft
                        keeps going — nothing is re-imported and nothing already drafted moves.
                    </p>

                    <div className="obi-draft-form">
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">First name</span>
                            <input
                                className="obi-draft-input"
                                value={addPlayer.firstName}
                                onChange={(e) => updateForm({ firstName: e.target.value })}
                            />
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Last name</span>
                            <input
                                className="obi-draft-input"
                                value={addPlayer.lastName}
                                onChange={(e) => updateForm({ lastName: e.target.value })}
                            />
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Email</span>
                            <input
                                className="obi-draft-input"
                                type="email"
                                value={addPlayer.email}
                                placeholder="how this player is identified everywhere else"
                                onChange={(e) => updateForm({ email: e.target.value })}
                            />
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Position</span>
                            <select
                                className="obi-draft-select"
                                aria-label="Position"
                                value={addPlayer.position}
                                onChange={(e) => updateForm({ position: e.target.value })}
                            >
                                <option value="Forward">Forward</option>
                                <option value="Defense">Defense</option>
                            </select>
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Skill</span>
                            <select
                                className="obi-draft-select"
                                aria-label="Skill rating"
                                value={String(addPlayer.skillRating)}
                                onChange={(e) => updateForm({ skillRating: parseInt(e.target.value, 10) })}
                            >
                                {Array.from({ length: 10 }, (_, i) => String(i + 1)).map(o => (
                                    <option key={o} value={o}>{o}</option>
                                ))}
                            </select>
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Status</span>
                            <select
                                className="obi-draft-select"
                                aria-label="Status"
                                value={addPlayer.status}
                                onChange={(e) => updateForm({ status: e.target.value })}
                            >
                                <option value="Rookie">Rookie</option>
                                <option value="Veteran">Veteran</option>
                            </select>
                        </label>
                        <label className="obi-draft-field">
                            <span className="obi-draft-field-label">Buddies</span>
                            <input
                                className="obi-draft-input"
                                value={addPlayer.buddyPick}
                                placeholder="names, comma separated"
                                onChange={(e) => updateForm({ buddyPick: e.target.value })}
                            />
                        </label>
                        <div className="obi-draft-field">
                            <span className="obi-draft-field-label">Also</span>
                            <span className="obi-draft-field-toggles">
                                <button
                                    type="button"
                                    className={`obi-draft-toggle is-gm ${addPlayer.isGm ? 'is-on' : ''}`}
                                    aria-label="Also a GM"
                                    aria-pressed={addPlayer.isGm}
                                    onClick={() => updateForm(f => ({ isGm: !f.isGm }))}
                                >GM</button>
                                <button
                                    type="button"
                                    className={`obi-draft-toggle is-ref ${addPlayer.isRef ? 'is-on' : ''}`}
                                    aria-label="Also a referee"
                                    aria-pressed={addPlayer.isRef}
                                    onClick={() => updateForm(f => ({ isRef: !f.isRef }))}
                                >REF</button>
                            </span>
                        </div>
                    </div>

                    {addWarning && (
                        <div className="obi-draft-form-warn" role="alert">{addWarning}</div>
                    )}
                    {addError && (
                        <div className="obi-draft-form-error" role="alert">{addError}</div>
                    )}
                </DraftModal>
            )}

            {shareModal && (
                <DraftModal
                    title="Share a view link"
                    onClose={() => setShareModal(null)}
                    note="Anyone with the link can watch — treat it like a key"
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => setShareModal(null)}>Done</button>
                        {shareModal.shared ? (
                            <button type="button" className="obi-draft-btn is-accent" onClick={revokeShareLink} disabled={shareModal.busy}>
                                Turn sharing off
                            </button>
                        ) : (
                            <button type="button" className="obi-draft-btn is-primary" onClick={mintShareLink} disabled={shareModal.busy}>
                                {shareModal.busy ? 'Working…' : 'Create link'}
                            </button>
                        )}
                    </>}
                >
                    <p className="obi-draft-form-lede">
                        Gives GMs a read-only board on their own phones, updating as picks land. They
                        cannot move a player, rename a team or change anything — only you can. Their
                        density and card size are their own and never touch your board.
                    </p>

                    {shareModal.token ? (
                        <>
                            <div className="obi-draft-field">
                                <span className="obi-draft-field-label">Link</span>
                                <input className="obi-draft-input" readOnly value={shareUrl} onFocus={(e) => e.target.select()} aria-label="Share link" />
                                <button
                                    type="button"
                                    className="obi-draft-btn is-quiet"
                                    onClick={() => navigator.clipboard?.writeText(shareUrl).then(
                                        () => say('success', 'Link copied.'),
                                        () => say('info', 'Copy it from the box — the clipboard was blocked.')
                                    )}
                                >Copy</button>
                            </div>
                            <div className="obi-draft-form-warn" role="alert">
                                Copy it now. Only a hash is stored, so this is the one time the link
                                can be shown — creating another one replaces this and breaks it.
                            </div>
                        </>
                    ) : (
                        <p style={{ marginTop: 0, fontSize: 13 }}>
                            {shareModal.busy && !shareModal.error
                                ? 'Checking…'
                                : shareModal.shared
                                    ? 'A link is already live. The link itself cannot be shown again — if it '
                                      + 'has been lost, create a new one, which replaces the old one.'
                                    : 'No link yet.'}
                        </p>
                    )}

                    {shareModal.shared && !shareModal.token && (
                        <button type="button" className="obi-draft-linkbtn" onClick={mintShareLink} disabled={shareModal.busy}>
                            Create a replacement link
                        </button>
                    )}

                    {shareModal.error && (
                        <div className="obi-draft-form-error" role="alert">{shareModal.error}</div>
                    )}
                </DraftModal>
            )}

            {seasonModal && (
                <DraftModal
                    title="New season"
                    onClose={() => setSeasonModal(false)}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => setSeasonModal(false)}>Cancel</button>
                        <button type="button" className="obi-draft-btn is-primary" onClick={createSeason} disabled={seasonSaving}>
                            {seasonSaving ? 'Creating…' : 'Create season'}
                        </button>
                    </>}
                >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <input className="obi-draft-input" placeholder="Season name" value={seasonForm.name} onChange={(e) => setSeasonForm(f => ({ ...f, name: e.target.value }))} aria-label="Season name" />
                        <div style={{ display: 'flex', gap: 10 }}>
                            <input className="obi-draft-input" style={{ flex: 1 }} type="date" value={seasonForm.startDate} onChange={(e) => setSeasonForm(f => ({ ...f, startDate: e.target.value }))} aria-label="Start date" />
                            <input className="obi-draft-input" style={{ flex: 1 }} type="date" value={seasonForm.endDate} onChange={(e) => setSeasonForm(f => ({ ...f, endDate: e.target.value }))} aria-label="End date" />
                        </div>
                        <select className="obi-draft-select" value={seasonForm.status} onChange={(e) => setSeasonForm(f => ({ ...f, status: e.target.value }))} aria-label="Status">
                            <option value="upcoming">Upcoming</option>
                            <option value="active">Active</option>
                        </select>
                    </div>
                </DraftModal>
            )}

            {confirm && (
                <DraftModal
                    title={confirm.title}
                    destructive={confirm.destructive}
                    onClose={() => (confirm.onCancel ? confirm.onCancel() : setConfirm(null))}
                    footer={<>
                        <button type="button" className="obi-draft-btn" onClick={() => (confirm.onCancel ? confirm.onCancel() : setConfirm(null))}>
                            {confirm.cancelLabel || 'Cancel'}
                        </button>
                        <button type="button" className="obi-draft-btn is-accent" onClick={confirm.onConfirm}>{confirm.confirmLabel}</button>
                    </>}
                >
                    {confirm.body}
                    {confirm.kind === 'finalize' && unresolvedCount > 0 && (
                        <div style={{ marginTop: 12, color: 'var(--obi-error)' }}>
                            {unresolvedCount} player{unresolvedCount === 1 ? '' : 's'} still need attention from the import.
                        </div>
                    )}
                </DraftModal>
            )}
        </div>
    );
}
