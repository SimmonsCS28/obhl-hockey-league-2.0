import { preferredSeason } from '../../utils/leagueSelection';
import { profileGames, withTeamName } from '../../utils/profileGames';
import SeasonSelector from '../common/SeasonSelector';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useSeason } from '../../contexts/SeasonContext';
import { useCurrentTournament } from '../tournament/tournamentData';
import { resolveTeamColor, textOn } from '../../constants/teamColors';
import api from '../../services/api';
import SectionTip from '../common/SectionTip';
import PlayerProfileCard from '../common/PlayerProfileCard';
import useArriveAt from '../common/useArriveAt';
import GMTeam from '../gm/GMTeam';
import GoalieStatsPanel from '../goalie/GoalieStatsPanel';
import ChickenLicksSection from './chickenLicks/ChickenLicksSection';
import MemberPolls from './polls/MemberPolls';
import NextGame from '../attendance/NextGame';
import ScheduleRow from '../attendance/ScheduleRow';
import useMyAttendance from '../attendance/useMyAttendance';
import './Dashboard.css';

// ── Section tip copy ──
// Deliberately here and not inside SectionTip: a capability and the line that promises it then
// change in the same diff. Both of these lists were read off the components below rather than
// off the handoff — the Signups one in particular described a 48-hour drop deadline that has
// never existed in the API. Five lines max, fourteen words max each.
const ATTENDANCE_TIP = 'Mark yourself Going or Out for each upcoming game.'; // only where a league has it on
const MY_WEEK_TIP = {
    lines: [
        'See your next game, last result and full upcoming schedule.',
        'Confirm or decline anything a coordinator has assigned you.',
        'Jump to a game preview or recap.',
    ],
};

const SIGNUPS_TIP = {
    lines: [
        'Claim open referee and scorekeeper slots for games this season.',
        'Goalies mark weekly availability — the coordinator builds the matchups.',
        'Confirm or decline an assignment, or drop a shift you confirmed.',
        'Track which of your signups are still awaiting a coordinator.',
        'Revisit games you have worked, including any still missing a score.',
    ],
    footnote: 'You only see the roles a coordinator has cleared you for.',
};

const GOALIE_STATS_TIP = {
    lines: [
        'Season GAA, games played and recent form for every rostered goalie.',
        'Open a goalie for a game-by-game breakdown.',
    ],
    footnote: 'Ratings are set by the Goalie Coordinator — GMs can’t change them here.',
};

const TZ = 'America/Chicago';
const OFFICIAL_ROLES = ['GOALIE', 'REF', 'SCOREKEEPER'];
const ROLE_LABEL = { GOALIE: 'Goalie', REF: 'Referee', SCOREKEEPER: 'Scorekeeper' };

const toDate = (s) => {
    if (!s) return null;
    const normalized = /[Z+]/.test(s) ? s : s + 'Z';
    const d = new Date(normalized);
    return isNaN(d) ? null : d;
};
const fmtTime = (s) => { const d = toDate(s); return d ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ }) : ''; };
const fmtDay = (s) => { const d = toDate(s); return d ? d.toLocaleDateString('en-US', { weekday: 'short', timeZone: TZ }).toUpperCase() : ''; };
const fmtDate = (s) => { const d = toDate(s); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ }) : ''; };
// A goalie availability night: 'YYYY-MM-DD', already league-local, so no timezone shift. "Thu"
const fmtNight = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short' }); };
const fmtWhen = (s) => { const d = toDate(s); return d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ }) + ' · ' + fmtTime(s) : 'TBD'; };

// A game stays on your list while you could still be scoring it, not just until face-off.
const STILL_SCOREABLE_MS = 4 * 60 * 60 * 1000;

const initialsOf = (name) => (name || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'OB';

// A previous league's requests may finish after the user has switched filters.
function useScopedState(scope, initialValue) {
    const [state, setState] = useState(() => ({ scope, value: initialValue }));
    if (state.scope !== scope) setState({ scope, value: initialValue });
    const update = useCallback(next => {
        setState(current => current.scope !== scope ? current : {
            scope, value: typeof next === 'function' ? next(current.value) : next,
        });
    }, [scope]);
    return [state.scope === scope ? state.value : initialValue, update];
}

export default function Dashboard() {
    const { selectedSeason, memberships, seasons, setSelectedSeasonId } = useSeason();
    const { pathname, search, hash } = useLocation();
    const navigate = useNavigate();
    useArriveAt(hash);
    const assigned = seasons.filter(s => memberships.some(m => m.status === 'active' && m.seasonId === s.id));
    // An email about one team names its season. It counts once, so they can still switch leagues after.
    const linkedId = assigned.find(s => s.id === Number(new URLSearchParams(search).get('season')))?.id;
    const openId = linkedId || (assigned.length && !assigned.includes(selectedSeason)
        ? preferredSeason(assigned, memberships)?.id : null);
    useEffect(() => { if (openId) setSelectedSeasonId(openId); }, [openId, setSelectedSeasonId]);
    useEffect(() => { if (linkedId) navigate({ pathname, hash }, { replace: true }); }, [linkedId, navigate, pathname, hash]);
    return openId ? null : <MemberDashboard />;
}

function MemberDashboard() {
    const [allLeagues, setAllLeagues] = useState(true);
    const navigate = useNavigate();
    const { user } = useAuth();
    const { selectedSeasonId, selectedSeason, seasons, setSelectedSeasonId, memberships } = useSeason();
    // Null outside tournament season, which is what the Classic link below is gated on.
    const { tournament } = useCurrentTournament();

    const roles = useMemo(() => user?.roles || (user?.role ? [user.role] : []), [user]);
    const officialRoles = useMemo(() => roles.filter(r => OFFICIAL_ROLES.includes(r)), [roles]);
    const isOfficial = officialRoles.length > 0;
    const isGM = roles.includes('GM');
    const isAdmin = roles.includes('ADMIN');

    const assigned = useMemo(() => seasons.filter(s => memberships.some(m =>
        m.seasonId === s.id && m.status === 'active')), [seasons, memberships]);
    const scope = useMemo(() => ({ selectedSeasonId, userId: user?.id }), [selectedSeasonId, user?.id]);
    const sessionId = selectedSeason?.sessionId;
    const extraSeason = assigned.some(s => s.id === selectedSeasonId) ? null : selectedSeason;
    const profileSeasons = useMemo(() => extraSeason ? [...assigned, extraSeason] : assigned, [assigned, extraSeason]);
    const standaloneId = sessionId == null ? selectedSeasonId : null;
    const scopes = useMemo(() => profileSeasons.filter(s => sessionId != null
        ? s.sessionId === sessionId : s.id === standaloneId), [profileSeasons, sessionId, standaloneId]);
    const [data, setData] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const loading = data?.scopes !== scopes;
    const results = loading ? [] : data.results;
    const entries = results.filter(entry => assigned.includes(entry.season) || entry.dashboard?.team);
    const missing = results.filter(entry => entry.failed).map(entry => entry.season.leagueName);
    const multi = new Set(assigned.map(s => s.leagueCode)).size > 1;
    const dash = results.find(entry => entry.season.id === selectedSeasonId)?.dashboard;
    const teams = results.flatMap(entry => entry.teams || []);
    const [profileOpen, setProfileOpen] = useScopedState(scope, false);
    const [pending, setPending] = useScopedState(scope, []);
    const [myShifts, setMyShifts] = useScopedState(scope, []);
    const [dropStates, setDropStates] = useScopedState(scope, {});

    // Officiating
    const [preferredRole, setActiveRole] = useScopedState(scope, null);
    const activeRole = officialRoles.includes(preferredRole) ? preferredRole : officialRoles[0] || null;
    const [openSlotsByRole, setOpenSlotsByRole] = useScopedState(scope, {}); // { REF: [...], SCOREKEEPER: [...] }
    const [goalieWeeks, setGoalieWeeks] = useScopedState(scope, []);          // for GOALIE
    const [goalieCareer, setGoalieCareer] = useScopedState(scope, null);       // GOALIE: W-L-T / GAA across every league season
    const [seasonGames, setSeasonGames] = useScopedState(scope, []);           // every game this season, for shift history
    const [showAllWorked, setShowAllWorked] = useScopedState(scope, false);
    const [busy, setBusy] = useScopedState(scope, null);

    // Chicken Licks — shared between the teammate-notice banner (below) and the
    // ChickenLicksSection zone, so both reflect the same fetch/poll cycle.
    const [clOrders, setClOrders] = useScopedState(scope, null);
    const loadChickenLicks = useCallback(() => {
        if (!selectedSeasonId) return Promise.resolve();
        return api.getChickenLicksOrders(selectedSeasonId).then(setClOrders).catch(() => {});
    }, [selectedSeasonId, setClOrders]);
    useEffect(() => {
        loadChickenLicks();
        const id = setInterval(loadChickenLicks, 60000);
        return () => clearInterval(id);
    }, [loadChickenLicks]);

    // Going and Out. Empty while a league has attendance off, and then nothing below changes.
    const attendance = useMyAttendance();
    const [hasGameDay, setHasGameDay] = useScopedState(scope, false);

    const teamById = id => teams.find(t => t.id === id);
    const teamName = id => teamById(id)?.name || 'TBD';

    useEffect(() => {
        let current = true;
        Promise.all(scopes.map(async season => {
            try {
                const [dashboard, teams] = await Promise.all([
                    api.getPlayerDashboard(season.id), api.getTeams({ seasonId: season.id }),
                ]);
                return { season, dashboard, teams };
            } catch {
                return { season, failed: true };
            }
        })).then(results => { if (current) setData({ scopes, results }); });
        return () => { current = false; };
    }, [scopes, attempt]);

    // Team Management saves the new name itself. This puts it on the rest of the page.
    const teamRenamed = (id, name) => {
        setData(d => d && { ...d, results: withTeamName(d.results, id, name) });
        loadChickenLicks();
    };

    const load = useCallback(() => Promise.all([
        api.getPendingShifts().then(setPending).catch(() => setPending([])),
        api.getMyAssignments().then(setMyShifts).catch(() => setMyShifts([])),
    ]), [setPending, setMyShifts]);
    useEffect(() => { load(); }, [load]);

    // Officiating data — load open slots for every ref/scorekeeper role (for the per-tab
    // "N open" counts) and goalie availability if applicable.
    const loadOfficiating = useCallback(async () => {
        if (!selectedSeasonId) return;
        const slotRoles = officialRoles.filter(r => r === 'REF' || r === 'SCOREKEEPER');
        const entries = await Promise.all(
            slotRoles.map(async r => [r, await api.getOpenSlots(r, selectedSeasonId).catch(() => [])])
        );
        setOpenSlotsByRole(Object.fromEntries(entries));
        if (officialRoles.includes('GOALIE')) {
            api.getGoalieAvailability(selectedSeasonId).then(setGoalieWeeks).catch(() => setGoalieWeeks([]));
            api.getMyGoalieCareer().then(c => setGoalieCareer(c || null)).catch(() => setGoalieCareer(null));
        }
        // Shift history reads the season's games rather than the assignment rows: shifts claimed
        // before the coordinator flow existed, or handed out directly by an admin, have no
        // assignment to read, and this has to be a complete record of what someone actually worked.
        if (officialRoles.length) {
            api.getGames(selectedSeasonId).then(gs => setSeasonGames(gs || [])).catch(() => setSeasonGames([]));
        }
    }, [selectedSeasonId, officialRoles, setOpenSlotsByRole, setGoalieWeeks, setGoalieCareer, setSeasonGames]);
    useEffect(() => { loadOfficiating(); }, [loadOfficiating]);


    const team = dash?.team;
    const teamColor = resolveTeamColor(team?.teamColor);
    const fullName = dash?.firstName ? `${dash.firstName} ${dash.lastName || ''}`.trim() : (user?.username || 'Player');
    const initials = initialsOf(fullName);

    // ── My Week: next / last / schedule ──
    const now = new Date();
    // A tap that came after the start still has to say so, so its game stays for now.
    const answered = new Set(Object.keys(attendance.results).filter(id => attendance.results[id]).map(Number));
    const { upcoming: mySchedule, scores } = profileGames(entries, multi && allLeagues ? null : selectedSeasonId, now, answered);
    const nextGame = mySchedule[0];
    const asksHere = mySchedule.some(g => attendance.byGame.has(g.id));
    // The question about the next game sits at the top of the page, whatever My Week is filtered to.
    // A player's very next game can be in a league that does not ask, so say when this is not it.
    const asked = attendance.games.find(g => g.open || attendance.results[g.gameId]);
    const veryNext = profileGames(entries, null, now, answered).upcoming[0];
    const askedTitle = !veryNext || veryNext.id === asked?.gameId ? 'Your next game' : `Your next ${asked?.league} game`;
    const lastGame = scores[0];

    const lastResult = (() => {
        if (!lastGame || !lastGame.playerTeamId) return null;
        const isHome = lastGame.homeTeamId === lastGame.playerTeamId;
        const my = isHome ? lastGame.homeScore : lastGame.awayScore;
        const opp = isHome ? lastGame.awayScore : lastGame.homeScore;
        if (my == null || opp == null) return null;
        return my > opp ? 'Won' : my < opp ? 'Lost' : 'Tie';
    })();

    // ── Officiating derived ──
    // Open slots for games that already happened just sit there unfilled forever,
    // so the preview should start at the current week rather than week 1.
    const isUpcoming = (s) => { const d = toDate(s.gameDate); return !d || d >= now; };
    const activeSlots = openSlotsByRole[activeRole] || [];
    // One source for every role. Previously goalies got pending proposals only and everyone else got
    // pending plus their open-slot rows, so a confirmed goalie shift appeared nowhere at all.
    // Commitments come back in database scan order, which carries no date at all — a shift from
    // February can land between two from August, and publishing one moves it. Order by puck drop
    // and drop anything long finished, but keep a game listed while it's being played: the
    // scorekeeper reaches Live Score Entry from this card.
    const myCommitments = myShifts
        .filter(s => s.role === activeRole)
        .filter(s => { const d = toDate(s.gameDate); return !d || d.getTime() >= now.getTime() - STILL_SCOREABLE_MS; })
        .sort((a, b) => (toDate(a.gameDate)?.getTime() ?? Infinity) - (toDate(b.gameDate)?.getTime() ?? Infinity));
    const availableOpen = activeSlots.filter(s => s.state === 'OPEN' && isUpcoming(s)).slice(0, 3);
    const openCount = (r) => (openSlotsByRole[r] || []).filter(s => s.state === 'OPEN' && isUpcoming(s)).length;
    // A goalie week is still relevant until its last game has passed.
    const upcomingGoalieWeeks = goalieWeeks.filter(w => isUpcoming({ gameDate: w.endDate || w.startDate }));

    // ── Shift history for the active role ──
    // The commitments card above drops a game a few hours after puck drop, which used to be the
    // end of it: no record anywhere of what you'd worked, and for scorekeepers no way back into a
    // game nobody finalized. List everything already played instead. Anything still on the
    // commitments card is excluded so a game never appears twice.
    const myId = Number(user?.id);
    const worksGame = (g, role) => {
        if (role === 'SCOREKEEPER') return Number(g.scorekeeperId) === myId;
        if (role === 'REF') return Number(g.referee1Id) === myId || Number(g.referee2Id) === myId;
        if (role === 'GOALIE') return Number(g.goalie1Id) === myId || Number(g.goalie2Id) === myId;
        return false;
    };
    const committedGameIds = new Set(myCommitments.map(c => Number(c.gameId)).filter(id => !isNaN(id)));
    const roleGames = seasonGames
        .filter(g => worksGame(g, activeRole))
        .sort((a, b) => (toDate(b.gameDate)?.getTime() ?? 0) - (toDate(a.gameDate)?.getTime() ?? 0));
    const playedGames = roleGames.filter(g => { const d = toDate(g.gameDate); return d && d < now; });
    const historyGames = playedGames.filter(g => !committedGameIds.has(Number(g.id)));
    const unscoredGames = playedGames.filter(g => g.status !== 'completed');
    const visibleHistory = showAllWorked ? historyGames : historyGames.slice(0, 4);
    const gamesAhead = roleGames.length - playedGames.length;
    // Which net / which whistle, so the row says what you actually did in that game.
    const myGameSlot = (g) => {
        if (activeRole === 'REF') return Number(g.referee1Id) === myId ? 'Ref 1' : 'Ref 2';
        if (activeRole === 'GOALIE') {
            return `In net for ${teamName(Number(g.goalie1Id) === myId ? g.homeTeamId : g.awayTeamId)}`;
        }
        return null;
    };
    const tabCountLabel = (r) => (r === 'GOALIE' ? 'Set availability' : `${openCount(r)} open`);

    const respondPending = async (id, action) => {
        setBusy(id);
        try { await api.respondToShift(id, action, null); await load(); await loadOfficiating(); }
        catch { /* ignore */ } finally { setBusy(null); }
    };
    const signup = async (slotId) => {
        setBusy(slotId);
        try { await api.signupForSlot(slotId); await loadOfficiating(); }
        catch { /* ignore */ } finally { setBusy(null); }
    };
    const setAvail = async (week, status) => {
        setBusy(week);
        try { const updated = await api.setGoalieAvailability(selectedSeasonId, week, status); setGoalieWeeks(updated); }
        catch { /* ignore */ } finally { setBusy(null); }
    };
    // One night of a week with games on several nights.
    const setNightAvail = async (date, status) => {
        setBusy(date);
        try { const updated = await api.setGoalieNightAvailability(selectedSeasonId, date, status); setGoalieWeeks(updated); }
        catch { /* ignore */ } finally { setBusy(null); }
    };

    /** What slot this is, in the words the person would use: "Ref 1", "In net for Red". */
    const slotLabel = (a) => {
        if (a.role === 'GOALIE') {
            const teamId = a.slot === 2 ? a.awayTeamId : a.homeTeamId;
            return `In net for ${teamName(teamId)}`;
        }
        return a.role === 'SCOREKEEPER' ? 'Scorekeeper' : `Ref ${a.slot}`;
    };

    const setDrop = (id, s) => setDropStates(prev => ({ ...prev, [id]: s }));

    const dropShift = async (a) => {
        setDrop(a.id, 'dropping');
        try {
            const res = await api.dropMyShift(a.id);
            if (!res?.removed) {
                setDrop(a.id, 'error-none');
                return;
            }
            // The unpublish is real either way; only the coordinator's notice is in doubt, and
            // "you're off the game but nobody was told" is the state they have to act on.
            setDrop(a.id, res.notifyAttempted && !res.notifySent ? 'error-email' : 'dropped');
            // Deliberately no refetch: the row is gone server-side, so reloading here would delete
            // the card mid-interaction. A shift vanishing on click reads as a bug and leaves them
            // wondering whether anyone was actually told. It clears on the next page load.
        } catch {
            setDrop(a.id, 'error-none');
        }
    };

    const commitmentStatus = (item) => {
        const st = item.status || item.rowStatus;
        if (st === 'PROPOSED' || st === 'assigned-pending') return { label: 'Needs Confirmation', cls: 'pending' };
        if (st === 'SIGNED_UP') return { label: 'Awaiting Coordinator', cls: 'signed' };
        if (st === 'CONFIRMED') return { label: 'Confirmed · Set', cls: 'confirmed' };
        if (st === 'DECLINED') return { label: 'Declined', cls: 'declined' };
        return { label: st || '—', cls: 'signed' };
    };

    return (
        <div className="dash">
            {/* Welcome banner */}
            <section className="dash-banner">
                {/* The avatar and name open the player's own profile card — the "My Profile"
                    route. Only a real button when there is a player row to open. */}
                {dash?.playerId ? (
                    <button
                        type="button"
                        className={`dash-avatar dash-avatar-btn ${dash.avatarUrl ? 'has-photo' : ''}`}
                        style={dash.avatarUrl ? undefined : { background: teamColor, color: textOn(teamColor) }}
                        onClick={() => setProfileOpen(true)}
                        title="View my profile"
                        aria-label="View my profile"
                    >
                        {dash.avatarUrl
                            ? <img className="dash-avatar-img" src={dash.avatarUrl} alt="" />
                            : initials}
                    </button>
                ) : (
                    <span className="dash-avatar" style={{ background: teamColor, color: textOn(teamColor) }}>{initials}</span>
                )}
                <div className="dash-banner-id">
                    <div className="dash-eyebrow">Welcome back</div>
                    <h1 className="dash-name">{fullName}</h1>
                    {dash?.playerId && (
                        <button type="button" className="dash-profile-link" onClick={() => setProfileOpen(true)}>
                            View my profile ›
                        </button>
                    )}
                    {team && (
                        <div className="dash-meta">
                            <Link to={`/teams/${team.id}`} className="dash-team-link">{team.name}</Link>
                            {dash?.jersey ? ` · #${dash.jersey}` : ''}{dash?.position ? ` · ${dash.position}` : ''}
                        </div>
                    )}

                </div>
            </section>

            {/* Sub-nav */}
            <div className="dash-subnav">
                <div className="obi-container dash-subnav-inner">
                    <a href="#my-week" className="dash-subnav-link">My Week</a>
                    <a href="#polls" className="dash-subnav-link">League Polls</a>
                    {isOfficial && <a href="#signups" className="dash-subnav-link">Signups</a>}
                    {isGM && hasGameDay && <a href="#game-day" className="dash-subnav-link">Game Day</a>}
                    {isGM && <a href="#team" className="dash-subnav-link">Team Management</a>}
                    {(isGM || isAdmin) && <a href="#goalie-stats" className="dash-subnav-link">Goalie Stats</a>}
                    <a href="#chicken-licks" className="dash-subnav-link">Chicken Licks</a>
                </div>
            </div>

            {asked && (
                <div className="obi-container dash-next">
                    <NextGame title={askedTitle} game={asked} saving={attendance.saving[asked.gameId]}
                        result={attendance.results[asked.gameId]} onAnswer={attendance.answer} />
                </div>
            )}

            <MemberPolls />

            {/* ── MY WEEK ── */}
            <section id="my-week" className="dash-zone obi-container" aria-busy={loading}>
                {pending.length > 0 && (
                    <div className="dash-action-card">
                        <div className="dash-action-head">
                            <span className="dash-action-bang">!</span>
                            <span className="dash-action-title">Action Needed</span>
                            <span className="dash-action-sub">A coordinator assigned you — confirm or decline</span>
                        </div>
                        <div className="dash-action-list">
                            {pending.map(p => (
                                <div key={p.id} className="dash-action-row">
                                    <span className="dash-role-pill">{ROLE_LABEL[p.role] || p.role}</span>
                                    <div className="dash-action-info">
                                        <div className="dash-action-game">{p.homeTeam} vs {p.awayTeam}</div>
                                        <div className="dash-action-meta">{fmtWhen(p.gameDate)}{p.rink ? ` · ${p.rink}` : ''}</div>
                                    </div>
                                    <div className="dash-action-btns">
                                        <button className="dash-btn dash-btn--gold" disabled={busy === p.id} onClick={() => respondPending(p.id, 'confirm')}>Confirm</button>
                                        <button className="dash-btn dash-btn--ghost" disabled={busy === p.id} onClick={() => respondPending(p.id, 'decline')}>Decline</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {clOrders?.teamOrder && clOrders.teamOrderJoinable && (
                    <div className="dash-action-card dash-action-card--cl">
                        <div className="dash-action-head">
                            <span className="dash-action-bang dash-action-bang--cl">CL</span>
                            <span className="dash-action-title">Chicken Licks</span>
                            <span className="dash-action-sub dash-action-sub--cl">{clOrders.teamOrder.initiatorName} started a team order for {clOrders.teamOrder.teamName}</span>
                        </div>
                        <a href="#chicken-licks" className="dash-btn dash-btn--cl">Add My Items →</a>
                    </div>
                )}

                <div className="dash-week-filters">
                    <SeasonSelector personal seasons={assigned.length ? profileSeasons : seasons}
                        selectedSeasonId={selectedSeasonId}
                        onLeagueChange={() => setAllLeagues(false)} onChange={setSelectedSeasonId} />
                    {multi && <label className="dash-all-leagues"><input type="checkbox" checked={allLeagues}
                        onChange={e => setAllLeagues(e.target.checked)} /> All my leagues</label>}
                </div>
                {missing.length > 0 && <p role="status">Couldn’t load games for {missing.join(', ')}. <button onClick={() => setAttempt(n => n + 1)}>Retry</button></p>}
                {attendance.failed && <p role="status">Couldn’t load who’s Going and Out. <button onClick={attendance.reload}>Retry</button></p>}
                {loading ? <p className="dash-state" role="status">Loading games…</p> : <>
                {asked && nextGame?.id === asked.gameId ? lastGame && (
                    <div className="dash-last">
                        <h2 className="dash-last-title">Last Game{multi && ` · ${lastGame.league}`}</h2>
                        <div className="dash-last-score">
                            {teamName(lastGame.homeTeamId)}
                            <strong>{lastGame.homeScore ?? '—'} – {lastGame.awayScore ?? '—'}</strong>
                            {teamName(lastGame.awayTeamId)}
                            {lastResult && <span className={`dash-last-result dash-result--${lastResult.toLowerCase()}`}>{lastResult}</span>}
                        </div>
                        <Link className="attendance-link" to={`/game/${lastGame.id}/recap`}
                            state={{ from: '/dashboard', backLabel: 'Dashboard', fromTeamId: lastGame.playerTeamId }}>Recap</Link>
                    </div>
                ) : <div className="dash-grid-2">
                    {/* Next Game */}
                    <div className="dash-card">
                        <div className="dash-card-title">Your Next Game{multi && nextGame && ` · ${nextGame.league}`}</div>
                        {nextGame ? (
                            <>
                                <div className="dash-matchup">
                                    <TeamChip id={nextGame.homeTeamId} teamById={teamById} />
                                    <span className="dash-vs">vs</span>
                                    <TeamChip id={nextGame.awayTeamId} teamById={teamById} />
                                </div>
                                <div className="dash-when">{fmtWhen(nextGame.gameDate)}{nextGame.rink ? ` · ${nextGame.rink}` : ''}</div>
                                <button className="dash-preview-btn" onClick={() => navigate(`/game/${nextGame.id}/preview`, { state: { from: '/dashboard', backLabel: 'Dashboard', fromTeamId: nextGame.playerTeamId } })}>View Preview</button>
                            </>
                        ) : <div className="dash-empty">No upcoming games scheduled.</div>}
                    </div>

                    {/* Last Game */}
                    <div className="dash-card">
                        <div className="dash-card-title">Last Game{multi && lastGame && ` · ${lastGame.league}`}</div>
                        {lastGame ? (
                            <>
                                <div className="dash-score">
                                    <span className="dash-score-team">{teamName(lastGame.homeTeamId)}</span>
                                    <span className="dash-score-num">{lastGame.homeScore ?? '—'}</span>
                                    <span className="dash-score-dash">–</span>
                                    <span className="dash-score-num">{lastGame.awayScore ?? '—'}</span>
                                    <span className="dash-score-team">{teamName(lastGame.awayTeamId)}</span>
                                </div>
                                {lastResult && <div className={`dash-result dash-result--${lastResult.toLowerCase()}`}>{lastResult}</div>}
                                <button className="dash-preview-btn" onClick={() => navigate(`/game/${lastGame.id}/recap`, { state: { from: '/dashboard', backLabel: 'Dashboard', fromTeamId: lastGame.playerTeamId } })}>View Recap</button>
                            </>
                        ) : <div className="dash-empty">No games played yet.</div>}
                    </div>
                </div>}

                {/* My Schedule */}
                {/* My Week has no heading of its own, so its tip rides the first one in the
                    section. The copy covers the whole zone, not just the schedule. */}
                <div className="dash-sched-head">
                    <span className="dash-zone-title">My Schedule</span>
                    <SectionTip id="my-week" section="My Week" {...MY_WEEK_TIP}
                        lines={asksHere ? [ATTENDANCE_TIP, ...MY_WEEK_TIP.lines] : MY_WEEK_TIP.lines} />
                    {!multi && team && <span className="dash-zone-sub">{team.name} · upcoming games</span>}
                </div>
                <div className="dash-sched-card">
                    {mySchedule.length === 0 ? (
                        <div className="dash-empty" style={{ padding: '20px' }}>No upcoming games.</div>
                    ) : mySchedule.map(g => asksHere ? (
                        <ScheduleRow key={g.id} game={g} home={teamName(g.homeTeamId)} away={teamName(g.awayTeamId)}
                            league={multi && g.league} mine={attendance.byGame.get(g.id)} saving={attendance.saving[g.id]}
                            result={attendance.results[g.id]} onAnswer={attendance.answer} />
                    ) : (
                        <div key={g.id} className="dash-sched-row">
                            <div className="dash-sched-date">
                                <div className="dash-sched-day">{fmtDay(g.gameDate)}</div>
                                <div className="dash-sched-num">{fmtDate(g.gameDate)}</div>
                            </div>
                            <div className="dash-sched-info">
                                <div className="dash-sched-teams">{teamName(g.homeTeamId)} <span className="dash-vs">vs</span> {teamName(g.awayTeamId)}</div>
                                <div className="dash-sched-meta">{multi && `${g.league} · `}{fmtTime(g.gameDate)}{g.rink ? ` · ${g.rink}` : ''}</div>
                            </div>
                            <button className="dash-preview-btn dash-preview-btn--sm" onClick={() => navigate(`/game/${g.id}/preview`, { state: { from: '/dashboard', backLabel: 'Dashboard', fromTeamId: g.playerTeamId } })}>Preview</button>
                        </div>
                    ))}
                </div>
                {scores.length > 0 && <details className="dash-score-history">
                    <summary>Scores ({scores.length})</summary>
                    {scores.map(g => <Link className="dash-sched-row" key={g.id} to={`/game/${g.id}/recap`}
                        state={{ from: '/dashboard', backLabel: 'Dashboard', fromTeamId: g.playerTeamId }}>
                        <span>{fmtDate(g.gameDate)} · {g.league}</span>
                        <strong>{teamName(g.homeTeamId)} {g.homeScore} – {g.awayScore} {teamName(g.awayTeamId)}</strong>
                    </Link>)}
                </details>}
                </>}
            </section>

            {/* ── OFFICIATING ── */}
            {isOfficial && (
                <section id="signups" className="dash-zone dash-zone--alt">
                    <div className="obi-container">
                        <div className="obi-sectiontip-row">
                            <h2 className="dash-zone-h2">Signups</h2>
                            <SectionTip id="signups" section="Signups" {...SIGNUPS_TIP} />
                        </div>
                        <p className="dash-zone-intro">
                            Goalies mark weekly availability so the coordinator can schedule balanced matchups. Refs and scorekeepers
                            sign up for open slots. Confirm any assignment a coordinator gives you. You only see the roles you're cleared for.
                        </p>

                        <div className="dash-role-tabs">
                            {officialRoles.map(r => (
                                <button key={r} className={`dash-role-tab${activeRole === r ? ' is-active' : ''}`} onClick={() => { setActiveRole(r); setShowAllWorked(false); }}>
                                    {ROLE_LABEL[r]}
                                    <span className="dash-role-tab-count">{tabCountLabel(r)}</span>
                                </button>
                            ))}
                        </div>

                        <div className="dash-grid-2">
                            {/* My role schedule */}
                            <div>
                                <div className="dash-col-title">My {ROLE_LABEL[activeRole]} Schedule</div>
                                {activeRole === 'SCOREKEEPER' && <Link className="dash-btn dash-btn--ghost" to="/scorekeeper/games">Score another game</Link>}
                                {myCommitments.length === 0 ? (
                                    <div className="dash-empty-dashed">
                                        {activeRole === 'GOALIE'
                                            ? 'No goalie assignments yet — mark your availability and the coordinator will schedule you.'
                                            : `No ${ROLE_LABEL[activeRole]} commitments yet — grab an open slot.`}
                                    </div>
                                ) : (
                                    <div className="dash-commit-list">
                                        {myCommitments.map((a, i) => {
                                            const s = commitmentStatus(a);
                                            const isPending = s.cls === 'pending';
                                            const drop = dropStates[a.id] || 'idle';
                                            const gone = drop === 'dropped' || drop === 'error-email';
                                            const isGoalie = a.role === 'GOALIE';
                                            const netTeamId = a.slot === 2 ? a.awayTeamId : a.homeTeamId;
                                            return (
                                                <div
                                                    key={a.id || a.slotId || i}
                                                    className={`dash-commit-card${gone ? ' is-dropped' : ''}${drop === 'error-none' ? ' has-error' : ''}`}
                                                >
                                                    <div className="dash-commit-top">
                                                        <span className="dash-commit-game">
                                                            {isGoalie && (
                                                                <span
                                                                    className="dash-commit-team"
                                                                    style={{ background: resolveTeamColor(teamById(netTeamId)?.teamColor) }}
                                                                />
                                                            )}
                                                            {(a.homeTeam || teamName(a.homeTeamId))} vs {(a.awayTeam || teamName(a.awayTeamId))}
                                                        </span>
                                                        <span className={`dash-commit-status dash-commit-status--${gone ? 'dropped' : s.cls}`}>
                                                            {gone ? 'Dropped' : s.label}
                                                        </span>
                                                    </div>
                                                    <div className="dash-commit-meta">
                                                        {fmtWhen(a.gameDate)}{a.rink ? ` · ${a.rink}` : ''}
                                                        {s.cls === 'confirmed' && !gone && (
                                                            <> · {slotLabel(a)} · {a.published ? 'on the public schedule' : 'not published yet'}</>
                                                        )}
                                                    </div>

                                                    {isPending && a.id && (
                                                        <div className="dash-action-btns" style={{ marginTop: 12 }}>
                                                            <button className="dash-btn dash-btn--gold" disabled={busy === a.id} onClick={() => respondPending(a.id, 'confirm')}>Confirm</button>
                                                            <button className="dash-btn dash-btn--ghost" disabled={busy === a.id} onClick={() => respondPending(a.id, 'decline')}>Decline</button>
                                                        </div>
                                                    )}

                                                    {/* Confirmed and not yet acted on: score-game (scorekeepers) sits
                                                        first, destructive always last. */}
                                                    {s.cls === 'confirmed' && drop === 'idle' && (
                                                        <div className="dash-drop-row">
                                                            {activeRole === 'SCOREKEEPER' && a.published && a.gameId && (
                                                                <button className="dash-btn dash-btn--gold" onClick={() => navigate(`/scorekeeper/game/${a.gameId}`)}>Score Game →</button>
                                                            )}
                                                            <button className="dash-drop-btn" onClick={() => setDrop(a.id, 'confirm')}>
                                                                {activeRole === 'SCOREKEEPER' ? 'Drop' : 'Drop Shift'}
                                                            </button>
                                                        </div>
                                                    )}

                                                    {(drop === 'confirm' || drop === 'dropping') && (
                                                        <div className="dash-drop-confirm">
                                                            <div className="dash-drop-title">Drop this shift?</div>
                                                            <div className="dash-drop-body">
                                                                {drop === 'dropping'
                                                                    ? 'Taking you off the game and telling the coordinator…'
                                                                    : a.published
                                                                        ? `You're on the public schedule for this game, so you'll come off it and the `
                                                                          + `${(ROLE_LABEL[a.role] || a.role).toLowerCase()} coordinator will need `
                                                                          + `${isGoalie ? `another goalie for the ${teamName(netTeamId)} net` : 'a replacement'}. `
                                                                          + `They're emailed straight away.`
                                                                        : `This game hasn't been published yet, so nothing public changes. The `
                                                                          + `${(ROLE_LABEL[a.role] || a.role).toLowerCase()} coordinator is emailed and the slot goes back to open.`}
                                                            </div>
                                                            <div className="dash-drop-actions">
                                                                <button
                                                                    className="dash-drop-go"
                                                                    disabled={drop === 'dropping'}
                                                                    onClick={() => dropShift(a)}
                                                                >
                                                                    {drop === 'dropping' ? 'Dropping…' : 'Yes, Drop It'}
                                                                </button>
                                                                {drop !== 'dropping' && (
                                                                    <button className="dash-drop-keep" onClick={() => setDrop(a.id, 'idle')}>Keep It</button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {drop === 'dropped' && (
                                                        <div className="dash-drop-done">
                                                            ✓ The {(ROLE_LABEL[a.role] || a.role).toLowerCase()} coordinator has been emailed
                                                            {a.published
                                                                ? " and you're off the public schedule."
                                                                : ' and the slot is open again.'} Nothing else to do.
                                                        </div>
                                                    )}

                                                    {drop === 'error-email' && (
                                                        <div className="dash-drop-error">
                                                            You&apos;re off the game, but the email to the coordinator didn&apos;t
                                                            send. <strong>They don&apos;t know yet — please tell them directly.</strong>
                                                            {/* No retry: the shift row is already gone, so re-sending would
                                                                fail and then claim nothing happened — worse than saying
                                                                plainly that the message is outstanding. */}
                                                            <div className="dash-drop-actions">
                                                                <button className="dash-drop-keep" onClick={() => setDrop(a.id, 'dropped')}>Got It</button>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {drop === 'error-none' && (
                                                        <div className="dash-drop-error">
                                                            That didn&apos;t go through — you&apos;re still on this game and nobody has been told.
                                                            <div className="dash-drop-actions">
                                                                <button className="dash-drop-retry" onClick={() => dropShift(a)}>Try Again</button>
                                                                <button className="dash-drop-keep" onClick={() => setDrop(a.id, 'idle')}>Dismiss</button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Right column */}
                            <div>
                                {activeRole === 'GOALIE' ? (
                                    <>
                                        <div className="dash-col-title">My Availability</div>
                                        <p className="dash-col-note">Mark each week so the goalie coordinator can build balanced matchups. They schedule you — you don't claim shifts.</p>
                                        <div className="dash-week-list">
                                            {upcomingGoalieWeeks.slice(0, 2).flatMap(w => {
                                                const statusWord = (s) => (s === 'AVAILABLE' ? 'Available' : s === 'UNAVAILABLE' ? 'Unavailable' : 'Not set');
                                                // A week with games on several nights gets a row per night.
                                                if ((w.nights || []).length > 1) {
                                                    return w.nights.map(n => (
                                                        <div key={n.date} className="dash-week-row">
                                                            <div className="dash-week-label">{statusWord(n.status)} · Week {w.week} · {fmtNight(n.date)}</div>
                                                            <div className="dash-week-btns">
                                                                <button className={`dash-week-btn${n.status === 'AVAILABLE' ? ' is-avail' : ''}`} disabled={busy === n.date} onClick={() => setNightAvail(n.date, n.status === 'AVAILABLE' ? null : 'AVAILABLE')}>Available</button>
                                                                <button className={`dash-week-btn${n.status === 'UNAVAILABLE' ? ' is-unavail' : ''}`} disabled={busy === n.date} onClick={() => setNightAvail(n.date, n.status === 'UNAVAILABLE' ? null : 'UNAVAILABLE')}>Unavailable</button>
                                                            </div>
                                                        </div>
                                                    ));
                                                }
                                                return [(
                                                    <div key={w.week} className="dash-week-row">
                                                        <div className="dash-week-label">{statusWord(w.status)} · Week {w.week}</div>
                                                        <div className="dash-week-btns">
                                                            <button className={`dash-week-btn${w.status === 'AVAILABLE' ? ' is-avail' : ''}`} disabled={busy === w.week} onClick={() => setAvail(w.week, w.status === 'AVAILABLE' ? null : 'AVAILABLE')}>Available</button>
                                                            <button className={`dash-week-btn${w.status === 'UNAVAILABLE' ? ' is-unavail' : ''}`} disabled={busy === w.week} onClick={() => setAvail(w.week, w.status === 'UNAVAILABLE' ? null : 'UNAVAILABLE')}>Unavailable</button>
                                                        </div>
                                                    </div>
                                                )];
                                            })}
                                        </div>
                                        <Link to="/user/goalie-availability" className="dash-deeplink">
                                            <span>Set availability for all weeks</span>
                                            <span className="dash-deeplink-more">{upcomingGoalieWeeks.length > 2 ? `+${upcomingGoalieWeeks.length - 2} more weeks →` : 'Open →'}</span>
                                        </Link>
                                    </>
                                ) : (
                                    <>
                                        <div className="dash-col-title">Open {ROLE_LABEL[activeRole]} Slots</div>
                                        {availableOpen.length === 0 ? (
                                            <div className="dash-empty-dashed">No open {ROLE_LABEL[activeRole]} slots right now.</div>
                                        ) : (
                                            <div className="dash-commit-list">
                                                {availableOpen.map(s => (
                                                    <div key={s.slotId} className="dash-slot-row">
                                                        <div className="dash-slot-info">
                                                            <div className="dash-commit-game">{s.homeTeam} vs {s.awayTeam}</div>
                                                            {/* Refs get two slots per game, so the same matchup can list
                                                                twice; say which one this is or it reads as a duplicate. */}
                                                            <div className="dash-commit-meta">{fmtWhen(s.gameDate)}{s.rink ? ` · ${s.rink}` : ''} · {slotLabel(s)}</div>
                                                        </div>
                                                        <button className="dash-btn dash-btn--gold" disabled={busy === s.slotId} onClick={() => signup(s.slotId)}>Sign Up</button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        <Link to="/user/open-slots" className="dash-deeplink">
                                            <span>View all open slots</span>
                                            <span className="dash-deeplink-more">Open →</span>
                                        </Link>
                                        {/* The slots above are this season's. Tournament games sit in
                                            their own season, so they need their own board -- shown only
                                            while a tournament is published. */}
                                        {tournament && (
                                            <Link to="/user/open-slots/tournament" className="dash-deeplink">
                                                <span>{tournament.name} shifts</span>
                                                <span className="dash-deeplink-more">Open →</span>
                                            </Link>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Everything already played in this role — and, for scorekeepers, the way
                            back into Live Score Entry for a game nobody finalized. */}
                        <div className="dash-worked">
                            {activeRole === 'GOALIE' && goalieCareer && (() => {
                                const thisSeason = (goalieCareer.seasons || [])
                                    .find(s => Number(s.seasonId) === Number(selectedSeasonId));
                                const fmtGaa = (v) => (v != null ? v.toFixed(2) : '—');
                                return (
                                    <div className="dash-career">
                                        <div className="dash-col-title">Your Career in Net</div>
                                        <div className="dash-career-strip">
                                            <div className="dash-career-stat">
                                                <span className="dash-career-value">
                                                    {goalieCareer.wins}-{goalieCareer.losses}-{goalieCareer.ties}
                                                </span>
                                                <span className="dash-career-label">Career Record</span>
                                            </div>
                                            <div className="dash-career-stat">
                                                <span className="dash-career-value">{fmtGaa(goalieCareer.gaa)}</span>
                                                <span className="dash-career-label">Career GAA</span>
                                            </div>
                                            <div className="dash-career-stat">
                                                <span className="dash-career-value">{goalieCareer.gp}</span>
                                                <span className="dash-career-label">Games Played</span>
                                            </div>
                                            <div className="dash-career-stat">
                                                <span className="dash-career-value">{goalieCareer.shutouts}</span>
                                                <span className="dash-career-label">Shutouts</span>
                                            </div>
                                        </div>
                                        <p className="dash-col-note dash-career-note">
                                            {thisSeason
                                                ? `This season: ${thisSeason.wins}-${thisSeason.losses}-${thisSeason.ties} · ${fmtGaa(thisSeason.gaa)} GAA`
                                                : 'No completed games yet this season'}
                                            {goalieCareer.seasonsPlayed > 0 && ` · ${goalieCareer.seasonsPlayed} season${goalieCareer.seasonsPlayed === 1 ? '' : 's'} in net`}
                                            {' · regular season and playoffs only'}
                                        </p>
                                    </div>
                                );
                            })()}

                            <div className="dash-col-title">
                                {activeRole === 'GOALIE' ? 'Games You’ve Played' : 'Games You’ve Worked'}
                            </div>
                            <p className="dash-col-note">
                                {playedGames.length === 0
                                    ? `No ${ROLE_LABEL[activeRole].toLowerCase()} games played yet this season.`
                                    : `${playedGames.length} game${playedGames.length === 1 ? '' : 's'} this season`}
                                {gamesAhead > 0 && ` · ${gamesAhead} still to come`}
                            </p>

                            {activeRole === 'SCOREKEEPER' && unscoredGames.length > 0 && (
                                <div className="dash-worked-alert">
                                    {unscoredGames.length === 1
                                        ? 'One game you worked has no final score yet. Open it and enter'
                                        : `${unscoredGames.length} games you worked have no final score yet. Open them and enter`}
                                    {' '}the goals whenever you get a chance — nothing expires.
                                </div>
                            )}

                            {historyGames.length === 0 ? (
                                <div className="dash-empty-dashed">
                                    {activeRole === 'SCOREKEEPER'
                                        ? 'Games you scorekeep show up here once they’ve been played, and stay reachable.'
                                        : `Games you ${activeRole === 'GOALIE' ? 'play in net' : 'referee'} show up here once they’ve been played.`}
                                </div>
                            ) : (
                                <>
                                    <div className="dash-commit-list">
                                        {visibleHistory.map(g => {
                                            const done = g.status === 'completed';
                                            const slot = myGameSlot(g);
                                            const isSk = activeRole === 'SCOREKEEPER';
                                            // Goalies get the result from their own net; everyone
                                            // else gets the plain final.
                                            let badge, badgeCls;
                                            if (!done) {
                                                badge = isSk ? 'Needs Scores' : 'No Result Posted';
                                                badgeCls = isSk ? 'pending' : 'signed';
                                            } else if (activeRole === 'GOALIE') {
                                                const inHomeNet = Number(g.goalie1Id) === myId;
                                                const mine = (inHomeNet ? g.homeScore : g.awayScore) ?? 0;
                                                const opp = (inHomeNet ? g.awayScore : g.homeScore) ?? 0;
                                                badge = `${mine > opp ? 'Won' : mine < opp ? 'Lost' : 'Tied'} ${mine}–${opp}`;
                                                badgeCls = 'signed';
                                            } else {
                                                badge = `Final ${g.homeScore ?? 0}–${g.awayScore ?? 0}`;
                                                badgeCls = isSk ? 'confirmed' : 'signed';
                                            }
                                            return (
                                                <div key={g.id} className="dash-commit-card">
                                                    <div className="dash-commit-top">
                                                        <span className="dash-commit-game">
                                                            {teamName(g.homeTeamId)} vs {teamName(g.awayTeamId)}
                                                        </span>
                                                        <span className={`dash-commit-status dash-commit-status--${badgeCls}`}>
                                                            {badge}
                                                        </span>
                                                    </div>
                                                    <div className="dash-commit-meta">
                                                        {fmtWhen(g.gameDate)}{g.rink ? ` · ${g.rink}` : ''}{g.week != null ? ` · Week ${g.week}` : ''}
                                                        {slot ? ` · ${slot}` : ''}
                                                    </div>
                                                    {/* Scorekeepers can still edit; everyone else just gets the recap. */}
                                                    {isSk ? (
                                                        <div className="dash-drop-row">
                                                            <button
                                                                className={`dash-btn dash-btn--${done ? 'ghost' : 'gold'}`}
                                                                onClick={() => navigate(`/scorekeeper/game/${g.id}`)}
                                                            >
                                                                {done ? 'View Score Sheet →' : 'Enter Score →'}
                                                            </button>
                                                        </div>
                                                    ) : done && (
                                                        <div className="dash-drop-row">
                                                            <button
                                                                className="dash-btn dash-btn--ghost"
                                                                onClick={() => navigate(`/game/${g.id}/recap`, { state: { from: '/dashboard', backLabel: 'Dashboard' } })}
                                                            >
                                                                Game Recap →
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {historyGames.length > 4 && (
                                        <button className="dash-worked-toggle" onClick={() => setShowAllWorked(v => !v)}>
                                            {showAllWorked ? 'Show fewer' : `Show all ${historyGames.length} games`}
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {/* ── TEAM MANAGEMENT ── */}
            {isGM && (
                <section id="team" className="dash-zone">
                    <div className="obi-container">
                        <div className="dash-team-editor">
                            <GMTeam key={selectedSeasonId} onGameDay={setHasGameDay} onRenamed={teamRenamed}
                                playerAnswers={attendance.saves} onAnswered={attendance.reload} />
                        </div>
                    </div>
                </section>
            )}

            {/* ── GOALIE STATS (read-only) ── */}
            {(isGM || isAdmin) && (
                <section id="goalie-stats" className="dash-zone dash-zone--alt">
                    <div className="obi-container">
                        <div className="obi-sectiontip-row">
                            <h2 className="dash-zone-h2">Goalie Stats</h2>
                            <SectionTip id="goalie-stats" section="Goalie Stats" {...GOALIE_STATS_TIP} />
                            <span className="gp-readonly-pill">Read-Only</span>
                        </div>
                        <p className="dash-zone-intro">
                            Season GAA, recent form, and the Goalie Coordinator&apos;s rating for every rostered goalie.
                            Ratings are set by the coordinator.
                        </p>
                        <GoalieStatsPanel key={selectedSeasonId} seasonId={selectedSeasonId} canEdit={false} />
                    </div>
                </section>
            )}

            {/* ── CHICKEN LICKS ── */}
            <ChickenLicksSection key={selectedSeasonId} seasonId={selectedSeasonId} openOrders={clOrders} onRefresh={loadChickenLicks} />

            {profileOpen && dash?.playerId && (
                <PlayerProfileCard
                    playerId={dash.playerId}
                    onClose={() => {
                        setProfileOpen(false);
                        // The card may have changed the avatar preference or photo; re-pull the banner data.
                        setAttempt(n => n + 1);
                    }}
                />
            )}
        </div>
    );
}

function TeamChip({ id, teamById }) {
    const t = teamById(id);
    const color = resolveTeamColor(t?.teamColor);
    return (
        <Link to={`/teams/${id}`} className="dash-team-chip">
            <span className="dash-team-dot" style={{ background: color }} />
            <span>{t?.name || 'TBD'}</span>
        </Link>
    );
}
