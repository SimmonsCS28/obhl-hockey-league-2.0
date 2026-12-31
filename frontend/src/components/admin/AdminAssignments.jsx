import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSeason } from '../../contexts/SeasonContext';
import { resolveTeamColor } from '../../constants/teamColors';
import GoalieProposerBar from '../coordinator/GoalieProposerBar';
import PublishPreview from '../coordinator/PublishPreview';
import HowToLink from './howto/HowToLink';
import {
    GOALIE_SELECT_STYLE,
    goalieCounts,
    publishTally,
} from '../coordinator/goalieProposerStatus';
import api from '../../services/api';
import { rankTeams, goaliePickTeamId } from '../../utils/goaliePick';
import { fmtGameDate, fmtGameTime, gameDateKey, parseGameDate } from '../../utils/gameTime';
import './AdminAssignments.css';

function displayName(user) {
    if (!user) return '';
    return (user.firstName && user.lastName)
        ? `${user.firstName} ${user.lastName}`
        : user.username || `User ${user.id}`;
}

function sortByName(users) {
    return [...(users || [])].sort((a, b) => displayName(a).localeCompare(displayName(b)));
}

// Maps a select's field name to the coordinator role/slot it corresponds to.
const FIELD_TO_SLOT = {
    goalie1Id: { role: 'GOALIE', slot: 1 },
    goalie2Id: { role: 'GOALIE', slot: 2 },
    referee1Id: { role: 'REF', slot: 1 },
    referee2Id: { role: 'REF', slot: 2 },
    scorekeeperId: { role: 'SCOREKEEPER', slot: 1 },
};

// A week is past (proposer hidden) once all its games are Final.
function weekIsPast(games) {
    if (!games.length) return false;
    return games.every(g => String(g.status || '').toUpperCase() === 'FINAL');
}

// The auto-proposer is regular-season only — playoff matchups are TBD until the bracket is set.
function weekIsPlayoff(games) {
    if (!games.length) return false;
    return games.every(g => String(g.gameType || 'REGULAR_SEASON').toUpperCase() === 'PLAYOFF');
}

// Tooltip explaining why a team has the goalie pick this matchup.
function goaliePickTitle(game) {
    return String(game?.gameType || 'REGULAR_SEASON').toUpperCase() === 'PLAYOFF'
        ? 'Playoffs: higher seed in the standings has goalie pick'
        : 'Lower in the standings has goalie pick this week';
}

// Pill outline in a team's own (already-resolved) color, marking the team with goalie pick this
// matchup. The non-pick side gets a transparent border of the same box size so nothing shifts.
function pickPillStyle(isPick, teamColor) {
    if (!isPick || !teamColor) return { border: '1px solid transparent', background: 'transparent' };
    return { border: `1px solid ${teamColor}`, background: `color-mix(in srgb, ${teamColor} 14%, transparent)` };
}

// Design select styling: STAGED (not emailed yet), PENDING (awaiting), CONFIRMED, DECLINED, or
// UNASSIGNED (needs attention). A pre-filled name with no coordinator row reads as CONFIRMED; an
// empty slot reads as UNASSIGNED.
function goalieSelectStatus(assignment, hasName) {
    if (assignment) {
        if (assignment.status === 'CONFIRMED') return 'CONFIRMED';
        if (assignment.status === 'DECLINED') return 'DECLINED';
        // Staged by the auto-proposer or by hand — nobody has been emailed for this slot yet.
        if (assignment.status === 'AUTO_PROPOSED') return 'STAGED';
        // PROPOSED, SIGNED_UP read as "pending / awaiting".
        return 'PENDING';
    }
    return hasName ? 'CONFIRMED' : 'UNASSIGNED';
}

const GOALIE_SELECT_TITLE = {
    STAGED: 'Proposed — not emailed yet. Use "Send Confirmation Emails" when the week looks right.',
    PENDING: 'Emailed — awaiting the goalie\'s reply.',
    CONFIRMED: 'Confirmed.',
    DECLINED: 'Declined — needs a replacement.',
};

/**
 * The names in one of the lists. Somebody who said they're out that night can't be picked, the same as in the
 * Coordinator Console. If they're already on the game they stay picked, and the list says they're out.
 * That's only for games still to come.
 */
function StaffOptions({ people, picked, isOut }) {
    return (
        <>
            <option value="">— unassigned —</option>
            {people.map(u => {
                const out = isOut(u.id);
                return (
                    <option key={u.id} value={u.id} disabled={out && u.id !== picked}>
                        {displayName(u)}{out ? ' — out that night' : ''}
                    </option>
                );
            })}
        </>
    );
}

const loadStaff = async () => {
    const [goalies, refs, scorers] = await Promise.all(['GOALIE', 'REF', 'SCOREKEEPER'].map(role => api.getUsers({ role })));
    return { goalies: sortByName(goalies), refs: sortByName(refs), scorers: sortByName(scorers) };
};

/** Who is out when, as "role|user|night". Null when it couldn't be loaded, so the page can say so. */
const loadNightsOut = async (seasonId) => {
    try {
        const lists = await Promise.all([
            api.getGoalieNightsOut(seasonId), api.getCoordinatorAvailability('REF'), api.getCoordinatorAvailability('SCOREKEEPER'),
        ]);
        return new Set(lists.flatMap((list, i) => (list || []).map(o => `${['GOALIE', 'REF', 'SCOREKEEPER'][i]}|${o.userId}|${o.date}`)));
    } catch (err) {
        console.error('Could not load who is out:', err);
        return null;
    }
};

/** `staffChanges` goes up when somebody is given a role on this page, so the lists pick them up. */
function AdminAssignments({ staffChanges = 0 }) {
    const { selectedSeasonId } = useSeason();

    const [games, setGames] = useState([]);
    const [rankByTeam, setRankByTeam] = useState(new Map()); // teamId -> standings rank, for goalie-pick label
    const [goaliePool, setGoaliePool] = useState([]);
    const [refPool, setRefPool] = useState([]);
    const [scorerPool, setScorerPool] = useState([]);
    const [nightsOut, setNightsOut] = useState(new Set());
    const [loading, setLoading] = useState(true);
    const [selectedWeek, setSelectedWeek] = useState('all');
    // Per-row pending saves: gameId → { field: value }
    const [saving, setSaving] = useState({});
    const [errors, setErrors] = useState({});
    // Coordinator goalie assignments drive the status-colored goalie selects + proposer bar.
    const [goalieAssignments, setGoalieAssignments] = useState([]);
    const [proposerBusy, setProposerBusy] = useState(null); // 'generate' | 'send' | null
    const [banner, setBanner] = useState(null);
    const [proposerRun, setProposerRun] = useState(null);   // last auto-propose result ("why" data)
    const [publishing, setPublishing] = useState(false);
    const [publishScope, setPublishScope] = useState(null); // null = panel closed
    const [publishPlan, setPublishPlan] = useState(null);   // dry-run result backing the panel
    const [publishError, setPublishError] = useState('');

    useEffect(() => {
        if (!selectedSeasonId) return;
        let cancelled = false;
        const load = async () => {
            setLoading(true);
            try {
                const [gamesData, teamsData, staff, out, goalieAsgn, standingsData] = await Promise.all([
                    api.getGames(selectedSeasonId),
                    api.getTeams(),
                    loadStaff(),
                    loadNightsOut(selectedSeasonId),
                    api.getCoordinatorAssignments(selectedSeasonId, 'GOALIE'),
                    api.getStandings(selectedSeasonId).catch(() => null),
                ]);
                if (cancelled) return;
                setGoalieAssignments(goalieAsgn || []);
                setRankByTeam(rankTeams(standingsData || teamsData || []));
                const teamMap = Object.fromEntries(teamsData.map(t => [String(t.id), t]));
                const enriched = gamesData.map(g => ({
                    ...g,
                    homeTeamName: teamMap[String(g.homeTeamId)]?.name || `Team ${g.homeTeamId}`,
                    awayTeamName: teamMap[String(g.awayTeamId)]?.name || `Team ${g.awayTeamId}`,
                    homeTeamColor: resolveTeamColor(teamMap[String(g.homeTeamId)]?.teamColor),
                    awayTeamColor: resolveTeamColor(teamMap[String(g.awayTeamId)]?.teamColor),
                }));
                setGames(enriched);
                setGoaliePool(staff.goalies);
                setRefPool(staff.refs);
                setScorerPool(staff.scorers);
                setNightsOut(out);
            } catch (err) {
                if (!cancelled) console.error('AdminAssignments load error:', err);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        load();
        return () => { cancelled = true; };
    }, [selectedSeasonId]);

    // Just the lists, so the picked week and everything else on the page stays as it is.
    useEffect(() => {
        if (!staffChanges) return;
        let cancelled = false;
        loadStaff().then(staff => {
            if (cancelled) return;
            setGoaliePool(staff.goalies);
            setRefPool(staff.refs);
            setScorerPool(staff.scorers);
        }).catch(err => console.error('Could not refresh the lists:', err));
        return () => { cancelled = true; };
    }, [staffChanges]);

    // Once a game has started this is a record of who worked it, which can be somebody who had said they were out.
    // Staff Pay counts games from here, so anybody can be picked then.
    const isOutFor = (role, game) => (userId) => parseGameDate(game.gameDate) > new Date()
        && Boolean(nightsOut?.has(`${role}|${userId}|${gameDateKey(game.gameDate)}`));

    const availableWeeks = useMemo(() => {
        const weeks = [...new Set(games.map(g => g.week).filter(w => w != null))].sort((a, b) => a - b);
        return weeks;
    }, [games]);

    const filteredGames = useMemo(() => {
        if (selectedWeek === 'all') return games;
        return games.filter(g => g.week === Number(selectedWeek));
    }, [games, selectedWeek]);

    const handleAssign = useCallback(async (gameId, field, value) => {
        const numVal = value === '' ? null : Number(value);
        // Optimistic update
        setGames(prev => prev.map(g => g.id === gameId ? { ...g, [field]: numVal } : g));
        setSaving(prev => ({ ...prev, [gameId]: true }));
        setErrors(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        try {
            const { role, slot } = FIELD_TO_SLOT[field];
            // Routed through the coordinator service so the assignment is immediately
            // CONFIRMED + published — visible on the Coordinator Console and the
            // assigned user's dashboard without a separate confirm/publish step.
            // Nobody is emailed; the note at the top of the page says so.
            await api.adminAssignShift({ gameId, role, slot, userId: numVal });
        } catch (err) {
            console.error('Assignment save error:', err);
            setErrors(prev => ({ ...prev, [gameId]: 'Save failed' }));
        } finally {
            setSaving(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        }
    }, []);

    const reloadGoalieAssignments = useCallback(async () => {
        const data = await api.getCoordinatorAssignments(selectedSeasonId, 'GOALIE');
        setGoalieAssignments(data || []);
    }, [selectedSeasonId]);

    const goalieSlotFor = useCallback(
        (gameId, slot) => goalieAssignments.find(a => a.gameId === gameId && a.slot === slot),
        [goalieAssignments],
    );

    // Goalie select change routes through the coordinator lifecycle (not admin direct-assign):
    // picking a name only STAGES it (AUTO_PROPOSED, no email) so the week can be shuffled first —
    // the proposer bar's "Send Confirmation Emails" is what emails them. Clearing withdraws.
    const handleGoalieChange = useCallback(async (gameId, slot, value) => {
        setErrors(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        setSaving(prev => ({ ...prev, [gameId]: true }));
        try {
            if (value === '') {
                const existing = goalieAssignments.find(a => a.gameId === gameId && a.slot === slot);
                if (existing) {
                    await api.withdrawShift(existing.id, 'GOALIE');
                } else {
                    // No coordinator row but a published game column — clear it directly.
                    await api.adminAssignShift({ gameId, role: 'GOALIE', slot, userId: null });
                }
            } else {
                await api.proposeShift({
                    gameId, seasonId: selectedSeasonId, role: 'GOALIE', slot, userId: Number(value), draft: true,
                });
            }
            await reloadGoalieAssignments();
        } catch (err) {
            console.error('Goalie assignment error:', err);
            setErrors(prev => ({ ...prev, [gameId]: 'Save failed' }));
        } finally {
            setSaving(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        }
    }, [goalieAssignments, selectedSeasonId, reloadGoalieAssignments]);

    // Move both goalies to the other team's slot — keeps their confirmation, sends no email.
    const handleSwap = useCallback(async (gameId) => {
        setErrors(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        setSaving(prev => ({ ...prev, [gameId]: true }));
        try {
            await api.swapGoalieSlots(gameId);
            await reloadGoalieAssignments();
        } catch (err) {
            console.error('Goalie swap error:', err);
            setErrors(prev => ({ ...prev, [gameId]: 'Swap failed' }));
        } finally {
            setSaving(prev => { const n = { ...prev }; delete n[gameId]; return n; });
        }
    }, [reloadGoalieAssignments]);

    // Dev-only: simulate the goalie's email confirm/decline so the flow is testable locally.
    const handleSimulate = useCallback(async (assignmentId, action) => {
        try {
            await api.simulateShiftResponse(assignmentId, action, 'GOALIE');
            await reloadGoalieAssignments();
        } catch (err) {
            console.error('Simulate response error:', err);
        }
    }, [reloadGoalieAssignments]);

    // ---- Proposer bar actions ----
    const handleGenerate = useCallback(async (week) => {
        setProposerBusy('generate');
        try {
            const result = await api.autoProposeGoalies(selectedSeasonId, week);
            await reloadGoalieAssignments();
            setProposerRun({ week, ...result });
            const sat = (result.sitting || []).map(s => s.name).join(', ');
            setBanner(
                `Proposed ${result.filledCount} goalie slot(s) for Week ${week}` +
                (result.openCount ? ` · ${result.openCount} still open` : '') +
                (sat ? ` · sitting out: ${sat}` : ''));
        } catch (err) {
            setBanner(err.message || 'Failed to generate proposals');
        } finally {
            setProposerBusy(null);
        }
    }, [selectedSeasonId, reloadGoalieAssignments]);

    const handleSend = useCallback(async (week) => {
        setProposerBusy('send');
        try {
            const result = await api.sendGoalieConfirmations(selectedSeasonId, week);
            await reloadGoalieAssignments();
            setBanner(`Sent ${result.sentCount} confirmation email(s) for Week ${week}.`
                + (result.notifiedUnassignedCount
                    ? ` ${result.notifiedUnassignedCount} unassigned goalie(s) told they're not playing this week.`
                    : ''));
        } catch (err) {
            setBanner(err.message || 'Failed to send confirmation emails');
        } finally {
            setProposerBusy(null);
        }
    }, [selectedSeasonId, reloadGoalieAssignments]);

    // ---- Publish (same endpoint, same preview, as the Coordinator Console) ----

    /**
     * Never publish straight from a click here. This used to call publishShiftWeek with no dry run,
     * so an identical-looking button sent real email immediately on one page and asked first on the
     * other. The dry run and the real send walk the same server-side rows, so the named list in the
     * panel is exactly what goes out.
     */
    const openWeekPublish = useCallback(async (week) => {
        setPublishScope({
            kind: 'week',
            week,
            title: `Week ${week}`,
            sub: `Goalie assignments · ${filteredGames.length} game${filteredGames.length === 1 ? '' : 's'}`,
        });
        setPublishPlan(null);
        setPublishError('');
        setPublishing(true);
        try {
            setPublishPlan(await api.publishShiftWeek(selectedSeasonId, 'GOALIE', week, null, true));
        } catch (err) {
            setPublishError(err.message || 'Could not work out what would be sent.');
        } finally {
            setPublishing(false);
        }
    }, [selectedSeasonId, filteredGames.length]);

    const confirmPublish = useCallback(async () => {
        setPublishing(true);
        setPublishError('');
        try {
            const result = await api.publishShiftWeek(
                selectedSeasonId, 'GOALIE', publishScope.week, null, false);
            await reloadGoalieAssignments();
            setPublishScope(null);
            setPublishPlan(null);
            setBanner(`Published ${result.publishedCount} final assignment(s) for ${publishScope.title}.`
                + (result.publishedCount ? ' Assignment emails sent.' : ''));
        } catch (err) {
            // The panel stays open — closing it would leave the admin guessing who got mail.
            setPublishError(err.message || 'Publish failed. Nothing was sent.');
        } finally {
            setPublishing(false);
        }
    }, [selectedSeasonId, publishScope, reloadGoalieAssignments]);

    const closePublish = useCallback(() => {
        setPublishScope(null);
        setPublishPlan(null);
        setPublishError('');
    }, []);

    const formatGameDate = (dateString) => {
        if (!dateString) return '—';
        return fmtGameDate(dateString, { weekday: 'short', month: 'short', day: 'numeric' }) +
            ' ' + fmtGameTime(dateString);
    };

    // Goalie auto-proposer: only for a single, non-past week.
    const weekGameIds = new Set(filteredGames.map(g => g.id));
    const weekGoalieAssignments = goalieAssignments.filter(a => weekGameIds.has(a.gameId));
    // Playoff weeks are supported too — the backend switches to best-available-goalie mode.
    const isPlayoffWeek = weekIsPlayoff(filteredGames);
    const proposerCounts = goalieCounts(weekGoalieAssignments, filteredGames.length * 2);
    const anyFilled = weekGoalieAssignments.some(a => a.status !== 'DECLINED');
    // Staging only — hidden once there is nothing left to fill or chase. Publishing is the week
    // button below, which is the single control on both this page and the Coordinator Console.
    const proposerHasWork = proposerCounts.open > 0 || proposerCounts.proposed > 0;
    const showProposer = selectedWeek !== 'all' && filteredGames.length > 0
        && !weekIsPast(filteredGames) && proposerHasWork;
    // Only unpublished confirmed rows will send, so that is the only number the button may show.
    const weekTally = publishTally(weekGoalieAssignments);
    const showWeekPublish = selectedWeek !== 'all' && filteredGames.length > 0;

    if (loading) {
        return <div className="obi-asgn-loading">Loading assignments…</div>;
    }

    return (
        <div className="obi-asgn">
            {/* Week filter chips */}
            <div className="obi-asgn-weeks">
                <span className="obi-asgn-weeks-label">Week</span>
                <button
                    className={`obi-chip${selectedWeek === 'all' ? ' is-active' : ''}`}
                    onClick={() => setSelectedWeek('all')}
                >All</button>
                {availableWeeks.map(w => (
                    <button
                        key={w}
                        className={`obi-chip${selectedWeek === w ? ' is-active' : ''}`}
                        onClick={() => setSelectedWeek(w)}
                    >{w}</button>
                ))}
                {showWeekPublish && (
                    <button
                        type="button"
                        className="obi-asgn-publish-btn"
                        onClick={() => openWeekPublish(Number(selectedWeek))}
                        disabled={publishing || weekTally.toNotify === 0}
                        title={weekTally.toNotify === 0
                            ? (weekTally.live > 0
                                ? 'Nothing new to publish — every confirmed goalie this week is already live.'
                                : 'Nothing is confirmed yet. Confirmed slots are the only ones that publish.')
                            : undefined}
                    >
                        {weekTally.toNotify > 0
                            ? `Publish Week ${selectedWeek} · ${weekTally.toNotify} to notify`
                            : weekTally.live > 0
                                ? `✓ Week ${selectedWeek} published`
                                : `Publish Week ${selectedWeek}`}
                    </button>
                )}
            </div>

            <div className="obi-asgn-placeholder-note">
                <span>
                    <strong>Goalies:</strong> a pick is only a draft until you send the confirmation emails. It goes on
                    the game when you publish the week.<br />
                    <strong>Referees and scorekeepers:</strong> a pick goes on the game right away, and they don’t get
                    an email. Tell them yourself, or ask them by email in
                    the <Link to="/coordinator">Coordinator Console</Link>.
                </span>
                <HowToLink topic="assignments" />
            </div>
            {!nightsOut && (
                <p className="obi-asgn-error" role="alert">
                    We couldn’t check who is out, so the lists don’t show it. Refresh the page to try again.
                </p>
            )}

            {/* The proposer bar renders its own banner, so this covers the weeks where the bar is
                hidden — including right after a publish, which is exactly when the result matters. */}
            {banner && !showProposer && (
                <div className="obi-asgn-banner">
                    <strong>{banner}</strong>
                    <button type="button" className="obi-asgn-banner-x" onClick={() => setBanner(null)}>
                        Dismiss
                    </button>
                </div>
            )}

            {/* Goalie auto-proposer bar (single non-past week) */}
            {showProposer && (
                <GoalieProposerBar
                    week={Number(selectedWeek)}
                    variant="admin"
                    playoff={isPlayoffWeek}
                    counts={proposerCounts}
                    busy={proposerBusy}
                    anyFilled={anyFilled}
                    banner={banner}
                    onDismissBanner={() => setBanner(null)}
                    onGenerate={() => handleGenerate(Number(selectedWeek))}
                    onSend={() => handleSend(Number(selectedWeek))}
                    reasoning={proposerRun?.week === Number(selectedWeek) ? proposerRun.reasoning : null}
                    sitting={proposerRun?.week === Number(selectedWeek) ? proposerRun.sitting : null}
                />
            )}

            {filteredGames.length === 0 ? (
                <div className="obi-asgn-empty">No games for this week.</div>
            ) : (
                <div className="obi-asgn-table-wrap">
                    {/* Goalie confirmation-status legend */}
                    <div className="obi-asgn-legend">
                        <span className="obi-asgn-legend-label">Goalie Status</span>
                        <span className="obi-asgn-legend-item">
                            <span className="obi-asgn-swatch" style={{ background: 'rgba(246,169,28,0.55)' }} />
                            Pending
                        </span>
                        <span className="obi-asgn-legend-item">
                            <span className="obi-asgn-swatch" style={{ background: 'rgba(127,181,154,0.5)' }} />
                            Confirmed
                        </span>
                        <span className="obi-asgn-legend-item">
                            <span className="obi-asgn-swatch" style={{ background: 'rgba(224,138,138,0.5)' }} />
                            Declined
                        </span>
                    </div>

                    {/* Table header */}
                    <div className="obi-asgn-header">
                        <span className="obi-asgn-col-game">Game</span>
                        <span className="obi-asgn-col-goalies">Goalies · one per team</span>
                        <span className="obi-asgn-col-refs">Referees · 2</span>
                        <span className="obi-asgn-col-scorer">Scorekeeper</span>
                    </div>

                    {filteredGames.map(game => (
                        <div key={game.id} className={`obi-asgn-row${saving[game.id] ? ' is-saving' : ''}`}>
                            {/* Game info */}
                            <div className="obi-asgn-col-game">
                                <div className="obi-asgn-matchup">
                                    <span className="obi-asgn-team-box"
                                        style={pickPillStyle(goaliePickTeamId(game, rankByTeam) === game.homeTeamId, game.homeTeamColor)}
                                        title={goaliePickTeamId(game, rankByTeam) === game.homeTeamId ? goaliePickTitle(game) : undefined}>
                                        <span className="obi-asgn-tdot" style={{ background: game.homeTeamColor }} />
                                        <span>{game.homeTeamName}</span>
                                    </span>
                                    <span className="obi-asgn-vs">vs</span>
                                    <span className="obi-asgn-team-box"
                                        style={pickPillStyle(goaliePickTeamId(game, rankByTeam) === game.awayTeamId, game.awayTeamColor)}
                                        title={goaliePickTeamId(game, rankByTeam) === game.awayTeamId ? goaliePickTitle(game) : undefined}>
                                        <span>{game.awayTeamName}</span>
                                        <span className="obi-asgn-tdot" style={{ background: game.awayTeamColor }} />
                                    </span>
                                </div>
                                <div className="obi-asgn-when">{formatGameDate(game.gameDate)}</div>
                                {errors[game.id] && (
                                    <div className="obi-asgn-error">{errors[game.id]}</div>
                                )}
                            </div>

                            {/* Goalies */}
                            <div className="obi-asgn-col-goalies">
                                {[1, 2].map(slot => {
                                    const assignment = goalieSlotFor(game.id, slot);
                                    const gameValue = slot === 1 ? game.goalie1Id : game.goalie2Id;
                                    // The coordinator row is the source of truth once one exists.
                                    const value = assignment?.userId ?? gameValue ?? '';
                                    const statusKey = goalieSelectStatus(assignment, !!value);
                                    // Simulating a reply only makes sense once the goalie has
                                    // actually been emailed (PROPOSED), not while auto-proposed.
                                    const awaitingReply = assignment?.status === 'PROPOSED';
                                    const slotTeamId = slot === 1 ? game.homeTeamId : game.awayTeamId;
                                    const slotTeamColor = slot === 1 ? game.homeTeamColor : game.awayTeamColor;
                                    const slotHasPick = goaliePickTeamId(game, rankByTeam) === slotTeamId;
                                    return (
                                        <div className="obi-asgn-goalie-row" key={slot}>
                                            <span className="obi-asgn-team-label"
                                                style={pickPillStyle(slotHasPick, slotTeamColor)}
                                                title={slotHasPick ? goaliePickTitle(game) : undefined}>
                                                <span
                                                    className="obi-asgn-tdot"
                                                    style={{ background: slot === 1 ? game.homeTeamColor : game.awayTeamColor }}
                                                />
                                                <span className="obi-asgn-team-abbr">
                                                    {slot === 1 ? game.homeTeamName : game.awayTeamName}
                                                </span>
                                            </span>
                                            <select
                                                className="obi-asgn-select obi-asgn-select--goalie"
                                                style={GOALIE_SELECT_STYLE[statusKey]}
                                                title={GOALIE_SELECT_TITLE[statusKey]}
                                                value={value}
                                                onChange={e => handleGoalieChange(game.id, slot, e.target.value)}
                                            >
                                                <StaffOptions people={goaliePool} picked={value} isOut={isOutFor('GOALIE', game)} />
                                            </select>
                                            {/* Dev-only: stand in for the goalie's real email confirm/decline. */}
                                            {import.meta.env.DEV && awaitingReply && (
                                                <span className="obi-asgn-sim">
                                                    <button
                                                        type="button"
                                                        className="obi-asgn-sim-btn is-confirm"
                                                        title="Simulate: goalie confirms"
                                                        onClick={() => handleSimulate(assignment.id, 'confirm')}
                                                    >✓</button>
                                                    <button
                                                        type="button"
                                                        className="obi-asgn-sim-btn is-decline"
                                                        title="Simulate: goalie declines"
                                                        onClick={() => handleSimulate(assignment.id, 'decline')}
                                                    >✕</button>
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                                {(goalieSlotFor(game.id, 1) || goalieSlotFor(game.id, 2)) && (
                                    <button
                                        type="button"
                                        className="obi-asgn-swap-btn"
                                        title="Move each goalie to the other team — keeps their confirmation, no new email"
                                        onClick={() => handleSwap(game.id)}
                                    >
                                        ⇄ Swap Teams
                                    </button>
                                )}
                            </div>

                            {/* Referees */}
                            <div className="obi-asgn-col-refs">
                                <select
                                    className={`obi-asgn-select${game.referee1Id ? '' : ' is-unset'}`}
                                    value={game.referee1Id ?? ''}
                                    onChange={e => handleAssign(game.id, 'referee1Id', e.target.value)}
                                >
                                    <StaffOptions people={refPool} picked={game.referee1Id} isOut={isOutFor('REF', game)} />
                                </select>
                                <select
                                    className={`obi-asgn-select${game.referee2Id ? '' : ' is-unset'}`}
                                    value={game.referee2Id ?? ''}
                                    onChange={e => handleAssign(game.id, 'referee2Id', e.target.value)}
                                >
                                    <StaffOptions people={refPool} picked={game.referee2Id} isOut={isOutFor('REF', game)} />
                                </select>
                            </div>

                            {/* Scorekeeper */}
                            <div className="obi-asgn-col-scorer">
                                <select
                                    className={`obi-asgn-select${game.scorekeeperId ? '' : ' is-unset'}`}
                                    value={game.scorekeeperId ?? ''}
                                    onChange={e => handleAssign(game.id, 'scorekeeperId', e.target.value)}
                                >
                                    <StaffOptions people={scorerPool} picked={game.scorekeeperId} isOut={isOutFor('SCOREKEEPER', game)} />
                                </select>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {publishScope && (
                <PublishPreview
                    scope={publishScope}
                    plan={publishPlan}
                    busy={publishing}
                    error={publishError}
                    onConfirm={confirmPublish}
                    onCancel={closePublish}
                />
            )}
        </div>
    );
}

export default AdminAssignments;
