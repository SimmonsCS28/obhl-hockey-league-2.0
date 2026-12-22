import { useEffect, useMemo, useState } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import api, { request } from '../services/api';
import { leagueRules, penaltyLengths, rulesForGame } from './livescore/gameRules';
import ChocolateMilkPicker from './livescore/ChocolateMilkPicker';
import './LiveScoreEntry.css';

const PENALTY_TYPES = [
    "Boarding", "Body Check", "Broken Stick", "Butt-ending", "Charging",
    "Check from Behind", "Cross-checking", "Delay of Game", "Elbowing",
    "Equipment Violation", "Face-off Interference", "Fighting", "Game Misconduct",
    "Goaltender Interference", "Grabbing Facemask", "Head Contact", "Head-butting",
    "High-sticking", "Holding", "Hooking", "Illegal Stick", "Instigator",
    "Interference", "Kicking", "Kneeing", "Leaving Bench", "Leaving Penalty Bench",
    "Match Penalty", "Misconduct", "Roughing", "Slashing", "Slew Footing",
    "Spearing", "Throwing Stick", "Tripping", "Unnecessary Roughness",
    "Unsportsmanlike Conduct"
];

const PENALTY_LENGTH_OPTIONS = penaltyLengths.map(({ clock, lengths }) => (
    <optgroup key={clock} label={clock}>
        {lengths.map(([minutes, name]) => <option key={minutes} value={minutes}>{minutes} min ({name})</option>)}
    </optgroup>
));

function LiveScoreEntry(props) {
    const {
        game: propGame,
        onBack,
        onGameUpdated,
        onDirtyChange,
        hasPendingNavigation,
        onNavigate,
        onNavigateCancel,
        embedded = false,
        readOnly: publicView = false,
        // Defaults to the league's three-by-twenty model, so all four existing call sites behave
        // exactly as before. Tournament callers pass rulesForGame(game, tournament).
        rules: rulesProp = null
    } = props;
    const { gameId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();

    const [game, setGame] = useState(propGame || null);
    const accessGameId = String(propGame?.id ?? gameId ?? '');
    const accessUserId = user?.id;
    const [scoringGrant, setScoringGrant] = useState(null);
    useEffect(() => {
        if (publicView || !accessGameId || !accessUserId) return;
        let current = true;
        const verify = () => request(`/games/${accessGameId}/scoring-access`).then(({canScore}) => {
            if (current) setScoringGrant(canScore ? { gameId:accessGameId, userId:accessUserId } : null);
        }).catch(() => { if (current) setScoringGrant(null); });
        verify();
        window.addEventListener('focus', verify);
        return () => { current = false; window.removeEventListener('focus', verify); };
    }, [publicView, accessGameId, accessUserId]);
    const readOnly = publicView || scoringGrant?.gameId !== accessGameId || scoringGrant?.userId !== accessUserId;
    const isAdmin = !readOnly;

    // Derived from the loaded game so a tournament game gets its own period model even when the
    // caller did not pass one — the scorekeeper opens these by URL, not only from a tournament page.
    // Memoised so helpers built from it are stable and effects do not re-run every render.
    const rules = useMemo(
        () => rulesProp || rulesForGame(game) || leagueRules,
        [rulesProp, game]);
    const [loading, setLoading] = useState(!propGame);
    // Prev/next-game schedule nav (read-only public view only — see effect below)
    const [seasonGames, setSeasonGames] = useState([]);

    const [homeScore, setHomeScore] = useState(game?.homeScore || 0);
    const [awayScore, setAwayScore] = useState(game?.awayScore || 0);
    const [events, setEvents] = useState([]);
    const [players, setPlayers] = useState([]);
    const [showGoalForm, setShowGoalForm] = useState(false);
    const [showPenaltyForm, setShowPenaltyForm] = useState(false);
    const [gameFinalized, setGameFinalized] = useState(game?.status === 'completed');
    // Whether the game has been marked live (status !== 'scheduled') — drives the
    // Start Game banner. Scheduled is the only "not started" state; completed counts
    // as started since it was live at some point.
    const [gameStarted, setGameStarted] = useState(game?.status && game.status !== 'scheduled');
    const [isStarting, setIsStarting] = useState(false);

    // Maps the backend's integer period to the stepper's string labels.
    const periodIntToLabel = (p) => rules.intToLabel(p);

    // Global period stepper — 1 / 2 / 3 / OT — sets the period for new goals & penalties.
    const [currentPeriod, setCurrentPeriod] = useState(() => periodIntToLabel(game?.period));

    // Goal modal state (two steps: 'scorer' → 'assist')
    const [goalTeam, setGoalTeam] = useState('home');
    const [goalStep, setGoalStep] = useState('scorer');
    const [goalScorer, setGoalScorer] = useState('');
    const [goalAssist1, setGoalAssist1] = useState('');
    const [goalAssist2, setGoalAssist2] = useState('');
    const [goalClock, setGoalClock] = useState('');
    const [goalTimeError, setGoalTimeError] = useState('');
    const [goalBlockMsg, setGoalBlockMsg] = useState('');
    const [goalLimitWarning, setGoalLimitWarning] = useState(null);

    // Penalty modal state
    const [penaltyTeam, setPenaltyTeam] = useState('home');
    const [penaltyPlayer, setPenaltyPlayer] = useState('');
    // The length the scorekeeper picked, or null to follow the clock (see newPenaltyMinutes).
    const [penaltyMinutes, setPenaltyMinutes] = useState(null);
    const [penaltyDescription, setPenaltyDescription] = useState('');
    const [penaltyOtherDescription, setPenaltyOtherDescription] = useState('');
    const [penaltyClock, setPenaltyClock] = useState('');
    const [penaltyTimeError, setPenaltyTimeError] = useState('');

    // Edit Event modal state — dedicated single-screen editor for an already-logged
    // goal/penalty (reached by clicking its row in the feed), separate from the
    // add-goal/add-penalty flow above.
    const [showEditEventModal, setShowEditEventModal] = useState(false);
    const [editEvent, setEditEvent] = useState(null);
    const [editPeriod, setEditPeriod] = useState('1');
    const [editTime, setEditTime] = useState('');
    const [editTimeError, setEditTimeError] = useState('');
    const [editGoalScorer, setEditGoalScorer] = useState('');
    const [editGoalAssist1, setEditGoalAssist1] = useState('');
    const [editGoalAssist2, setEditGoalAssist2] = useState('');
    const [editPenPlayer, setEditPenPlayer] = useState('');
    const [editPenDescription, setEditPenDescription] = useState('');
    const [editPenOtherDescription, setEditPenOtherDescription] = useState('');
    const [editPenMinutes, setEditPenMinutes] = useState(2);
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    const [showFinalizeModal, setShowFinalizeModal] = useState(false);
    const [isFinalizing, setIsFinalizing] = useState(false);
    const [showSuccessMessage, setShowSuccessMessage] = useState(false);

    // Unfinalize tracking
    const [showUnfinalizeModal, setShowUnfinalizeModal] = useState(false);
    const [isUnfinalizing, setIsUnfinalizing] = useState(false);

    // Penalty validation and alerts
    const [showPenaltyAlert, setShowPenaltyAlert] = useState(false);
    const [penaltyAlertData, setPenaltyAlertData] = useState(null);
    const [ejectedPlayers, setEjectedPlayers] = useState([]);

    // OT tracking for tied games
    const [endedInOT, setEndedInOT] = useState(false);

    // Forfeit tracking — id of the team that forfeited, or null if no forfeit
    const [forfeitTeamId, setForfeitTeamId] = useState(game?.forfeitTeamId || null);

    // Unsaved changes tracking
    const [isDirty, setIsDirty] = useState(false);
    const [showUnsavedModal, setShowUnsavedModal] = useState(false);
    const [savingDraft, setSavingDraft] = useState(false);
    const [showSaveSuccess, setShowSaveSuccess] = useState(false);

    // Block navigation if dirty
    const blocker = useBlocker(
        () =>
            isDirty && !gameFinalized
    );

    useEffect(() => {
        if (blocker.state === "blocked") {
            setShowUnsavedModal(true);
        }
    }, [blocker.state]);

    // Sync dirty state to parent
    useEffect(() => {
        if (onDirtyChange) {
            onDirtyChange(isDirty && !gameFinalized);
        }
    }, [isDirty, gameFinalized, onDirtyChange]);

    // React to parent navigation request
    useEffect(() => {
        if (hasPendingNavigation && isDirty) {
            setShowUnsavedModal(true);
        }
    }, [hasPendingNavigation, isDirty]);

    // Load game from route parameter if not passed as prop
    useEffect(() => {
        const loadGame = async () => {
            if (!propGame && gameId) {
                try {
                    setLoading(true);
                    // Load game and teams in parallel
                    const [gameData, teamsData] = await Promise.all([
                        api.getGame(gameId),
                        api.getTeams()
                    ]);

                    // Enrich game with team names and colors
                    const homeTeam = teamsData.find(t => t.id === gameData.homeTeamId);
                    const awayTeam = teamsData.find(t => t.id === gameData.awayTeamId);

                    const enrichedGame = {
                        ...gameData,
                        homeTeamName: homeTeam?.name || `Team ${gameData.homeTeamId}`,
                        awayTeamName: awayTeam?.name || `Team ${gameData.awayTeamId}`,
                        homeTeamColor: homeTeam?.teamColor || '#6b7280',
                        awayTeamColor: awayTeam?.teamColor || '#6b7280'
                    };

                    setGame(enrichedGame);
                    setHomeScore(enrichedGame.homeScore || 0);
                    setAwayScore(enrichedGame.awayScore || 0);
                    setGameFinalized(enrichedGame.status === 'completed');
                    setGameStarted(enrichedGame.status && enrichedGame.status !== 'scheduled');
                    setCurrentPeriod(rulesForGame(enrichedGame).intToLabel(enrichedGame.period));
                    setForfeitTeamId(enrichedGame.forfeitTeamId || null);
                } catch (error) {
                    console.error('Error loading game:', error);
                } finally {
                    setLoading(false);
                }
            }
        };
        loadGame();
    }, [propGame, gameId]);

    useEffect(() => {
        if (game) {
            loadPlayers();
            loadEvents();
        }
    }, [game]);

    // Read-only public view: fetch the season's schedule for the Previous/Next Game
    // nav, matching GamePreview/GameRecap. Skipped for the scorekeeper/embedded flow.
    useEffect(() => {
        if (!readOnly || !game?.seasonId) return;
        api.getGames(game.seasonId).then(setSeasonGames).catch(() => setSeasonGames([]));
    }, [readOnly, game?.seasonId]);

    // Read-only public view: poll for score/period/status/event updates so the page
    // reflects what the scorekeeper is entering live, without a websocket. Stops once
    // the game is finalized — nothing left to change at that point.
    useEffect(() => {
        if (!readOnly || !game || gameFinalized) return;
        const interval = setInterval(async () => {
            try {
                const fresh = await api.getGame(game.id);
                if (fresh) {
                    setHomeScore(fresh.homeScore || 0);
                    setAwayScore(fresh.awayScore || 0);
                    setCurrentPeriod(periodIntToLabel(fresh.period));
                    setGameFinalized(fresh.status === 'completed');
                }
                await loadEvents();
            } catch (error) {
                console.error('Error refreshing live game:', error);
            }
        }, 10000);
        return () => clearInterval(interval);
    }, [readOnly, game?.id, gameFinalized]); // eslint-disable-line react-hooks/exhaustive-deps

    // Resolve player names in loaded events and update goal counts.
    // Gate retries on `playerResolved` (not just `player` being truthy) — an event that
    // fell back to "Unknown" because `players` hadn't loaded the right roster yet must
    // keep retrying on the next players/events update instead of locking in permanently.
    // (Previously any resolution, including the "Unknown" fallback, set `player` to a
    // truthy value and stopped the retry forever — this is what scorekeepers were seeing
    // as a goal scorer stuck on "Unknown".)
    useEffect(() => {
        if (players.length > 0 && events.length > 0) {
            const needsResolution = events.some(e => e.backendId && !e.playerResolved);
            if (needsResolution) {
                let changed = false;
                const resolvedEvents = events.map(event => {
                    if (!event.backendId || event.playerResolved) return event;

                    const player = players.find(p => Number(p.id) === Number(event.playerId));
                    const assist1 = event.assist1PlayerId
                        ? players.find(p => Number(p.id) === Number(event.assist1PlayerId))
                        : null;
                    const assist2 = event.assist2PlayerId
                        ? players.find(p => Number(p.id) === Number(event.assist2PlayerId))
                        : null;

                    const playerName = player ? formatPlayerLabel(player) : event.description || 'Unknown';
                    const assist1Name = formatPlayerLabel(assist1);
                    const assist2Name = formatPlayerLabel(assist2);

                    const assists = [assist1Name, assist2Name].filter(Boolean);

                    // Only a real match marks this event as done; an "Unknown" fallback is
                    // shown but left retryable so a late-arriving correct roster can fix it.
                    if (player || playerName !== event.player) changed = true;

                    return {
                        ...event,
                        player: playerName,
                        scorer: playerName,
                        assists: assists,
                        minutes: event.penaltyMinutes,
                        assist1: assist1Name, // Keep backward compat if needed
                        assist2: assist2Name,
                        playerResolved: !!player
                    };
                });

                if (changed) {
                    setEvents(resolvedEvents);

                    // Update goalsInGame counts from loaded events
                    const goalCounts = {};
                    resolvedEvents.filter(e => e.type === 'goal').forEach(event => {
                        if (event.playerId) {
                            goalCounts[event.playerId] = (goalCounts[event.playerId] || 0) + 1;
                        }
                    });

                    if (Object.keys(goalCounts).length > 0) {
                        setPlayers(prevPlayers => prevPlayers.map(p => ({
                            ...p,
                            goalsInGame: goalCounts[p.id] || 0
                        })));
                    }
                }
            }
        }
    }, [players, events]);

    // Warn on browser close/refresh if there are unsaved changes
    useEffect(() => {
        const handleBeforeUnload = (e) => {
            if (isDirty && !gameFinalized) {
                e.preventDefault();
                e.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty, gameFinalized]);

    // Shared so freshly-added events and events reloaded from the backend render identically
    const formatPlayerLabel = (player) => {
        if (!player) return '';
        return player.jerseyNumber ? `#${player.jerseyNumber} ${player.name}` : player.name;
    };

    const loadPlayers = async () => {
        try {
            // A tournament bracket game exists before its teams are known — homeTeamId and
            // awayTeamId stay null until the group stage seeds it. Asking stats-service for
            // teamId=null is a 400, so skip the side that has no team yet rather than firing a
            // request that cannot succeed. League games always have both.
            const rosterFor = (teamId) => (teamId
                ? api.getPlayers({ teamId, seasonId: game.seasonId })
                : Promise.resolve([]));

            const [homePlayers, awayPlayers] = await Promise.all([
                rosterFor(game.homeTeamId),
                rosterFor(game.awayTeamId),
            ]);

            const mappedHome = homePlayers.map(p => ({ ...p, teamId: game.homeTeamId }));
            const mappedAway = awayPlayers.map(p => ({ ...p, teamId: game.awayTeamId }));

            // Add goalsInGame tracking and full name for each player
            const allPlayers = [...mappedHome, ...mappedAway].map(player => ({
                ...player,
                name: `${player.firstName || ''} ${player.lastName || ''}`.trim() || 'Unknown',
                goalsInGame: 0 // Initialize goal count for this game
            }));

            setPlayers(allPlayers);
        } catch (error) {
            console.error('Error loading players:', error);
            setPlayers([]);
        }
    };

    const loadEvents = async () => {
        try {
            const backendEvents = await api.getGameEvents(game.id);
            if (backendEvents && backendEvents.length > 0) {
                // Map backend events back to the frontend format
                const mappedEvents = backendEvents.map((be) => {
                    const isHome = Number(be.teamId) === Number(game.homeTeamId);
                    const teamSide = isHome ? 'home' : 'away';

                    
                    const timeStr = `${String(be.timeMinutes || 0).padStart(2, '0')}:${String(be.timeSeconds || 0).padStart(2, '0')}`;

                    return {
                        id: be.id,
                        backendId: be.id,
                        type: be.eventType,
                        period: rules.intToLabel(be.period),
                        time: timeStr,
                        team: teamSide,
                        teamName: isHome ? game.homeTeamName : game.awayTeamName,
                        playerId: be.playerId,
                        player: '', // For penalty/goal (raw name if needed)
                        scorer: '', // For goal
                        assists: [], // For goal (Must be array)
                        minutes: be.penaltyMinutes, // For penalty
                        assist1PlayerId: be.assist1PlayerId,
                        assist2PlayerId: be.assist2PlayerId,
                        description: be.description,
                        penaltyMinutes: be.penaltyMinutes
                    };
                });

                setEvents(mappedEvents);

                // Recalculate scores from events to ensure consistency
                const homeGoals = mappedEvents.filter(e => e.type === 'goal' && e.team === 'home').length;
                const awayGoals = mappedEvents.filter(e => e.type === 'goal' && e.team === 'away').length;

                // Update score state
                setHomeScore(homeGoals);
                setAwayScore(awayGoals);
            }
        } catch (error) {
            console.error('Error loading events:', error);
        }
    };

    const getTeamPlayers = (team) => {
        const teamId = team === 'home' ? game.homeTeamId : game.awayTeamId;
        return players
            .filter(p => Number(p.teamId) === Number(teamId))
            .sort((a, b) => {
                // Sort numerically by jersey number
                const jerseyA = parseInt(a.jerseyNumber) || 999;
                const jerseyB = parseInt(b.jerseyNumber) || 999;
                return jerseyA - jerseyB;
            });
    };

    const checkGoalLimit = (playerId) => {
        const player = players.find(p => p.id === parseInt(playerId));
        if (!player) return null;

        const goalLimit = player.skillRating >= 9 ? 2 : 3;
        const goalsScored = player.goalsInGame;
        // Free-goal exception: a team trailing by 3+ has its skill caps lifted
        // ("Limits Suspended") until it climbs back within 2.
        const ownScore = goalTeam === 'home' ? homeScore : awayScore;
        const oppScore = goalTeam === 'home' ? awayScore : homeScore;
        const deficit = oppScore - ownScore;
        const limitsSuspended = deficit >= 3;

        if (limitsSuspended) {
            return {
                allowed: true,
                message: `✅ Limits Suspended — team trails by ${deficit}, goal caps lifted`,
                type: 'success'
            };
        }

        if (goalsScored >= goalLimit) {
            return {
                allowed: false,
                message: `❌ #${player.jerseyNumber || ''} ${player.name} (skill ${player.skillRating}) is capped at ${goalLimit} goals. Team must trail by 3+ to exceed.`,
                type: 'error'
            };
        }

        if (goalsScored === goalLimit - 1) {
            return {
                allowed: true,
                message: `⚠️ Warning: This is player's final goal (${goalsScored + 1}/${goalLimit})`,
                type: 'warning'
            };
        }

        return {
            allowed: true,
            message: `✅ Goal allowed (${goalsScored + 1}/${goalLimit} goals)`,
            type: 'success'
        };
    };

    // Clock time is a countdown (MM:SS) capped per period: 20:00 in regulation, 5:00 in OT.
    const periodMaxMin = (period) => rules.maxMinutes(period);

    // Auto-insert the colon as digits are typed: "123" -> "1:23", "1234" -> "12:34".
    const fmtClock = (str) => {
        const d = String(str || '').replace(/\D/g, '').slice(0, 4);
        return d.length <= 2 ? d : d.slice(0, d.length - 2) + ':' + d.slice(-2);
    };

    // Validate MM:SS against the period cap; returns a normalized "M:SS" or null.
    const parseTime = (str, period) => {
        const m = String(str || '').trim().match(/^(\d{1,2}):(\d{1,2})$/);
        if (!m) return null;
        const mm = +m[1], ss = +m[2];
        if (ss > 59) return null;
        if (mm * 60 + ss > periodMaxMin(period) * 60) return null;
        return mm + ':' + String(ss).padStart(2, '0');
    };

    const periodCapLabel = (period) => `${periodMaxMin(period)}:00`;

    const newPenaltyMinutes = penaltyMinutes ?? rules.minorMinutes(
        currentPeriod, parseTime(penaltyClock, currentPeriod), Math.abs(homeScore - awayScore));

    // Goal/penalty creation already flips the backend game status to in_progress
    // (GameEventService.createEvent) — this just keeps local UI state (the Start Game
    // banner, the parent's game list) in sync without a second round-trip.
    const markGameStarted = () => {
        if (gameStarted) return;
        setGameStarted(true);
        if (onGameUpdated) onGameUpdated({ ...game, status: 'in_progress' });
    };

    // Brief "Saved" confirmation for actions that persist immediately (goal/penalty
    // add, event edit, period change) — shorter than the manual-save toast since
    // these can fire in quick succession during live scoring.
    const flashAutoSaved = () => {
        setShowSaveSuccess(true);
        setTimeout(() => setShowSaveSuccess(false), 1400);
    };

    const handleAddGoal = async (e) => {
        e.preventDefault();

        if (goalLimitWarning && !goalLimitWarning.allowed) {
            alert('Cannot add goal - player has reached goal limit!');
            return;
        }

        const clock = parseTime(goalClock, currentPeriod);
        if (!clock) {
            setGoalTimeError(`Enter a valid clock time (MM:SS, up to ${periodCapLabel(currentPeriod)}).`);
            return;
        }

        const scorer = players.find(p => p.id === parseInt(goalScorer));
        const assist1 = goalAssist1 ? players.find(p => p.id === parseInt(goalAssist1)) : null;
        const assist2 = goalAssist2 ? players.find(p => p.id === parseInt(goalAssist2)) : null;

        const newEvent = {
            id: Date.now(),
            type: 'goal',
            team: goalTeam,
            period: currentPeriod,
            time: clock,
            scorer: formatPlayerLabel(scorer),
            scorerId: scorer.id,
            assists: [formatPlayerLabel(assist1), formatPlayerLabel(assist2)].filter(Boolean),
            assist1Id: assist1?.id || null,
            assist2Id: assist2?.id || null,
            playerResolved: true
        };

        // Add new event
        setEvents([...events, newEvent]);

        // Update score
        if (goalTeam === 'home') {
            setHomeScore(homeScore + 1);
        } else {
            setAwayScore(awayScore + 1);
        }

        // Update player goal count
        const updatedPlayers = players.map(p =>
            p.id === scorer.id ? { ...p, goalsInGame: p.goalsInGame + 1 } : p
        );
        setPlayers(updatedPlayers);

        // Auto-save event to backend — no isDirty/manual-save needed on success, this
        // already persists. On failure, fall back to the manual Save Changes flow so
        // the unsaved-changes safety net (nav blocker, beforeunload) still applies.
        const saved = await saveEventToBackend(newEvent);
        if (saved) {
            setIsDirty(false);
            markGameStarted();
            flashAutoSaved();
        } else {
            setIsDirty(true);
        }

        resetGoalForm();
    };

    const handleAddPenalty = async (e) => {
        e.preventDefault();

        const player = players.find(p => p.id === parseInt(penaltyPlayer));
        if (!player) {
            setPenaltyTimeError('Select a player for the penalty.');
            return;
        }

        // Check if player is ejected
        if (ejectedPlayers.includes(player.id)) {
            alert('This player has been ejected and cannot receive more penalties.');
            return;
        }

        const clock = parseTime(penaltyClock, currentPeriod);
        if (!clock) {
            setPenaltyTimeError(`Enter a valid clock time (MM:SS, up to ${periodCapLabel(currentPeriod)}).`);
            return;
        }

        // Validate penalty for ejection/suspension
        try {
            const validation = await api.validatePenalty(player.id, game.id, player.teamId);

            // If ejection or suspension, show alert modal
            if (validation.shouldEject) {
                setPenaltyAlertData({
                    player: player.name,
                    ...validation
                });
                setShowPenaltyAlert(true);

                // Mark player as ejected
                setEjectedPlayers([...ejectedPlayers, player.id]);

                // Wait for user to acknowledge before continuing
                // The penalty will still be added after acknowledgment
            }
        } catch (error) {
            console.error('Error validating penalty:', error);
        }

        const finalDescription = penaltyDescription === 'Other' ? penaltyOtherDescription : penaltyDescription;

        const newEvent = {
            id: Date.now(),
            type: 'penalty',
            team: penaltyTeam,
            period: currentPeriod,
            time: clock,
            player: formatPlayerLabel(player),
            playerId: player.id,
            minutes: newPenaltyMinutes,
            description: finalDescription,
            playerResolved: true
        };

        setEvents([...events, newEvent]);
        // Auto-save event to backend — see handleAddGoal for why isDirty isn't set here.
        const saved = await saveEventToBackend(newEvent);
        if (saved) {
            setIsDirty(false);
            markGameStarted();
            flashAutoSaved();
        } else {
            setIsDirty(true);
        }

        resetPenaltyForm();
    };

    // Shared DTO shape for both creating and updating a backend game event
    const buildEventDto = (event) => {
        const [minutes, seconds] = event.time.split(':').map(Number);

        return {
            teamId: event.team === 'home' ? game.homeTeamId : game.awayTeamId,
            eventType: event.type,
            period: rules.labelToInt(event.period),
            timeMinutes: minutes,
            timeSeconds: seconds,
            description: event.description || null,
            // Map fields based on event type
            playerId: event.type === 'goal' ? event.scorerId : event.playerId,
            assist1PlayerId: event.type === 'goal' ? event.assist1Id : null,
            assist2PlayerId: event.type === 'goal' ? event.assist2Id : null,
            penaltyMinutes: event.type === 'penalty' ? event.minutes : null
        };
    };

    const saveEventToBackend = async (event) => {
        try {
            const eventDto = { gameId: game.id, ...buildEventDto(event) };
            const created = await api.saveGameEvent(game.id, eventDto);
            // Attach the real backend id so this event can be updated/deleted without a reload
            if (created && created.id) {
                setEvents(prev => prev.map(e => e.id === event.id ? { ...e, backendId: created.id } : e));
            }
            return true;
        } catch (error) {
            console.error('Error saving event:', error);
            alert('Failed to save event to backend. It will remain locally until page refresh.');
            // Note: We don't remove it from local state so user doesn't lose data
            // In a real app we might mark it as "unsaved" in UI
            return false;
        }
    };

    const updateEventOnBackend = async (event) => {
        if (!event.backendId) return true; // never made it to the backend in the first place — nothing to update there
        try {
            await api.updateGameEvent(game.id, event.backendId, buildEventDto(event));
            return true;
        } catch (error) {
            console.error('Error updating event:', error);
            alert('Failed to save your changes to the server. Please try again.');
            return false;
        }
    };

    // Their penalty was entered by mistake, so they can be given another one. The server
    // counts what is saved and ejects them again if they are still over the limit.
    const letBackIn = (playerId) => setEjectedPlayers(prev => prev.filter(id => id !== playerId));

    // Opens the dedicated Edit Event modal for a previously-logged goal/penalty,
    // pre-filled from that event's current values.
    const handleEditEvent = (event) => {
        if (gameFinalized) {
            alert('Game is finalized. Cannot edit events.');
            return;
        }

        setEditEvent(event);
        setEditPeriod(event.period);
        setEditTime(event.time || '');
        setEditTimeError('');
        setConfirmingDelete(false);

        if (event.type === 'goal') {
            // Locally-added events use scorerId/assist1Id/assist2Id; events loaded from the
            // backend use playerId/assist1PlayerId/assist2PlayerId — accept either shape.
            const eventScorerId = event.scorerId ?? event.playerId;
            const eventAssist1Id = event.assist1Id ?? event.assist1PlayerId;
            const eventAssist2Id = event.assist2Id ?? event.assist2PlayerId;
            setEditGoalScorer(eventScorerId?.toString() || '');
            setEditGoalAssist1(eventAssist1Id?.toString() || '');
            setEditGoalAssist2(eventAssist2Id?.toString() || '');
        } else {
            setEditPenPlayer(event.playerId?.toString() || '');
            setEditPenMinutes(event.minutes);
            if (event.description && !PENALTY_TYPES.includes(event.description)) {
                setEditPenDescription('Other');
                setEditPenOtherDescription(event.description);
            } else {
                setEditPenDescription(event.description || '');
                setEditPenOtherDescription('');
            }
        }

        setShowEditEventModal(true);
    };

    const closeEditEventModal = () => {
        setShowEditEventModal(false);
        setConfirmingDelete(false);
    };

    // Editing a previously-committed event is a correction tool, not a re-run of the
    // add-flow's skill-cap/goal-limit validation — deliberately not re-checked here.
    const saveEditEvent = async () => {
        const clock = parseTime(editTime, editPeriod);
        if (!clock) {
            setEditTimeError(`Enter a valid clock time (MM:SS, up to ${periodCapLabel(editPeriod)}).`);
            return;
        }

        const roster = getTeamPlayers(editEvent.team);
        let updatedEvent;

        if (editEvent.type === 'goal') {
            const scorer = roster.find(p => p.id === parseInt(editGoalScorer));
            const assist1 = editGoalAssist1 ? roster.find(p => p.id === parseInt(editGoalAssist1)) : null;
            const assist2 = editGoalAssist2 ? roster.find(p => p.id === parseInt(editGoalAssist2)) : null;
            updatedEvent = {
                ...editEvent,
                period: editPeriod,
                time: clock,
                scorer: formatPlayerLabel(scorer),
                scorerId: scorer?.id,
                playerId: scorer?.id,
                assists: [formatPlayerLabel(assist1), formatPlayerLabel(assist2)].filter(Boolean),
                assist1Id: assist1?.id || null,
                assist2Id: assist2?.id || null,
                assist1PlayerId: assist1?.id || null,
                assist2PlayerId: assist2?.id || null,
                playerResolved: true
            };
        } else {
            const player = roster.find(p => p.id === parseInt(editPenPlayer));
            const finalDescription = editPenDescription === 'Other' ? editPenOtherDescription : editPenDescription;
            updatedEvent = {
                ...editEvent,
                period: editPeriod,
                time: clock,
                player: formatPlayerLabel(player),
                playerId: player?.id,
                minutes: editPenMinutes,
                description: finalDescription,
                playerResolved: true
            };
        }

        const updatedEvents = events.map(e => e.id === editEvent.id ? updatedEvent : e);
        setEvents(updatedEvents);

        if (editEvent.type === 'goal') {
            const homeGoals = updatedEvents.filter(e => e.type === 'goal' && e.team === 'home').length;
            const awayGoals = updatedEvents.filter(e => e.type === 'goal' && e.team === 'away').length;
            setHomeScore(homeGoals);
            setAwayScore(awayGoals);
        }

        const saved = await updateEventOnBackend(updatedEvent);
        setIsDirty(!saved);
        if (saved) flashAutoSaved();
        if (editEvent.type === 'penalty' && updatedEvent.playerId !== editEvent.playerId) letBackIn(editEvent.playerId);
        setShowEditEventModal(false);
    };

    // Called once the Edit Event modal's inline confirm step has been accepted (not a
    // native confirm() — that's a plain unstyled OS dialog that clashes with this modal's
    // theme and is easy to fat-finger-dismiss on mobile). Returns true if the event was
    // actually removed (so the caller can decide whether to close the modal).
    const deleteEvent = async (event) => {
        if (gameFinalized) {
            alert('Game is finalized. Cannot delete events.');
            return false;
        }

        try {
            if (event.backendId) {
                await api.deleteGameEvent(game.id, event.backendId);
                // Reload from backend so score, goal counts, and jersey labels stay in sync
                await loadEvents();
                setIsDirty(false);
                flashAutoSaved();
            } else {
                // Event never made it to the backend (failed auto-save) — just drop it locally
                setEvents(prev => prev.filter(e => e.id !== event.id));
                if (event.type === 'goal') {
                    if (event.team === 'home') setHomeScore(prev => Math.max(0, prev - 1));
                    else setAwayScore(prev => Math.max(0, prev - 1));
                }
            }
            if (event.type === 'penalty') letBackIn(event.playerId);
            return true;
        } catch (error) {
            console.error('Error deleting event:', error);
            alert('Failed to delete event. Please try again.');
            return false;
        }
    };

    const deleteEditEvent = async () => {
        if (await deleteEvent(editEvent)) {
            setShowEditEventModal(false);
            setConfirmingDelete(false);
        }
    };

    const handleStartGame = async () => {
        setIsStarting(true);
        try {
            await api.startGame(game.id);
            setGameStarted(true);
            if (onGameUpdated) {
                onGameUpdated({ ...game, status: 'in_progress' });
            }
        } catch (error) {
            console.error('Error starting game:', error);
            alert('❌ ERROR\n\nFailed to start game. Please try again.\n\nError: ' + error.message);
        } finally {
            setIsStarting(false);
        }
    };

    const handleFinalizeGame = () => {
        // Check if there are any OT goals in the events
        const hasOTGoal = events.some(event => event.type === 'goal' && event.period === 'OT');

        // If there's an OT goal, automatically set endedInOT to true
        if (hasOTGoal) {
            setEndedInOT(true);
        } else if (homeScore === awayScore) {
            // For tied games without OT goals, default to regulation
            setEndedInOT(false);
        }

        setShowFinalizeModal(true);
    };

    const confirmFinalize = async () => {
        setIsFinalizing(true);

        try {
            // Save final score to backend with OT flag (forfeits override the score server-side)
            const finalized = await api.finalizeGame(game.id, homeScore, awayScore, endedInOT, forfeitTeamId);
            setGameFinalized(true);
            setIsDirty(false); // No longer dirty after finalize
            setShowSuccessMessage(true);
            setShowFinalizeModal(false);

            // Reflect the authoritative score (forfeits are recorded as 1-0, not whatever was on the board)
            if (finalized) {
                setHomeScore(finalized.homeScore);
                setAwayScore(finalized.awayScore);
                setEndedInOT(finalized.endedInOT);
            }

            // Update parent component with finalized game data
            if (onGameUpdated) {
                onGameUpdated({
                    ...game,
                    homeScore: finalized?.homeScore ?? homeScore,
                    awayScore: finalized?.awayScore ?? awayScore,
                    endedInOT: finalized?.endedInOT ?? endedInOT,
                    forfeitTeamId: finalized?.forfeitTeamId ?? forfeitTeamId,
                    status: 'completed'
                });
            }

            // Hide success message after 3 seconds
            setTimeout(() => {
                setShowSuccessMessage(false);
            }, 3000);
        } catch (error) {
            console.error('Error finalizing game:', error);
            alert('❌ ERROR\n\nFailed to finalize game. Please try again.\n\nError: ' + error.message);
        } finally {
            setIsFinalizing(false);
        }
    };

    const cancelFinalize = () => {
        if (!isFinalizing) setShowFinalizeModal(false);
    };

    const handleUnfinalizeClick = () => {
        setShowUnfinalizeModal(true);
    };

    const confirmUnfinalize = async () => {
        setIsUnfinalizing(true);
        try {
            await api.unfinalizeGame(game.id);
            setGameFinalized(false);
            // Unfinalizing intentionally does NOT put the game back into a live state —
            // it reverts to "scheduled" so it doesn't show as "In Progress" on the public
            // schedule until someone actively resumes scoring it.
            setGameStarted(false);
            setShowUnfinalizeModal(false);

            // Reload game info to get the proper score/status
            if (onGameUpdated) {
                onGameUpdated({
                    ...game,
                    status: 'scheduled'
                });
            }
            alert('Game has been unfinalized. You may now edit the score.');
        } catch (error) {
            console.error('Error unfinalizing game:', error);
            alert('❌ ERROR\n\nFailed to unfinalize game.\n\nError: ' + error.message);
        } finally {
            setIsUnfinalizing(false);
        }
    };

    const cancelUnfinalize = () => {
        setShowUnfinalizeModal(false);
    };

    const resetGoalForm = () => {
        setGoalScorer('');
        setGoalAssist1('');
        setGoalAssist2('');
        setGoalStep('scorer');
        setGoalClock('');
        setGoalTimeError('');
        setGoalBlockMsg('');
        setGoalLimitWarning(null);
        setShowGoalForm(false);
    };

    const resetPenaltyForm = () => {
        setPenaltyPlayer('');
        setPenaltyMinutes(null);
        setPenaltyDescription('');
        setPenaltyOtherDescription('');
        setPenaltyClock('');
        setPenaltyTimeError('');
        setShowPenaltyForm(false);
    };

    // ── Open the goal/penalty modals for a given side (period comes from the stepper) ──
    // Auto-saves to the backend immediately — the period stepper isn't gated behind
    // the manual Save Changes button like a raw score edit is.
    const stepPeriod = async (dir) => {
        const order = rules.periods;
        const i = order.indexOf(String(currentPeriod));
        const ni = Math.max(0, Math.min(order.length - 1, (i < 0 ? 0 : i) + dir));
        const nextPeriod = order[ni];
        if (nextPeriod === currentPeriod) return;

        setCurrentPeriod(nextPeriod);

        try {
            await api.updateGameScore(game.id, homeScore, awayScore, rules.labelToInt(nextPeriod));
            markGameStarted();
            flashAutoSaved();
        } catch (error) {
            console.error('Error saving period:', error);
        }
    };

    const openGoalModal = (team) => {
        setGoalTeam(team);
        setGoalStep('scorer');
        setGoalScorer('');
        setGoalAssist1('');
        setGoalAssist2('');
        setGoalClock('');
        setGoalTimeError('');
        setGoalBlockMsg('');
        setGoalLimitWarning(null);
        setShowGoalForm(true);
    };

    const openPenaltyModal = (team) => {
        setPenaltyTeam(team);
        setPenaltyPlayer('');
        setPenaltyMinutes(null);
        setPenaltyDescription('');
        setPenaltyOtherDescription('');
        setPenaltyClock('');
        setPenaltyTimeError('');
        setShowPenaltyForm(true);
    };

    // Scorer step → validate clock + goal cap, then advance to the assist step.
    const handleScorerTap = (player) => {
        const clock = parseTime(goalClock, currentPeriod);
        if (!clock) {
            setGoalTimeError(`Enter a valid clock time (MM:SS, up to ${periodCapLabel(currentPeriod)}).`);
            return;
        }
        const validation = checkGoalLimit(player.id);
        if (validation && !validation.allowed) {
            setGoalBlockMsg(validation.message);
            return;
        }
        setGoalBlockMsg('');
        setGoalScorer(String(player.id));
        setGoalAssist1('');
        setGoalAssist2('');
        setGoalLimitWarning(validation);
        setGoalStep('assist');
    };

    const saveGame = async () => {
        setSavingDraft(true);
        try {
            await api.updateGameScore(game.id, homeScore, awayScore);
            setIsDirty(false);
            // Sync with parent immediately
            if (onDirtyChange) onDirtyChange(false);
            return true;
        } catch (error) {
            console.error('Error saving game:', error);
            alert('Failed to save. Please try again.');
            return false;
        } finally {
            setSavingDraft(false);
        }
    };

    const handleManualSave = async () => {
        const success = await saveGame();
        if (success) {
            setShowSaveSuccess(true);
            setTimeout(() => setShowSaveSuccess(false), 3000);
        }
    };

    const handleSaveAndLeave = async () => {
        const success = await saveGame();
        if (!success) return;

        setShowUnsavedModal(false);

        // Navigate to the pending destination
        if (blocker.state === "blocked") {
            blocker.proceed();
        } else if (hasPendingNavigation && onNavigate) {
            onNavigate();
        } else {
            // Fallback for manual navigation
            if (onBack) onBack(); else navigate(-1);
        }
    };

    const handleDiscardChanges = () => {
        setShowUnsavedModal(false);
        if (blocker.state === "blocked") {
            blocker.proceed();
        } else if (hasPendingNavigation && onNavigate) {
            onNavigate();
        } else {
            // Manual navigation fallback
            if (onBack) onBack(); else navigate(-1);
        }
    };

    const handleCancelUnsaved = () => {
        setShowUnsavedModal(false);
        if (blocker.state === "blocked") {
            blocker.reset();
        } else if (hasPendingNavigation && onNavigateCancel) {
            onNavigateCancel();
        }
    };

    const handleBack = () => {
        if (readOnly) {
            navigate('/schedule');
            return;
        }
        if (isDirty && !gameFinalized) {
            setShowUnsavedModal(true);
        } else {
            if (onBack) {
                onBack();
            } else {
                navigate(-1);
            }
        }
    };

    const parseDate = (s) => new Date(s.endsWith('Z') ? s : s + 'Z');
    // Same prev/next-game scoping as GamePreview/GameRecap: a team's own
    // dashboard/schedule view steps through just that team's games; the public
    // Schedule page (no fromTeamId in nav state) steps through the whole season.
    const navTeamId = location.state?.fromTeamId;
    const scopedGames = navTeamId
        ? seasonGames.filter(g => g.homeTeamId === navTeamId || g.awayTeamId === navTeamId)
        : seasonGames;
    const sortedGames = [...scopedGames].sort((a, b) => parseDate(a.gameDate) - parseDate(b.gameDate));
    const gameIndex = sortedGames.findIndex(g => Number(g.id) === Number(gameId));
    const prevGame = gameIndex > 0 ? sortedGames[gameIndex - 1] : null;
    const nextGame = gameIndex !== -1 && gameIndex < sortedGames.length - 1 ? sortedGames[gameIndex + 1] : null;
    const navHref = (g) => {
        if (g.status === 'completed') return `/game/${g.id}/recap`;
        if (g.status === 'in_progress') return `/game/${g.id}/live`;
        return `/game/${g.id}/preview`;
    };

    if (loading) {
        return (
            <div className="live-score-entry">
                <div className="info-message">Loading game...</div>
            </div>
        );
    }

    if (!game) {
        return (
            <div className="live-score-entry">
                <div className="info-message">Select a game from the schedule</div>
            </div>
        );
    }

    return (
        <div className="live-score-entry">
            <div className={`entry-header${embedded ? ' entry-header--embedded' : ''}`}>
                {!embedded && <button className="btn-back" onClick={handleBack}>{readOnly ? '← Schedule' : '← Signups · Dashboard'}</button>}
                <h2>
                    <span className="matchup-title">{game.homeTeamName} <span className="matchup-vs">vs</span> {game.awayTeamName}</span>
                    {!embedded && (
                        <span className="entry-subtitle">
                            {readOnly && !gameFinalized ? (
                                <span className="sk-live-badge"><span className="sk-live-dot" />Live</span>
                            ) : 'Live Score Entry'}
                        </span>
                    )}
                </h2>
                {!readOnly && !gameFinalized && (
                    <button
                        className={`btn-save${isDirty ? '' : ' btn-save-inactive'}`}
                        onClick={handleManualSave}
                        disabled={!isDirty || savingDraft}
                    >
                        {savingDraft ? 'Saving...' : '💾 Save Changes'}
                    </button>
                )}
                {gameFinalized && <span className="finalized-badge">✓ Finalized</span>}
                {gameFinalized && forfeitTeamId && (
                    <span className="forfeit-tag">
                        Forfeit win for {forfeitTeamId === game.homeTeamId ? game.awayTeamName : game.homeTeamName}
                    </span>
                )}
            </div>

            {readOnly && (prevGame || nextGame) && (
                <div className="obi-gd-navrow lse-navrow">
                    {prevGame ? (
                        <Link to={navHref(prevGame)} state={location.state} className="obi-gd-navlink obi-gd-navlink--prev">‹ Previous Game</Link>
                    ) : <span className="obi-gd-navlink-spacer" />}
                    {nextGame ? (
                        <Link to={navHref(nextGame)} state={location.state} className="obi-gd-navlink obi-gd-navlink--next">Next Game ›</Link>
                    ) : <span className="obi-gd-navlink-spacer" />}
                </div>
            )}

            {/* Chocolate Milk Player of the Game. Renders itself away for league games, and only
                once the result is in — the captains pick after the handshake, not before. */}
            {gameFinalized && (
                <ChocolateMilkPicker
                    game={game}
                    homeTeam={{ id: game?.homeTeamId, name: game?.homeTeamName, teamColor: game?.homeTeamColor }}
                    awayTeam={{ id: game?.awayTeamId, name: game?.awayTeamName, teamColor: game?.awayTeamColor }}
                    homeRoster={players.filter(p => p.teamId === game?.homeTeamId)}
                    awayRoster={players.filter(p => p.teamId === game?.awayTeamId)}
                    readOnly={readOnly}
                />
            )}

            {/* Start Game banner — shown until the scorekeeper explicitly starts the
                game or logs a goal/penalty (either flips status to in_progress).
                Without this, a game that ends 0-0 would never show "In Progress"
                on the public schedule since no score/event ever gets saved. */}
            {!readOnly && !gameFinalized && !gameStarted && (
                <div className="sk-start-banner">
                    <span className="sk-start-text">
                        <span className="sk-start-tag">Not Started</span> Game hasn't been marked live yet.
                    </span>
                    <button className="sk-start-btn" onClick={handleStartGame} disabled={isStarting}>
                        {isStarting ? 'Starting…' : '▶ Start Game'}
                    </button>
                </div>
            )}

            {/* Scoreboard (design: per-side goal/penalty + center period stepper) */}
            <div className={`sk-board${gameFinalized ? ' is-locked' : ''}`}>
                <div className="sk-board-side">
                    <div className="sk-board-team">
                        <span className="sk-board-dot" style={{ background: game.homeTeamColor }} />
                        <span className="sk-board-name">{game.homeTeamName}</span>
                    </div>
                    {isAdmin ? (
                        <input type="number" min="0" className="sk-board-score sk-board-score-input"
                            value={homeScore} disabled={gameFinalized}
                            onChange={(e) => { setHomeScore(parseInt(e.target.value) || 0); setIsDirty(true); }} />
                    ) : (
                        <div className="sk-board-score">{homeScore}</div>
                    )}
                    {!readOnly && (
                        <>
                            <button className="sk-board-goal" disabled={gameFinalized} onClick={() => openGoalModal('home')}>+ Goal</button>
                            <button className="sk-board-pen" disabled={gameFinalized} onClick={() => openPenaltyModal('home')}>+ Penalty</button>
                        </>
                    )}
                </div>

                <div className="sk-board-center">
                    <span className="sk-board-period-label">Period</span>
                    <div className="sk-board-stepper">
                        {!readOnly && <button className="sk-board-step" disabled={gameFinalized} onClick={() => stepPeriod(-1)} aria-label="Previous period">−</button>}
                        <span className="sk-board-period">{currentPeriod === 'OT' ? 'OT' : currentPeriod}</span>
                        {!readOnly && <button className="sk-board-step" disabled={gameFinalized} onClick={() => stepPeriod(1)} aria-label="Next period">+</button>}
                    </div>
                    <span className="sk-board-venue">{game.venue || 'Sun Prairie Ice Arena'}</span>
                </div>

                <div className="sk-board-side">
                    <div className="sk-board-team">
                        <span className="sk-board-dot" style={{ background: game.awayTeamColor }} />
                        <span className="sk-board-name">{game.awayTeamName}</span>
                    </div>
                    {isAdmin ? (
                        <input type="number" min="0" className="sk-board-score sk-board-score-input"
                            value={awayScore} disabled={gameFinalized}
                            onChange={(e) => { setAwayScore(parseInt(e.target.value) || 0); setIsDirty(true); }} />
                    ) : (
                        <div className="sk-board-score">{awayScore}</div>
                    )}
                    {!readOnly && (
                        <>
                            <button className="sk-board-goal" disabled={gameFinalized} onClick={() => openGoalModal('away')}>+ Goal</button>
                            <button className="sk-board-pen" disabled={gameFinalized} onClick={() => openPenaltyModal('away')}>+ Penalty</button>
                        </>
                    )}
                </div>
            </div>

            {/* Limits Suspended — a team trailing by 3+ has goal caps lifted until within 2 */}
            {Math.abs(homeScore - awayScore) >= 3 && !gameFinalized && (
                <div className="mercy-rule-alert">
                    <strong>Limits Suspended</strong> — {homeScore < awayScore ? game.homeTeamName : game.awayTeamName} trail by {Math.abs(homeScore - awayScore)}; their goal caps are lifted until within 2.
                </div>
            )}

            {/* Finalized banner */}
            {gameFinalized && (
                <div className="sk-final-banner">
                    <span className="sk-final-text">
                        <span className="sk-final-tag">Final</span> Score submitted. Standings update automatically.
                    </span>
                    {isAdmin && (
                        <button className="sk-reopen-btn" onClick={handleUnfinalizeClick}>Reopen Game</button>
                    )}
                </div>
            )}

            {/* Goal Modal (scorer step → assist step) */}
            {showGoalForm && !gameFinalized && (() => {
                const teamName = goalTeam === 'home' ? game.homeTeamName : game.awayTeamName;
                const teamColor = goalTeam === 'home' ? game.homeTeamColor : game.awayTeamColor;
                const ownScore = goalTeam === 'home' ? homeScore : awayScore;
                const oppScore = goalTeam === 'home' ? awayScore : homeScore;
                const limitsOff = (oppScore - ownScore) >= 3;
                const roster = getTeamPlayers(goalTeam);
                const scorerPlayer = players.find(p => p.id === parseInt(goalScorer));
                return (
                    <div className="sk-modal-overlay" onClick={resetGoalForm}>
                        <div className="sk-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="sk-modal-title">
                                <span className="sk-modal-dot" style={{ background: teamColor }} />
                                <span className="sk-modal-team">{teamName} Goal</span>
                            </div>

                            {goalStep === 'scorer' ? (
                                <>
                                    <p className="sk-modal-sub">Tap the scorer. Skill 9+ players are capped at 2 goals unless trailing by 3+.</p>
                                    <label className="sk-modal-label">Clock Time <span className="clock-hint">Period {currentPeriod === 'OT' ? 'OT' : currentPeriod} · {periodCapLabel(currentPeriod)} max</span></label>
                                    <input type="text" inputMode="numeric"
                                        className={`clock-input${goalTimeError ? ' clock-input-error' : ''}`}
                                        value={goalClock} placeholder="MM:SS"
                                        onChange={(e) => { setGoalClock(fmtClock(e.target.value)); setGoalTimeError(''); }} />
                                    {goalTimeError && <div className="clock-error">{goalTimeError}</div>}
                                    {limitsOff && (
                                        <div className="sk-limits-off"><span className="sk-limits-off-tag">Limits Off</span> Team down 3+ — skill caps lifted.</div>
                                    )}
                                    <div className="sk-roster">
                                        {roster.map(player => {
                                            const res = checkGoalLimit(player.id);
                                            const blocked = res && !res.allowed;
                                            return (
                                                <button key={player.id} type="button"
                                                    className={`sk-roster-row${blocked ? ' is-blocked' : ''}`}
                                                    onClick={() => blocked ? setGoalBlockMsg(res.message) : handleScorerTap(player)}>
                                                    <span className="sk-roster-num">#{player.jerseyNumber || '??'}</span>
                                                    <span className="sk-roster-name">{player.name}</span>
                                                    <span className={`sk-roster-skill${player.skillRating >= 9 ? ' is-high' : ''}`}>Skill {player.skillRating}</span>
                                                    {blocked && <span className="sk-roster-capped">Capped</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {goalBlockMsg && <div className="sk-block-msg">{goalBlockMsg}</div>}
                                    <button type="button" className="sk-modal-cancel" onClick={resetGoalForm}>Cancel</button>
                                </>
                            ) : (
                                <>
                                    <div className="sk-assist-scorer">
                                        <span className="sk-assist-scorer-name">{scorerPlayer ? `#${scorerPlayer.jerseyNumber || '??'} ${scorerPlayer.name}` : 'Scorer'}</span>
                                        <span className="sk-assist-scorer-meta">· {currentPeriod === 'OT' ? 'OT' : 'P' + currentPeriod} {goalClock}</span>
                                    </div>
                                    <label className="sk-modal-label">Primary Assist</label>
                                    <select className="sk-modal-select" value={goalAssist1}
                                        onChange={(e) => { setGoalAssist1(e.target.value); setGoalAssist2(''); }}>
                                        <option value="">Unassisted</option>
                                        {roster.filter(p => p.id !== parseInt(goalScorer)).map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>
                                    <label className={`sk-modal-label${goalAssist1 ? '' : ' is-disabled'}`}>Secondary Assist</label>
                                    <select className="sk-modal-select" value={goalAssist2} disabled={!goalAssist1}
                                        onChange={(e) => setGoalAssist2(e.target.value)}>
                                        <option value="">None</option>
                                        {roster.filter(p => p.id !== parseInt(goalScorer) && p.id !== parseInt(goalAssist1)).map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>
                                    <div className="sk-modal-actions">
                                        <button type="button" className="sk-modal-back" onClick={() => setGoalStep('scorer')}>← Scorer</button>
                                        <button type="button" className="sk-modal-confirm" onClick={handleAddGoal}>Record Goal</button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                );
            })()}

            {/* Penalty Modal */}
            {showPenaltyForm && !gameFinalized && (() => {
                const teamName = penaltyTeam === 'home' ? game.homeTeamName : game.awayTeamName;
                const teamColor = penaltyTeam === 'home' ? game.homeTeamColor : game.awayTeamColor;
                const roster = getTeamPlayers(penaltyTeam);
                return (
                    <div className="sk-modal-overlay" onClick={resetPenaltyForm}>
                        <div className="sk-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="sk-modal-title">
                                <span className="sk-modal-dot" style={{ background: teamColor }} />
                                <span className="sk-modal-team">{teamName} Penalty</span>
                            </div>

                            <label className="sk-modal-label">Clock Time <span className="clock-hint">Period {currentPeriod === 'OT' ? 'OT' : currentPeriod} · {periodCapLabel(currentPeriod)} max</span></label>
                            <input type="text" inputMode="numeric"
                                className={`clock-input${penaltyTimeError ? ' clock-input-error' : ''}`}
                                value={penaltyClock} placeholder="MM:SS"
                                onChange={(e) => { setPenaltyClock(fmtClock(e.target.value)); setPenaltyTimeError(''); }} />
                            {penaltyTimeError && <div className="clock-error">{penaltyTimeError}</div>}

                            <label className="sk-modal-label">Player</label>
                            <select className="sk-modal-select" value={penaltyPlayer} onChange={(e) => setPenaltyPlayer(e.target.value)}>
                                <option value="">Select player…</option>
                                {roster.map(p => <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>)}
                            </select>

                            <label className="sk-modal-label">Penalty Type</label>
                            <select className="sk-modal-select" value={penaltyDescription} onChange={(e) => setPenaltyDescription(e.target.value)}>
                                <option value="">Select penalty type…</option>
                                {PENALTY_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                                <option value="Other">Other</option>
                            </select>
                            {penaltyDescription === 'Other' && (
                                <input type="text" className="sk-modal-input" value={penaltyOtherDescription}
                                    onChange={(e) => setPenaltyOtherDescription(e.target.value)} placeholder="Enter penalty description" />
                            )}

                            <label className="sk-modal-label">Duration</label>
                            {/* Re-picking the length already shown fires no change event, so leaving the field counts as a pick. */}
                            <select className="sk-modal-select" value={newPenaltyMinutes}
                                onChange={(e) => setPenaltyMinutes(parseInt(e.target.value))}
                                onBlur={(e) => setPenaltyMinutes(parseInt(e.target.value))}>
                                {PENALTY_LENGTH_OPTIONS}
                            </select>

                            <div className="sk-modal-actions">
                                <button type="button" className="sk-modal-back" onClick={resetPenaltyForm}>Cancel</button>
                                <button type="button" className="sk-modal-confirm" onClick={handleAddPenalty}>Add Penalty</button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Edit Event Modal — correct (or delete) an already-logged goal/penalty */}
            {showEditEventModal && editEvent && (() => {
                const teamName = editEvent.team === 'home' ? game.homeTeamName : game.awayTeamName;
                const teamColor = editEvent.team === 'home' ? game.homeTeamColor : game.awayTeamColor;
                const roster = getTeamPlayers(editEvent.team);
                const isGoal = editEvent.type === 'goal';
                const periodOptions = rules.periods;
                return (
                    <div className="sk-modal-overlay" onClick={closeEditEventModal}>
                        <div className="sk-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="sk-edit-modal-header">
                                <span className="sk-edit-modal-dot" style={{ background: teamColor }} />
                                <span className="sk-edit-modal-title">Edit {teamName} {isGoal ? 'Goal' : 'Penalty'}</span>
                                <button type="button" className="sk-edit-modal-close" onClick={closeEditEventModal} aria-label="Close">×</button>
                            </div>

                            {isGoal ? (
                                <>
                                    <label className="sk-modal-label">Scorer</label>
                                    <select className="sk-modal-select" value={editGoalScorer}
                                        onChange={(e) => setEditGoalScorer(e.target.value)}>
                                        {roster.map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>

                                    <div className="sk-modal-row">
                                        <div className="sk-modal-row-period">
                                            <label className="sk-modal-label">Period</label>
                                            <select className="sk-modal-select" value={editPeriod}
                                                onChange={(e) => { setEditPeriod(e.target.value); setEditTimeError(''); }}>
                                                {periodOptions.map(p => <option key={p} value={p}>{p === 'OT' ? 'OT' : 'P' + p}</option>)}
                                            </select>
                                        </div>
                                        <div className="sk-modal-row-clock">
                                            <label className="sk-modal-label">Clock Time <span className="clock-hint">— {periodCapLabel(editPeriod)} max</span></label>
                                            <input type="text" inputMode="numeric"
                                                className={`clock-input${editTimeError ? ' clock-input-error' : ''}`}
                                                value={editTime} placeholder="MM:SS"
                                                onChange={(e) => { setEditTime(fmtClock(e.target.value)); setEditTimeError(''); }} />
                                        </div>
                                    </div>

                                    <label className="sk-modal-label">Primary Assist</label>
                                    <select className="sk-modal-select" value={editGoalAssist1}
                                        onChange={(e) => { setEditGoalAssist1(e.target.value); setEditGoalAssist2(''); }}>
                                        <option value="">Unassisted</option>
                                        {roster.filter(p => p.id !== parseInt(editGoalScorer)).map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>
                                    <label className={`sk-modal-label${editGoalAssist1 ? '' : ' is-disabled'}`}>Secondary Assist</label>
                                    <select className="sk-modal-select" value={editGoalAssist2} disabled={!editGoalAssist1}
                                        onChange={(e) => setEditGoalAssist2(e.target.value)}>
                                        <option value="">None</option>
                                        {roster.filter(p => p.id !== parseInt(editGoalScorer) && p.id !== parseInt(editGoalAssist1)).map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>
                                </>
                            ) : (
                                <>
                                    <label className="sk-modal-label">Player</label>
                                    <select className="sk-modal-select" value={editPenPlayer}
                                        onChange={(e) => setEditPenPlayer(e.target.value)}>
                                        {roster.map(p => (
                                            <option key={p.id} value={p.id}>#{p.jerseyNumber || '??'} {p.name}</option>
                                        ))}
                                    </select>

                                    <label className="sk-modal-label">Penalty Type</label>
                                    <select className="sk-modal-select" value={editPenDescription}
                                        onChange={(e) => setEditPenDescription(e.target.value)}>
                                        <option value="">Select penalty type…</option>
                                        {PENALTY_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                                        <option value="Other">Other</option>
                                    </select>
                                    {editPenDescription === 'Other' && (
                                        <input type="text" className="sk-modal-input" value={editPenOtherDescription}
                                            onChange={(e) => setEditPenOtherDescription(e.target.value)} placeholder="Enter penalty description" />
                                    )}

                                    <label className="sk-modal-label">Duration</label>
                                    <select className="sk-modal-select" value={editPenMinutes}
                                        onChange={(e) => setEditPenMinutes(parseInt(e.target.value))}>
                                        {PENALTY_LENGTH_OPTIONS}
                                    </select>

                                    <div className="sk-modal-row">
                                        <div className="sk-modal-row-period">
                                            <label className="sk-modal-label">Period</label>
                                            <select className="sk-modal-select" value={editPeriod}
                                                onChange={(e) => { setEditPeriod(e.target.value); setEditTimeError(''); }}>
                                                {periodOptions.map(p => <option key={p} value={p}>{p === 'OT' ? 'OT' : 'P' + p}</option>)}
                                            </select>
                                        </div>
                                        <div className="sk-modal-row-clock">
                                            <label className="sk-modal-label">Clock Time <span className="clock-hint">— {periodCapLabel(editPeriod)} max</span></label>
                                            <input type="text" inputMode="numeric"
                                                className={`clock-input${editTimeError ? ' clock-input-error' : ''}`}
                                                value={editTime} placeholder="MM:SS"
                                                onChange={(e) => { setEditTime(fmtClock(e.target.value)); setEditTimeError(''); }} />
                                        </div>
                                    </div>
                                </>
                            )}

                            {editTimeError && <div className="clock-error">{editTimeError}</div>}

                            <div className="sk-edit-modal-divider" />
                            {confirmingDelete ? (
                                <>
                                    <div className="sk-edit-modal-confirm-text">
                                        Delete this {isGoal ? 'goal' : 'penalty'}? This cannot be undone.
                                    </div>
                                    <div className="sk-edit-modal-actions">
                                        <button type="button" className="sk-modal-back" onClick={() => setConfirmingDelete(false)}>Cancel</button>
                                        <button type="button" className="sk-edit-modal-delete-confirm" onClick={deleteEditEvent}>Yes, Delete</button>
                                    </div>
                                </>
                            ) : (
                                <div className="sk-edit-modal-actions">
                                    <button type="button" className="sk-edit-modal-delete" onClick={() => setConfirmingDelete(true)}>Delete Event</button>
                                    <button type="button" className="sk-modal-confirm" onClick={saveEditEvent}>Save Changes</button>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })()}

            {/* Scoring & Penalties feed */}
            <div className="sk-feed">
                <div className="sk-feed-head">
                    <span className="sk-feed-title">Scoring &amp; Penalties</span>
                    {!readOnly && !gameFinalized && (
                        <button className="sk-finalize-btn" onClick={handleFinalizeGame}>Finalize Game</button>
                    )}
                </div>
                {events.length === 0 ? (
                    <div className="sk-feed-empty">
                        No scoring yet. Tap <span className="sk-feed-empty-accent">+ Goal</span> to record the first one.
                    </div>
                ) : (
                    <div className="sk-feed-list">
                        {events.slice().sort((a, b) => {
                            const pa = rules.order(a.period);
                            const pb = rules.order(b.period);
                            if (pa !== pb) return pb - pa;
                            const [minA, secA] = a.time.split(':').map(Number);
                            const [minB, secB] = b.time.split(':').map(Number);
                            return (minA * 60 + secA) - (minB * 60 + secB);
                        }).map(event => {
                            const teamColor = event.team === 'home' ? game.homeTeamColor : game.awayTeamColor;
                            const periodLbl = event.period === 'OT' ? 'OT' : 'P' + event.period;
                            return (
                                <div
                                    key={event.id}
                                    className={`sk-feed-row${(!gameFinalized && !readOnly) ? ' is-editable' : ''}`}
                                    onClick={() => (!gameFinalized && !readOnly) && handleEditEvent(event)}
                                >
                                    <span className={`sk-feed-tag ${event.type}`}>{event.type === 'goal' ? 'Goal' : 'Penalty'}</span>
                                    <span className="sk-feed-dot" style={{ background: teamColor }} />
                                    <span className="sk-feed-text">
                                        {event.type === 'goal' ? (
                                            <>
                                                {event.scorer}
                                                {event.assists.length > 0 && <span className="sk-feed-assists"> · A: {event.assists.join(', ')}</span>}
                                            </>
                                        ) : (
                                            <>{event.player} — {event.description || 'Penalty'} ({event.minutes} min)</>
                                        )}
                                    </span>
                                    <span className="sk-feed-period">{periodLbl} · {event.time}</span>
                                    {!readOnly && !gameFinalized && (
                                        <button
                                            className="sk-feed-edit"
                                            title="Edit event"
                                            onClick={(ev) => { ev.stopPropagation(); handleEditEvent(event); }}
                                        >
                                            ✎
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Unfinalize Confirmation Modal — overlay deliberately has no onClick:
                unfinalizing unwinds standings/stats that already posted, so this is a
                higher-consequence action than most modals on this screen; an accidental
                scrim click reading as "nevermind" is worse here than the minor
                inconsistency with modals where dismissal is cheap to reverse. */}
            {showUnfinalizeModal && (
                <div className="sk-modal-overlay">
                    <div className="sk-modal sk-unfinalize-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="sk-unfinalize-header">
                            <span className="sk-unfinalize-header-icon">⚠️</span>
                            <span className="sk-unfinalize-header-title">Unfinalize Game</span>
                        </div>

                        <div className="sk-unfinalize-confirm-line">Are you sure you want to unfinalize this game?</div>

                        <div className="sk-unfinalize-section-label">This will:</div>
                        <div className="sk-unfinalize-consequences">
                            <div className="sk-unfinalize-consequence">
                                <span className="sk-unfinalize-consequence-dot" />
                                <span className="sk-unfinalize-consequence-text">Revert all points awarded to the teams in the standings</span>
                            </div>
                            <div className="sk-unfinalize-consequence">
                                <span className="sk-unfinalize-consequence-dot" />
                                <span className="sk-unfinalize-consequence-text">Revert player games played statistics</span>
                            </div>
                            <div className="sk-unfinalize-consequence">
                                <span className="sk-unfinalize-consequence-dot" />
                                <span className="sk-unfinalize-consequence-text">Unlock the game for score editing</span>
                            </div>
                        </div>

                        <div className="sk-unfinalize-reminder">
                            <span className="sk-unfinalize-reminder-icon">!</span>
                            <span className="sk-unfinalize-reminder-text">You MUST re-finalize the game after making edits to ensure stats are accurate.</span>
                        </div>

                        <div className="sk-unfinalize-divider" />
                        <div className="sk-unfinalize-actions">
                            <button className="sk-unfinalize-cancel-btn" onClick={cancelUnfinalize} disabled={isUnfinalizing}>Cancel</button>
                            <button className="sk-unfinalize-confirm-btn" onClick={confirmUnfinalize} disabled={isUnfinalizing}>
                                {isUnfinalizing && <span className="sk-unfinalize-spinner" />}
                                {isUnfinalizing ? 'Unfinalizing...' : 'Yes, Unfinalize Game'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Finalize Confirmation Modal */}
            {showFinalizeModal && (() => {
                const isForfeit = forfeitTeamId !== null;
                const forfeitWinnerName = forfeitTeamId === game.homeTeamId
                    ? game.awayTeamName
                    : forfeitTeamId === game.awayTeamId
                        ? game.homeTeamName
                        : null;
                const homeDisplayScore = forfeitTeamId === game.awayTeamId ? 1 : forfeitTeamId === game.homeTeamId ? 0 : homeScore;
                const awayDisplayScore = forfeitTeamId === game.homeTeamId ? 1 : forfeitTeamId === game.awayTeamId ? 0 : awayScore;
                const hasOTGoal = events.some(e => e.type === 'goal' && e.period === 'OT');
                const forfeitOptions = [
                    { key: 'none', teamId: null, label: 'No forfeit' },
                    { key: 'home', teamId: game.homeTeamId, label: `${game.homeTeamName} forfeits` },
                    { key: 'away', teamId: game.awayTeamId, label: `${game.awayTeamName} forfeits` },
                ];

                return (
                    <div className="sk-modal-overlay" onClick={cancelFinalize}>
                        <div className="sk-modal sk-finalize-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="sk-finalize-header">
                                <span className="sk-finalize-header-icon">⚠️</span>
                                <span className="sk-finalize-header-title">Finalize Game</span>
                            </div>

                            <div className="sk-finalize-section-label">Final Score</div>
                            <div className="sk-finalize-score-box">
                                <span className="sk-finalize-score-team">{game.homeTeamName}</span>
                                <span className="sk-finalize-score-num">{homeDisplayScore} – {awayDisplayScore}</span>
                                <span className="sk-finalize-score-team">{game.awayTeamName}</span>
                                {isForfeit && <span className="sk-finalize-forfeit-tag">forfeit</span>}
                            </div>

                            {!isForfeit && (
                                <>
                                    <div className="sk-finalize-section-label">Overtime</div>
                                    {hasOTGoal ? (
                                        <div className="sk-finalize-ot-detected">
                                            <span className="sk-finalize-ot-detected-check">✓</span>
                                            <span className="sk-finalize-ot-detected-text">OT goal detected — game ended in overtime</span>
                                        </div>
                                    ) : (
                                        <div className="sk-finalize-options">
                                            <button type="button"
                                                className={`sk-finalize-option${!endedInOT ? ' is-selected' : ''}`}
                                                onClick={() => setEndedInOT(false)}>
                                                <span className="sk-finalize-option-dot">{!endedInOT && <span className="sk-finalize-option-dot-fill" />}</span>
                                                <span className="sk-finalize-option-label">Ended in Regulation</span>
                                            </button>
                                            <button type="button"
                                                className={`sk-finalize-option${endedInOT ? ' is-selected' : ''}`}
                                                onClick={() => setEndedInOT(true)}>
                                                <span className="sk-finalize-option-dot">{endedInOT && <span className="sk-finalize-option-dot-fill" />}</span>
                                                <span className="sk-finalize-option-label">Ended in Overtime</span>
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}

                            <div className="sk-finalize-section-label">Forfeit</div>
                            <div className="sk-finalize-options">
                                {forfeitOptions.map(opt => {
                                    const selected = forfeitTeamId === opt.teamId;
                                    return (
                                        <button key={opt.key} type="button"
                                            className={`sk-finalize-option${selected ? ' is-selected' : ''}`}
                                            onClick={() => setForfeitTeamId(opt.teamId)}>
                                            <span className="sk-finalize-option-dot">{selected && <span className="sk-finalize-option-dot-fill" />}</span>
                                            <span className="sk-finalize-option-label">{opt.label}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="sk-finalize-section-label">This will:</div>
                            <div className="sk-finalize-consequences">
                                <div className="sk-finalize-consequence">
                                    <span className="sk-finalize-consequence-dot" />
                                    <span className="sk-finalize-consequence-text">Lock the game and prevent any further edits</span>
                                </div>
                                <div className="sk-finalize-consequence">
                                    <span className="sk-finalize-consequence-dot" />
                                    <span className="sk-finalize-consequence-text">Save the final score to the database</span>
                                </div>
                                <div className="sk-finalize-consequence">
                                    <span className="sk-finalize-consequence-dot" />
                                    <span className="sk-finalize-consequence-text">Mark the game as completed</span>
                                </div>
                                {isForfeit && (
                                    <div className="sk-finalize-consequence is-forfeit">
                                        <span className="sk-finalize-consequence-dot" />
                                        <span className="sk-finalize-consequence-text">
                                            Award the win and 2 points to {forfeitWinnerName}
                                            {events.length > 0 && ' (any goals/penalties already logged will not count toward player stats)'}
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="sk-finalize-divider" />
                            <div className="sk-finalize-confirm-line">Are you sure you want to finalize this game?</div>

                            <div className="sk-finalize-actions">
                                <button className="sk-finalize-cancel-btn" onClick={cancelFinalize} disabled={isFinalizing}>
                                    Cancel
                                </button>
                                <button className="sk-finalize-confirm-btn" onClick={confirmFinalize} disabled={isFinalizing}>
                                    {isFinalizing && <span className="sk-finalize-spinner" />}
                                    {isFinalizing ? 'Finalizing…' : 'Yes, Finalize Game'}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Success Message */}
            {showSuccessMessage && (
                <div className="success-toast">
                    <div className="success-icon">✅</div>
                    <div className="success-text">
                        <strong>Game Finalized!</strong>
                        <p>The score has been saved and locked.</p>
                    </div>
                </div>
            )}

            {showSaveSuccess && (
                <div className="success-toast save-toast">
                    <div className="success-icon">💾</div>
                    <div className="success-text">
                        <strong>Saved!</strong>
                        <p>Game progress has been saved.</p>
                    </div>
                </div>
            )}

            {/* Penalty Alert Modal — backdrop click DOES dismiss: purely informational,
                the penalty already saved before this appears, nothing to lose by closing.
                (Contrast with Unfinalize/Unsaved Changes below, which guard a real
                decision and deliberately don't dismiss on scrim click.) */}
            {showPenaltyAlert && penaltyAlertData && (
                <div className="sk-modal-overlay" onClick={() => setShowPenaltyAlert(false)}>
                    <div className="sk-modal sk-penalty-alert-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="sk-penalty-alert-header">
                            <span className="sk-penalty-alert-header-icon">
                                {penaltyAlertData.warningType === 'EJECTION_AND_SUSPENSION' ? '🚨' : '⚠️'}
                            </span>
                            <span className="sk-penalty-alert-header-title">
                                {penaltyAlertData.warningType === 'EJECTION_AND_SUSPENSION' ? 'EJECTION + SUSPENSION' : 'EJECTION'}
                            </span>
                        </div>

                        <div className="sk-penalty-alert-player">
                            <span className="sk-penalty-alert-player-label">Player</span>
                            <span className="sk-penalty-alert-player-value">{penaltyAlertData.player}</span>
                        </div>

                        <div className="sk-penalty-alert-message">{penaltyAlertData.warningMessage}</div>

                        <div className="sk-penalty-alert-divider" />
                        <button className="sk-penalty-alert-ack-btn" onClick={() => setShowPenaltyAlert(false)}>
                            Acknowledged
                        </button>
                    </div>
                </div>
            )}

            {/* Unsaved Changes Modal — overlay deliberately has no onClick: data loss is
                on the table here, so this is a consequential decision like Unfinalize,
                not something that should close on an accidental scrim click. */}
            {showUnsavedModal && (
                <div className="sk-modal-overlay">
                    <div className="sk-modal sk-unsaved-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="sk-unsaved-header">
                            <span className="sk-unsaved-header-icon">⚠️</span>
                            <span className="sk-unsaved-header-title">Unsaved Changes</span>
                        </div>

                        <div className="sk-unsaved-explanation">You have unsaved changes to this game. Would you like to save your progress before leaving?</div>

                        <div className="sk-unsaved-score-box">
                            <span className="sk-unsaved-score-label">Current Score</span>
                            <span className="sk-unsaved-score-value">{game.homeTeamName} {homeScore} – {awayScore} {game.awayTeamName}</span>
                        </div>

                        <div className="sk-unsaved-reassurance">Saving will preserve the current score so you can return and continue scoring this game later.</div>

                        <div className="sk-unsaved-divider" />
                        <div className="sk-unsaved-actions">
                            <button className="sk-unsaved-save-btn" onClick={handleSaveAndLeave} disabled={savingDraft}>
                                {savingDraft && <span className="sk-unsaved-spinner" />}
                                {savingDraft ? 'Saving...' : '💾 Save & Leave'}
                            </button>
                            <div className="sk-unsaved-secondary-row">
                                <button className="sk-unsaved-discard-btn" onClick={handleDiscardChanges} disabled={savingDraft}>🗑️ Discard Changes</button>
                                <button className="sk-unsaved-cancel-btn" onClick={handleCancelUnsaved} disabled={savingDraft}>Cancel</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default LiveScoreEntry;
