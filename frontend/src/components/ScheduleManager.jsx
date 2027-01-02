import axios from 'axios';
import { Fragment, useEffect, useRef, useState } from 'react';
import GameEditModal from './GameEditModal';
import HowToLink from './admin/howto/HowToLink';
import { REGISTRATION_FILE_TYPES as SPREADSHEET_FILE_TYPES } from './admin/draft/draftSetup';
import WeekReview from './admin/schedule/WeekReview';
import { groupIntoWeeks, readIceTimes, toGameSlots } from './admin/schedule/iceTimes';
import { sortByStandings } from '../utils/standings';
import {
    parseGameDate, fmtGameDate, fmtGameTime, gameDateKey, gameDayIndex, toCentralInputParts, fromCentralInputParts,
} from '../utils/gameTime';
import './common/TeamBadge.css';
import './ScheduleManager.css';

const API_BASE_URL = '/api/v1';
// Built by scripts/make-schedule-template.py
const TEMPLATE_URL = '/templates/obhl-ice-times-template.xlsx';

// Bracket fixtures available in each playoff round. A playoff week offers a slot for every team,
// but only these are actual bracket games — the rest are consolation. Options are always scoped to
// the week's own round, so a "Final" can never be picked inside the quarterfinal week.
const ROLE_DEFS = {
    QUARTERFINAL: [[1, 'QF #1'], [2, 'QF #2'], [3, 'QF #3'], [4, 'QF #4']],
    SEMIFINAL: [[1, 'SF #1'], [2, 'SF #2']],
    FINAL: [[1, 'Final']],
};
const CONSOLATION = 'CONS';
const ROUND_LABELS = { QUARTERFINAL: 'Quarterfinals', SEMIFINAL: 'Semifinals', FINAL: 'Final' };

/** The round a playoff week belongs to, taken from whichever of its games carries one. */
function weekRoundOf(weekGames) {
    return weekGames.find(g => g.playoffRound)?.playoffRound || null;
}

/** A game's current select value: its bracket position, or CONSOLATION. */
function roleValueOf(game, round) {
    if (!game.playoffRound || game.bracketPosition == null) return CONSOLATION;
    const valid = (ROLE_DEFS[round] || []).some(([pos]) => pos === game.bracketPosition);
    return valid ? String(game.bracketPosition) : CONSOLATION;
}

function roleLabelOf(game, round) {
    const v = roleValueOf(game, round);
    if (v === CONSOLATION) return 'Consolation';
    return (ROLE_DEFS[round] || []).find(([pos]) => String(pos) === v)?.[1] || 'Consolation';
}

/** League convention: the last 3 weeks are playoffs, as long as that leaves a regular season. */
const playoffWeeksOf = (weekCount) => (weekCount > 3 ? 3 : Math.max(0, weekCount - 1));

// Add auth token to all axios requests
axios.interceptors.request.use(config => {
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

const ScheduleManager = () => {
    const [seasons, setSeasons] = useState([]);
    const [teams, setTeams] = useState([]);
    const [selectedSeason, setSelectedSeason] = useState(null);
    // What was read from the picked file: { fileName, problems, notes, weeks, full }, or null.
    const [ice, setIce] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [games, setGames] = useState([]);
    // Transient "⇄ swapped with…" note on the two rows that traded bracket roles.
    const [swapFlash, setSwapFlash] = useState(null);
    const swapTimerRef = useRef(null);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });
    const [editingGame, setEditingGame] = useState(null);
    const [scheduleMode, setScheduleMode] = useState('none'); // 'none', 'draft', 'saved', 'editing'
    const [hasPendingChanges, setHasPendingChanges] = useState(false);
    const [pendingChanges, setPendingChanges] = useState({
        addedGames: [],      // Games created locally (not yet in DB)
        editedGames: {},     // Map of gameId -> updated game data
        deletedGameIds: []   // IDs of games to delete from DB
    });
    const [confirmModal, setConfirmModal] = useState({
        show: false,
        title: '',
        message: '',
        confirmText: 'Confirm',
        isDestructive: false,
        onConfirm: () => { }
    });
    const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 768);
    const [selectedWeek, setSelectedWeek] = useState('all');

    // Fetch seasons on mount
    useEffect(() => {
        fetchSeasons();
    }, []);

    // Responsive detection
    useEffect(() => {
        const handleResize = () => {
            setIsDesktop(window.innerWidth >= 768);
        };

        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Fetch teams when season is selected
    useEffect(() => {
        if (selectedSeason) {
            fetchTeams(selectedSeason);
            fetchGames(selectedSeason);
        }
    }, [selectedSeason]);

    const fetchSeasons = async () => {
        try {
            const response = await axios.get(`${API_BASE_URL}/seasons`);
            setSeasons(response.data);
            // Auto-select active season
            const activeSeason = response.data.find(s => s.isActive);
            if (activeSeason) {
                setSelectedSeason(activeSeason.id);
            }
        } catch {
            showMessage('error', 'Failed to load seasons');
        }
    };

    const fetchTeams = async (seasonId) => {
        try {
            const response = await axios.get(`${API_BASE_URL}/teams?seasonId=${seasonId}`);
            setTeams(response.data);
        } catch {
            showMessage('error', 'Failed to load teams');
        }
    };

    const fetchGames = async (seasonId, preserveMode = false) => {
        try {
            const response = await axios.get(`${API_BASE_URL}/games?seasonId=${seasonId}`);
            setGames(response.data);

            // Only set mode if not preserving current mode
            if (!preserveMode) {
                // If games exist in DB, we're in saved mode
                if (response.data.length > 0) {
                    setScheduleMode('saved');
                    setHasPendingChanges(false);
                } else {
                    setScheduleMode('none');
                }
            }
        } catch (error) {
            console.error('Failed to load games:', error);
        }
    };

    const processFile = async (file) => {
        if (!file) return;
        const buffer = await file.arrayBuffer().catch(() => null);
        const read = buffer ? readIceTimes(buffer) : {
            problems: ['The file couldn’t be read. If it’s open in Excel, close it and try again.'], notes: [],
        };
        const grouped = read.problems.length ? { weeks: [], notes: [] } : groupIntoWeeks(read.slots, teams.length);
        setIce({
            fileName: file.name,
            problems: read.problems,
            notes: [...read.notes, ...grouped.notes],
            weeks: grouped.weeks,
            full: grouped.full,
        });
    };

    const handleFileUpload = (e) => {
        processFile(e.target.files[0]);
        // Forget the pick, so the same file can be chosen again after it's been fixed.
        e.target.value = '';
    };

    const handleFileDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (!loading) processFile(e.dataTransfer.files?.[0]);
    };

    // A full week depends on how many teams the season has, so a file is read for one season only.
    const handleSeasonChange = (seasonId) => {
        setSelectedSeason(seasonId);
        setIce(null);
    };

    const handleGenerateSchedule = async () => {
        if (!selectedSeason || !ice?.weeks.length || !teams.length) {
            showMessage('error', 'Please select a season, upload slots, and ensure teams exist');
            return;
        }

        setLoading(true);

        try {
            const teamIds = teams.map(t => t.id);
            const request = {
                seasonId: selectedSeason,
                leagueId: teams[0]?.leagueId || null,
                teamIds: teamIds,
                gameSlots: toGameSlots(ice.weeks),
                maxWeeks: ice.weeks.length - playoffWeeksOf(ice.weeks.length),
                playoffWeeks: playoffWeeksOf(ice.weeks.length)
            };


            const response = await axios.post(`${API_BASE_URL}/games/generate`, request);

            // Use returned draft games (not saved to database yet)
            // Add temporary IDs so edit modal works correctly
            const gamesWithTempIds = response.data.map((game, index) => ({
                ...game,
                id: `temp-${index}` // Temporary ID for UI purposes
            }));

            // Store them as "added games" so Save Schedule can create them
            setGames(gamesWithTempIds);
            setPendingChanges({
                addedGames: gamesWithTempIds,
                editedGames: {},
                deletedGameIds: []
            });
            setScheduleMode('draft');
            showMessage('success', 'Schedule generated! Review and click "Save Schedule" to finalize.');
            setIce(null);
        } catch (error) {
            showMessage('error', error.response?.data || 'Failed to generate schedule');
        } finally {
            setLoading(false);
        }
    };

    const handleResetSchedule = async () => {
        if (!selectedSeason) return;

        setConfirmModal({
            show: true,
            title: 'Reset Schedule?',
            message: '⚠️ WARNING: This will delete ALL games for this season!\n\nThis action cannot be undone. Are you absolutely sure?',
            confirmText: 'Reset Schedule',
            isDestructive: true,
            onConfirm: async () => {
                setLoading(true);
                try {
                    await axios.delete(`${API_BASE_URL}/games/season/${selectedSeason}`);
                    showMessage('success', 'Schedule reset successfully');
                    setGames([]);
                    setScheduleMode('none');
                } catch (error) {
                    showMessage('error', error.response?.data || 'Failed to reset schedule');
                } finally {
                    setLoading(false);
                }
            }
        });
    };

    const handleSaveSchedule = async () => {
        const message = scheduleMode === 'draft'
            ? 'Are you sure you want to finalize this schedule? Once saved, you can only edit individual games or add weeks.'
            : 'Are you sure you want to save all changes? This will overwrite the current schedule.';

        setConfirmModal({
            show: true,
            title: 'Save Schedule?',
            message: message,
            confirmText: 'Save Schedule',
            isDestructive: false,
            onConfirm: async () => {
                setLoading(true);

                try {
                    // 1. Delete games
                    for (const gameId of pendingChanges.deletedGameIds) {
                        await axios.delete(`${API_BASE_URL}/games/${gameId}`);
                    }

                    // 2. Create new games
                    for (const game of pendingChanges.addedGames) {
                        const { id: _id, ...gameData } = game; // Remove temp ID
                        await axios.post(`${API_BASE_URL}/games`, gameData);
                    }

                    // 3. Update edited games
                    for (const [gameId, gameData] of Object.entries(pendingChanges.editedGames)) {
                        await axios.patch(`${API_BASE_URL}/games/${gameId}`, gameData);
                    }

                    // Clear pending changes
                    setPendingChanges({
                        addedGames: [],
                        editedGames: {},
                        deletedGameIds: []
                    });

                    // Reload games from DB
                    await fetchGames(selectedSeason);

                    showMessage('success', 'Schedule saved successfully!');
                } catch (error) {
                    showMessage('error', error.response?.data || 'Failed to save schedule');
                } finally {
                    setLoading(false);
                }
            }
        });
    };

    const handleDownloadSchedule = () => {
        if (!games.length) {
            showMessage('error', 'No games to download');
            return;
        }

        // Create CSV content
        const headers = ['Week', 'Date', 'Time', 'Home Team', 'Away Team', 'Rink'];
        const csvRows = [headers.join(',')];

        // Sort games by date and week
        const sortedGames = [...games].sort((a, b) => {
            if (a.week !== b.week) return a.week - b.week;
            return parseGameDate(a.gameDate) - parseGameDate(b.gameDate);
        });

        sortedGames.forEach(game => {
            const date = fmtGameDate(game.gameDate, { month: 'numeric', day: 'numeric', year: 'numeric' });
            const time = fmtGameTime(game.gameDate);

            const homeTeam = teams.find(t => t.id === game.homeTeamId)?.name || 'Unknown';
            const awayTeam = teams.find(t => t.id === game.awayTeamId)?.name || 'Unknown';

            csvRows.push([game.week, date, time, homeTeam, awayTeam, game.rink].join(','));
        });

        // Create blob and download
        const csvContent = csvRows.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;

        const seasonName = seasons.find(s => s.id === selectedSeason)?.name || 'schedule';
        a.download = `${seasonName.replace(/\s+/g, '_')}_schedule.csv`;

        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);

        showMessage('success', 'Schedule downloaded successfully!');
    };

    const handleAddWeek = async () => {
        if (!selectedSeason || !teams.length) return;

        // Calculate next week number
        const maxWeek = games.length > 0
            ? Math.max(...games.map(g => g.week || 0))
            : 0;
        const nextWeek = maxWeek + 1;

        // Calculate number of games (half the number of teams)
        const gamesPerWeek = Math.floor(teams.length / 2);

        // Use first two teams as placeholders (user will edit these)
        const placeholderHome = teams[0]?.id;
        const placeholderAway = teams[1]?.id || teams[0]?.id;

        // Create empty games locally (not in DB yet)
        const newGames = [];
        for (let i = 0; i < gamesPerWeek; i++) {
            const localGame = {
                id: `temp-${Date.now()}-${i}`, // Temporary ID for local tracking
                seasonId: selectedSeason,
                leagueId: teams[0]?.leagueId || null,
                week: nextWeek,
                gameDate: new Date().toISOString().replace('Z', ''),
                homeTeamId: placeholderHome,
                awayTeamId: placeholderAway,
                rink: 'Tubbs',
                status: 'scheduled',
                homeScore: 0,
                awayScore: 0,
                overtime: false,
                shootout: false,
                period: 1
            };
            newGames.push(localGame);
        }

        // Add to local state and pending changes
        setGames([...games, ...newGames]);
        setPendingChanges(prev => ({
            ...prev,
            addedGames: [...prev.addedGames, ...newGames]
        }));

        // Set to editing mode
        if (scheduleMode === 'saved') {
            setScheduleMode('editing');
        }
        setHasPendingChanges(true);
        showMessage('success', `Added Week ${nextWeek} with ${newGames.length} games. Click "Save Schedule" to persist.`);
    };

    const handleSaveGame = (gameData) => {
        const gameId = String(editingGame?.id || '');
        const isNewGame = gameId.startsWith('temp-');
        const isExistingGame = editingGame?.id && !isNewGame;

        // Update game in local state
        const updatedGame = {
            ...editingGame,
            ...gameData
        };

        // Update games array
        setGames(games.map(g => g.id === editingGame.id ? updatedGame : g));

        if (isNewGame) {
            // Update in addedGames
            setPendingChanges(prev => ({
                ...prev,
                addedGames: prev.addedGames.map(g =>
                    g.id === editingGame.id ? updatedGame : g
                )
            }));
        } else if (isExistingGame) {
            // Track edit for existing DB game
            setPendingChanges(prev => ({
                ...prev,
                editedGames: {
                    ...prev.editedGames,
                    [editingGame.id]: gameData
                }
            }));
        }

        setEditingGame(null);

        // Set to editing mode if we were in saved mode
        if (scheduleMode === 'saved') {
            setScheduleMode('editing');
        }
        setHasPendingChanges(true);
        showMessage('success', 'Game updated. Click "Save Schedule" to persist changes.');
    };

    const handleDeleteGame = (gameId) => {
        const gameIdStr = String(gameId || '');
        const isNewGame = gameIdStr.startsWith('temp-');

        // Remove from local games array
        setGames(games.filter(g => g.id !== gameId));

        if (isNewGame) {
            // Remove from addedGames
            setPendingChanges(prev => ({
                ...prev,
                addedGames: prev.addedGames.filter(g => g.id !== gameId)
            }));
        } else {
            // Track deletion for existing DB game
            setPendingChanges(prev => ({
                ...prev,
                deletedGameIds: [...prev.deletedGameIds, gameId],
                // Remove from editedGames if it was there
                editedGames: Object.fromEntries(
                    Object.entries(prev.editedGames).filter(([id]) => id !== gameId.toString())
                )
            }));
        }

        setEditingGame(null);

        // Set to editing mode if we were in saved mode
        if (scheduleMode === 'saved') {
            setScheduleMode('editing');
        }
        setHasPendingChanges(true);
        showMessage('success', 'Game deleted. Click "Save Schedule" to persist changes.');
    };

    const handleRevertToScheduled = async (gameId) => {
        try {
            const response = await axios.post(`${API_BASE_URL}/games/${gameId}/revert-to-scheduled`);
            setGames(games.map(g => g.id === gameId ? { ...g, ...response.data } : g));
            setEditingGame(null);
            showMessage('success', 'Game status reverted to Scheduled.');
        } catch (error) {
            showMessage('error', error.response?.data || 'Failed to revert game status.');
        }
    };

    // ── Inline editing (design's per-week editor) ──────────────────────────
    // Split a stored (UTC, no-Z) gameDate into Central date + time parts for the two inline
    // inputs — the rink's clock, not the admin's laptop's. Mirrors GameEditModal.
    const toLocalParts = (utcDateString) => toCentralInputParts(utcDateString);

    // Recombine Central date + time back to the stored ISO (no trailing Z).
    const partsToStored = (date, time) => {
        if (!date || !time) return null;
        return fromCentralInputParts(date, time);
    };

    // Apply a field patch to a game, updating local state + pending changes
    // using the same shapes handleSaveGame/handleSaveSchedule expect.
    const applyInlineEdit = (game, patch) => {
        const updated = { ...game, ...patch };
        setGames(prev => prev.map(g => (g.id === game.id ? updated : g)));

        const isNewGame = String(game.id).startsWith('temp-');
        if (isNewGame) {
            setPendingChanges(prev => ({
                ...prev,
                addedGames: prev.addedGames.map(g => (g.id === game.id ? updated : g))
            }));
        } else {
            setPendingChanges(prev => ({
                ...prev,
                editedGames: {
                    ...prev.editedGames,
                    [game.id]: {
                        homeTeamId: updated.homeTeamId,
                        awayTeamId: updated.awayTeamId,
                        gameDate: updated.gameDate,
                        rink: updated.rink,
                        week: updated.week
                    }
                }
            }));
        }

        if (scheduleMode === 'saved') setScheduleMode('editing');
        setHasPendingChanges(true);
    };

    const handleInlineTimeChange = (game, newTime) => {
        const { date } = toLocalParts(game.gameDate);
        const stored = partsToStored(date, newTime);
        if (stored) applyInlineEdit(game, { gameDate: stored });
    };

    // Setting a night's date shifts every game on it to that date, keeping each game's own time.
    // Most weeks are one night; a week played over two has a date for each.
    const handleNightDateChange = (nightGames, newDate) => {
        if (!newDate) return;
        nightGames.forEach(g => {
            const { time } = toLocalParts(g.gameDate);
            const stored = partsToStored(newDate, time || '00:00');
            if (stored) applyInlineEdit(g, { gameDate: stored });
        });
    };

    const handleRemoveWeek = (week) => {
        const weekGames = gamesByWeek[week] || [];
        setConfirmModal({
            show: true,
            title: `Remove Week ${week}?`,
            message: `This removes all ${weekGames.length} game(s) in Week ${week}. Click "Save Schedule" afterward to persist.`,
            confirmText: 'Remove Week',
            isDestructive: true,
            onConfirm: () => {
                const ids = weekGames.map(g => g.id);
                const idStrs = ids.map(String);
                setGames(prev => prev.filter(g => !ids.includes(g.id)));
                setPendingChanges(prev => ({
                    ...prev,
                    addedGames: prev.addedGames.filter(g => !ids.includes(g.id)),
                    deletedGameIds: [
                        ...prev.deletedGameIds,
                        ...ids.filter(id => !String(id).startsWith('temp-'))
                    ],
                    editedGames: Object.fromEntries(
                        Object.entries(prev.editedGames).filter(([id]) => !idStrs.includes(id))
                    )
                }));
                if (scheduleMode === 'saved') setScheduleMode('editing');
                setHasPendingChanges(true);
                showMessage('success', `Week ${week} removed. Click "Save Schedule" to persist.`);
            }
        });
    };

    const handleClearChanges = async () => {
        setConfirmModal({
            show: true,
            title: 'Discard Changes?',
            message: 'Are you sure you want to discard all changes?\n\nThis will reload the saved schedule.',
            confirmText: 'Discard Changes',
            isDestructive: true,
            onConfirm: async () => {
                // Clear pending changes
                setPendingChanges({
                    addedGames: [],
                    editedGames: {},
                    deletedGameIds: []
                });

                // Reload from DB
                await fetchGames(selectedSeason);
                showMessage('success', 'Changes discarded. Schedule reverted to saved state.');
            }
        });
    };

    /**
     * Reassign which time slot hosts a bracket fixture. Roles are unique within a week, so taking
     * one another slot holds swaps the two; demoting a slot to consolation hands its role to a
     * consolation slot. Both are enforced server-side in a single call, so the UI just mirrors the
     * result optimistically rather than issuing two PATCHes.
     */
    const handleBracketRole = async (game, weekGames, rawValue) => {
        const round = weekRoundOf(weekGames);
        if (!round) return;
        const toConsolation = rawValue === CONSOLATION;
        const newPos = toConsolation ? null : parseInt(rawValue);
        if (!toConsolation && game.bracketPosition === newPos && game.playoffRound === round) return;

        // Whichever slot has to give something up: the current holder of the target role, or (when
        // demoting) the first consolation slot, which inherits this one's role.
        const partner = toConsolation
            ? weekGames.find(g => g.id !== game.id && !g.playoffRound)
            : weekGames.find(g => g.id !== game.id && g.playoffRound === round && g.bracketPosition === newPos);

        const priorRound = game.playoffRound;
        const priorPos = game.bracketPosition;

        setGames(prev => prev.map(g => {
            if (g.id === game.id) {
                return { ...g, playoffRound: toConsolation ? null : round, bracketPosition: newPos };
            }
            if (partner && g.id === partner.id) {
                return toConsolation
                    ? { ...g, playoffRound: priorRound, bracketPosition: priorPos }
                    : { ...g, playoffRound: priorRound || null, bracketPosition: priorRound ? priorPos : null };
            }
            return g;
        }));

        if (partner) {
            setSwapFlash({ a: game.id, b: partner.id });
            clearTimeout(swapTimerRef.current);
            swapTimerRef.current = setTimeout(() => setSwapFlash(null), 1800);
        }

        try {
            await axios.patch(`${API_BASE_URL}/games/${game.id}/bracket-slot`,
                toConsolation ? { round: null } : { round, position: newPos });
        } catch (error) {
            showMessage('error', error.response?.data?.error || 'Failed to change bracket slot');
            await fetchGames(selectedSeason, true);   // resync — the swap is all-or-nothing
        }
    };

    const handleInitializeBracket = async () => {
        if (!selectedSeason || !teams.length) return;

        setConfirmModal({
            show: true,
            title: 'Initialize Playoff Bracket?',
            message: 'This will seed the playoff bracket based on current regular season standings.\n\nQuarterfinals are 1v8, 4v5, 2v7 and 3v6, so the top two seeds can only meet in the final. The higher seed is always the home team.\n\nAfter each round finishes, the next one is re-seeded: the best surviving seed plays the worst.\n\nAre you sure?',
            confirmText: 'Initialize Bracket',
            isDestructive: false,
            onConfirm: async () => {
                setLoading(true);
                try {
                    // Seed in the same order the Standings page shows, so the bracket
                    // matches what everyone has been looking at all season.
                    const sorted = sortByStandings(teams);

                    const teamIds = sorted.map(t => t.id);

                    await axios.post(`${API_BASE_URL}/games/season/${selectedSeason}/initialize-bracket`, { teamIds });

                    // Reload games to show updated bracket
                    await fetchGames(selectedSeason, true);
                    showMessage('success', `Playoff bracket initialized! Seeds: ${sorted.slice(0, 4).map((t, i) => `${i + 1}. ${t.name}`).join(', ')}...`);
                } catch (error) {
                    showMessage('error', error.response?.data || 'Failed to initialize bracket');
                } finally {
                    setLoading(false);
                }
            }
        });
    };
    const showMessage = (type, text) => {
        let messageText = text;
        if (typeof text === 'object' && text !== null) {
            messageText = text.message || text.error || JSON.stringify(text);
        }
        setMessage({ type, text: messageText });
        setTimeout(() => setMessage({ type: '', text: '' }), 5000);
    };


    const groupGamesByWeek = () => {
        const grouped = {};
        games.forEach(game => {
            const week = game.week || 'Unassigned';
            if (!grouped[week]) {
                grouped[week] = [];
            }
            grouped[week].push(game);
        });

        // Sort games within each week by date/time (earliest first)
        Object.keys(grouped).forEach(week => {
            grouped[week].sort((a, b) => {
                return new Date(a.gameDate) - new Date(b.gameDate);
            });
        });

        return grouped;
    };

    const getTeamById = (teamId) => {
        return teams.find(t => t.id === teamId);
    };

    // Helper to get valid CSS color
    const getValidColor = (color) => {
        if (!color) return '#95a5a6';

        // Map truncated DB values to valid CSS colors
        const colorMap = {
            'Lt. Blu': '#87CEEB', // SkyBlue
            'Dk. Gre': '#006400', // DarkGreen
            'White': '#FFFFFF',
            'Yellow': '#FFD700',
            'Gold': '#FFD700'
        };

        return colorMap[color] || color;
    };

    // Helper to determine text color based on background
    const getTextColor = (bgColor) => {
        if (!bgColor) return 'white';

        const lightColors = [
            'White', '#FFFFFF',
            'Yellow', '#FFD700',
            'Gold',
            'Lt. Blu', '#87CEEB', 'LightBlue'
        ];

        // Check if color is in light list (case insensitive)
        const isLight = lightColors.some(c =>
            c.toLowerCase() === bgColor.toLowerCase()
        );

        return isLight ? '#2c3e50' : 'white';
    };

    const gamesByWeek = groupGamesByWeek();
    const weeks = Object.keys(gamesByWeek).sort((a, b) => {
        if (a === 'Unassigned') return 1;
        if (b === 'Unassigned') return -1;
        return parseInt(a) - parseInt(b);
    });

    // Check if selected season is active
    const isActiveSeason = seasons.find(s => s.id === selectedSeason)?.isActive || false;

    return (
        <div className="schedule-manager">
            <div className="sched-page-header">
                <div>
                    <h1>Schedule</h1>
                    <p className="sched-subtitle">Import the rink report &amp; generate the season</p>
                    <HowToLink topic="schedule" />
                </div>
                {seasons.find(s => s.id === selectedSeason) && (
                    <span className="sched-season-badge">
                        {seasons.find(s => s.id === selectedSeason)?.name}
                    </span>
                )}
            </div>

            {message.text && (
                <div className={`message ${message.type}`}>
                    {message.text}
                </div>
            )}

            <div className="sched-cols">
            {/* LEFT: Import Schedule */}
            <div className="sched-panel sched-import">
                <h2 className="sched-panel-title">Import Schedule</h2>
                <p className="sched-panel-intro">
                    Add the Excel file from the rink, just as they sent it. The site works out the
                    weeks and sets the matchups.
                </p>

            {/* Season Selection */}
            <div className="sched-step">
                <span className="sched-step-label">Step 1 · Season</span>
                <select
                    id="seasonSelect"
                    name="seasonSelect"
                    value={selectedSeason || ''}
                    onChange={(e) => handleSeasonChange(parseInt(e.target.value))}
                    className="season-select"
                >
                    <option value="">Select a season...</option>
                    {seasons.map(season => (
                        <option key={season.id} value={season.id}>
                            {season.name} {season.isActive ? '(Active)' : ''}
                        </option>
                    ))}
                </select>
                {selectedSeason && teams.length > 0 && (
                    <p className="info">
                        {teams.length} teams found for this season
                    </p>
                )}
            </div>

            {/* File Upload */}
            {selectedSeason && isActiveSeason && (
                <div className="sched-step">
                    <span className="sched-step-label">Step 2 · Ice times</span>
                    <label
                        htmlFor="iceTimesUpload"
                        className={`sched-dropzone${isDragging ? ' is-dragging' : ''}${loading ? ' is-loading' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); if (!loading) setIsDragging(true); }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleFileDrop}
                    >
                        <svg className="sched-dropzone-icon" width="30" height="30" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        <span className="sched-dropzone-title">Choose File</span>
                        <span className="sched-dropzone-sub">Excel or CSV from the rink · drag &amp; drop or click</span>
                        <input
                            id="iceTimesUpload"
                            name="iceTimesUpload"
                            type="file"
                            accept={SPREADSHEET_FILE_TYPES}
                            onChange={handleFileUpload}
                            disabled={loading}
                            hidden
                        />
                    </label>
                    <p className="sched-template-note">
                        No file from the rink? <a href={TEMPLATE_URL} download>Download the Excel template</a> and
                        fill in the ice times yourself.
                    </p>
                    {ice && ice.problems.length === 0 && (
                        <div className="sched-file-chip">
                            <span className="sched-file-check">✓</span> {ice.fileName}
                        </div>
                    )}
                    {ice && ice.problems.length > 0 && (
                        <div className="sched-file-problems" role="alert">
                            <span className="sched-file-problems-title">{ice.fileName} wasn&apos;t added</span>
                            <ul>{ice.problems.map(p => <li key={p}>{p}</li>)}</ul>
                        </div>
                    )}
                </div>
            )}

            {/* Check the weeks, then generate */}
            {ice?.weeks.length > 0 && (() => {
                const playoffWeeks = playoffWeeksOf(ice.weeks.length);
                const iceTimes = ice.weeks.reduce((n, w) => n + w.slots.length, 0);
                const questions = ice.weeks.filter(w => w.question).length;
                return (
                    <div className="sched-step">
                        <span className="sched-step-label">Step 3 · Check the weeks</span>
                        <div className="sched-parsed-stats">
                            <div className="sched-stat">
                                <span className="sched-stat-num sched-stat-num--accent">{ice.weeks.length}</span>
                                <span className="sched-stat-label">Weeks</span>
                            </div>
                            <div className="sched-stat">
                                <span className="sched-stat-num">{ice.weeks.length - playoffWeeks}</span>
                                <span className="sched-stat-label">Regular</span>
                            </div>
                            <div className="sched-stat">
                                <span className="sched-stat-num sched-stat-num--amber">{playoffWeeks}</span>
                                <span className="sched-stat-label">Playoffs</span>
                            </div>
                        </div>
                        <p className="sched-parsed-note">
                            {iceTimes} ice times in {ice.weeks.length} weeks.
                            {playoffWeeks > 0 && ` The last ${playoffWeeks} are kept for playoffs.`}
                        </p>
                        {ice.notes.map(note => <p key={note} className="sched-parsed-note sched-parsed-warn">{note}</p>)}
                        <WeekReview
                            weeks={ice.weeks}
                            full={ice.full}
                            playoffWeeks={playoffWeeks}
                            onChange={(weeks) => setIce(prev => ({ ...prev, weeks }))}
                        />
                        {games.length > 0 ? (
                            <p className="sched-parsed-note sched-parsed-warn">
                                Schedule already exists. Reset it first to regenerate.
                            </p>
                        ) : (
                            <>
                                <button
                                    onClick={handleGenerateSchedule}
                                    disabled={loading || questions > 0}
                                    className="sched-generate-btn"
                                >
                                    {loading ? 'Generating…' : 'Generate Schedule'}
                                </button>
                                {questions > 0 && (
                                    <p className="sched-parsed-note">
                                        Answer the {questions === 1 ? 'question' : `${questions} questions`} above first.
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                );
            })()}
            </div>{/* /.sched-import */}

            {/* RIGHT: Generated Schedule */}
            <div className="sched-panel sched-generated">
                <h2 className="sched-panel-title">Generated Schedule</h2>

                {(!selectedSeason || games.length === 0) && (
                    <div className="sched-empty">
                        Add the rink&apos;s file, then Generate to build a balanced season.
                        The final 3 weeks are reserved for playoffs automatically.
                    </div>
                )}

            {/* Schedule Display */}
            {selectedSeason && games.length > 0 && (
                <div className="sched-generated-body">
                    {(() => {
                        const schedDirty = scheduleMode === 'draft' || hasPendingChanges;
                        return (
                            <div className="sched-ctrl-bar">
                                <span className="sched-ctrl-show">Show</span>
                                <select
                                    className="sched-ctrl-filter"
                                    value={selectedWeek}
                                    onChange={(e) => setSelectedWeek(e.target.value)}
                                >
                                    <option value="all">All Weeks</option>
                                    {weeks.filter(w => w !== 'Unassigned').map(week => (
                                        <option key={week} value={week}>Week {week}</option>
                                    ))}
                                </select>
                                <span className="sched-ctrl-spacer" />
                                {schedDirty ? (
                                    <>
                                        <span className="sched-unsaved-tag">
                                            <span className="sched-unsaved-dot" />Not saved to database
                                        </span>
                                        <button className="sched-ctrl-ghost" onClick={handleAddWeek} disabled={loading}>+ Add Week</button>
                                        {scheduleMode === 'draft' ? (
                                            <button className="sched-ctrl-reset" onClick={handleResetSchedule} disabled={loading}>Reset</button>
                                        ) : (
                                            <button className="sched-ctrl-ghost" onClick={handleClearChanges} disabled={loading}>Clear Changes</button>
                                        )}
                                        <button className="sched-ctrl-primary" onClick={handleSaveSchedule} disabled={loading}>
                                            {loading ? 'Saving…' : (scheduleMode === 'draft' ? 'Save Schedule' : 'Save Changes')}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <span className="sched-saved-pill">Saved</span>
                                        <button className="sched-ctrl-ghost" onClick={handleAddWeek} disabled={loading}>+ Add Week</button>
                                        <button className="sched-ctrl-download" onClick={handleDownloadSchedule} disabled={loading}>
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                                <polyline points="7 10 12 15 17 10" />
                                                <line x1="12" y1="15" x2="12" y2="3" />
                                            </svg>
                                            Download Schedule
                                        </button>
                                    </>
                                )}
                            </div>
                        );
                    })()}

                    {/* Responsive Schedule Display */}
                    {isDesktop ? (
                        // Desktop: Inline per-week editor (design)
                        <>
                        {games.some(g => g.gameType === 'PLAYOFF') && (
                            <p className="sched-bracket-legend">
                                Amber = bracket game slot · grey &ldquo;Consolation&rdquo; is the normal case in later
                                rounds. Reassigning a slot&apos;s role swaps it with whichever slot currently holds
                                that role — the matchup stays tied to the bracket position, not the time.
                                Later rounds stay TBD until the round before them is <em>completely</em> finished,
                                then they are re-seeded: best surviving seed vs worst, higher seed at home.
                            </p>
                        )}
                        <div className="sched-weeks">
                            {weeks
                                .filter(week => selectedWeek === 'all' || week === String(selectedWeek))
                                .map(week => {
                                    const weekGames = gamesByWeek[week] || [];
                                    const isPlayoffWeek = weekGames.some(g => g.gameType === 'PLAYOFF');
                                    const nights = [...new Set(weekGames.map(g => gameDateKey(g.gameDate)))]
                                        .map(date => ({ date, games: weekGames.filter(g => gameDateKey(g.gameDate) === date) }));
                                    return (
                                        <div key={week} className="sched-week">
                                            <div className="sched-week-head">
                                                <span className="sched-week-title">
                                                    {week === 'Unassigned' ? 'Unassigned' : `Week ${week}`}
                                                </span>
                                                {week !== 'Unassigned' && nights.length === 1 && (
                                                    <input
                                                        type="date"
                                                        className="sched-week-date"
                                                        value={nights[0].date}
                                                        onChange={(e) => handleNightDateChange(nights[0].games, e.target.value)}
                                                    />
                                                )}
                                                <span className={`sched-week-tag${isPlayoffWeek ? ' is-playoff' : ''}`}>
                                                    {isPlayoffWeek
                                                        ? (ROUND_LABELS[weekRoundOf(weekGames)] || 'Playoff')
                                                        : 'Regular'}
                                                </span>
                                                {/* Seeding is a first-round action, so it belongs on that week, not the page. */}
                                                {isPlayoffWeek && isActiveSeason && scheduleMode === 'saved'
                                                    && weekRoundOf(weekGames) === 'QUARTERFINAL'
                                                    && weekGames.some(g => !g.homeTeamId) && (
                                                    <button
                                                        className="sched-week-bracket-init"
                                                        onClick={handleInitializeBracket}
                                                        disabled={loading}
                                                        title="Seed the playoff bracket based on current regular season standings"
                                                    >
                                                        🏆 Initialize Playoff Bracket
                                                    </button>
                                                )}
                                                {week !== 'Unassigned' && (
                                                    <button
                                                        className="sched-week-remove"
                                                        onClick={() => handleRemoveWeek(week)}
                                                        disabled={loading}
                                                    >
                                                        Remove
                                                    </button>
                                                )}
                                            </div>
                                            <div className="sched-week-games">
                                                {weekGames.map(game => {
                                                    const { time } = toLocalParts(game.gameDate);
                                                    // A week played over more than one night gets a date above each night's games.
                                                    const night = nights.length > 1 && nights.find(n => n.games[0] === game);
                                                    const homeColor = getValidColor(getTeamById(game.homeTeamId)?.teamColor);
                                                    const awayColor = getValidColor(getTeamById(game.awayTeamId)?.teamColor);
                                                    const isReserved = game.gameType === 'PLAYOFF' && (!game.homeTeamId || !game.awayTeamId);
                                                    return (
                                                        <Fragment key={game.id}>
                                                        {night && (
                                                            <div className="sched-night-head">
                                                                <span>{fmtGameDate(game.gameDate, { weekday: 'long' })}</span>
                                                                <input
                                                                    type="date"
                                                                    className="sched-week-date"
                                                                    aria-label={`Date of the ${fmtGameDate(game.gameDate)} games`}
                                                                    value={night.date}
                                                                    onChange={(e) => handleNightDateChange(night.games, e.target.value)}
                                                                />
                                                            </div>
                                                        )}
                                                        <div className="sched-game-row">
                                                            <span className="sched-game-slot">
                                                                <input
                                                                    type="time"
                                                                    className="sched-inline-input"
                                                                    value={time}
                                                                    onChange={(e) => handleInlineTimeChange(game, e.target.value)}
                                                                />
                                                                <select
                                                                    className="sched-inline-input sched-rink-select"
                                                                    value={game.rink || ''}
                                                                    onChange={(e) => applyInlineEdit(game, { rink: e.target.value })}
                                                                >
                                                                    <option value="">Rink</option>
                                                                    <option value="Tubbs">Tubbs</option>
                                                                    <option value="Cardinal">Cardinal</option>
                                                                </select>
                                                            </span>
                                                            {isPlayoffWeek && (() => {
                                                                const round = weekRoundOf(weekGames);
                                                                if (!round) return null;
                                                                const isLocked = game.status === 'completed';
                                                                const value = roleValueOf(game, round);
                                                                const isBracket = value !== CONSOLATION;
                                                                if (isLocked) {
                                                                    // Game already played — the designation is frozen.
                                                                    return (
                                                                        <span className={`sched-role-badge${isBracket ? ' is-bracket' : ''}`}>
                                                                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none"
                                                                                stroke="currentColor" strokeWidth="2.5">
                                                                                <rect x="4" y="11" width="16" height="10" rx="2" />
                                                                                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                                                                            </svg>
                                                                            {roleLabelOf(game, round)}
                                                                        </span>
                                                                    );
                                                                }
                                                                return (
                                                                    <span className="sched-role-cell">
                                                                        <select
                                                                            className={`sched-role-select${isBracket ? ' is-bracket' : ''}`}
                                                                            value={value}
                                                                            onChange={(e) => handleBracketRole(game, weekGames, e.target.value)}
                                                                            title="Which bracket fixture is played in this slot"
                                                                        >
                                                                            {(ROLE_DEFS[round] || []).map(([pos, label]) => (
                                                                                <option key={pos} value={String(pos)}>{label}</option>
                                                                            ))}
                                                                            <option value={CONSOLATION}>Consolation</option>
                                                                        </select>
                                                                        {swapFlash && (swapFlash.a === game.id || swapFlash.b === game.id) && (
                                                                            <span className="sched-swap-flash">⇄ swapped</span>
                                                                        )}
                                                                    </span>
                                                                );
                                                            })()}
                                                            {isReserved && !isPlayoffWeek ? (
                                                                <span className="sched-reserved">Playoff — reserved (TBD)</span>
                                                            ) : (
                                                                <span className="sched-game-teams">
                                                                    <span className="sched-team-dot" style={{ background: homeColor }} />
                                                                    <select
                                                                        className="sched-inline-input sched-team-select"
                                                                        value={game.homeTeamId || ''}
                                                                        onChange={(e) => applyInlineEdit(game, { homeTeamId: e.target.value ? parseInt(e.target.value) : null })}
                                                                    >
                                                                        <option value="">TBD</option>
                                                                        {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                                                                    </select>
                                                                    <span className="sched-vs">vs</span>
                                                                    <select
                                                                        className="sched-inline-input sched-team-select"
                                                                        value={game.awayTeamId || ''}
                                                                        onChange={(e) => applyInlineEdit(game, { awayTeamId: e.target.value ? parseInt(e.target.value) : null })}
                                                                    >
                                                                        <option value="">TBD</option>
                                                                        {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                                                                    </select>
                                                                    <span className="sched-team-dot" style={{ background: awayColor }} />
                                                                </span>
                                                            )}
                                                            {game.status === 'completed' && (
                                                                <span className="sched-game-score">{game.homeScore} - {game.awayScore}</span>
                                                            )}
                                                            <button
                                                                className="sched-game-remove"
                                                                title="Remove game"
                                                                onClick={() => handleDeleteGame(game.id)}
                                                                disabled={loading}
                                                            >
                                                                ×
                                                            </button>
                                                        </div>
                                                        </Fragment>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                        </>
                    ) : (
                        // Mobile: Card View
                        <div className="schedule-grid">
                            {weeks.map(week => (
                                <div key={week} className="week-section">
                                    <h3>Week {week}</h3>
                                    <div className="games-list">
                                        {gamesByWeek[week].map(game => {
                                            const homeTeam = getTeamById(game.homeTeamId);
                                            const awayTeam = getTeamById(game.awayTeamId);
                                            const dayOfWeek = gameDayIndex(game.gameDate);
                                            const isNotFriday = dayOfWeek !== 5;
                                            const dayName = fmtGameDate(game.gameDate, { weekday: 'long' });

                                            const homeBg = getValidColor(homeTeam?.teamColor);
                                            const awayBg = getValidColor(awayTeam?.teamColor);

                                            return (
                                                <div
                                                    key={game.id}
                                                    className={`game-card clickable ${isNotFriday ? 'non-friday-game' : ''}`}
                                                    onClick={() => setEditingGame(game)}
                                                >
                                                    {isNotFriday && (
                                                        <div className="day-badge">
                                                            ⚠️ {dayName.toUpperCase()}
                                                        </div>
                                                    )}
                                                    <div className="game-time">
                                                        {game.homeTeamId && game.awayTeamId ? (
                                                            <>
                                                                {fmtGameDate(game.gameDate, { month: 'numeric', day: 'numeric', year: 'numeric' })} {' '}
                                                                {fmtGameTime(game.gameDate)}
                                                            </>
                                                        ) : (
                                                            <span className="placeholder">Click to set date/time</span>
                                                        )}
                                                    </div>
                                                    <div className="game-teams">
                                                        {game.homeTeamId && game.awayTeamId ? (
                                                            <>
                                                                <span className="team-badge" style={{
                                                                    backgroundColor: homeBg,
                                                                    color: getTextColor(homeBg)
                                                                }}>
                                                                    {homeTeam?.name || `Team ${game.homeTeamId}`}
                                                                </span>
                                                                <span className="vs">vs</span>
                                                                <span className="team-badge" style={{
                                                                    backgroundColor: awayBg,
                                                                    color: getTextColor(awayBg)
                                                                }}>
                                                                    {awayTeam?.name || `Team ${game.awayTeamId}`}
                                                                </span>
                                                            </>
                                                        ) : (
                                                            <span className="placeholder">Click to select teams</span>
                                                        )}
                                                    </div>
                                                    <div className="game-rink">{game.rink}</div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}


                    {/* Bracket seeding now lives on the quarterfinal week's header, where the
                        coordinator is already working, rather than at the bottom of the page. */}
                </div >
            )}
            </div>{/* /.sched-generated */}
            </div>{/* /.sched-cols */}

            {/* Confirmation Modal */}
            {
                confirmModal.show && (
                    <div className="resume-modal-overlay">
                        <div className="resume-modal-content">
                            <h3>{confirmModal.title}</h3>
                            <p>{confirmModal.message}</p>
                            <div className="resume-modal-actions">
                                <button
                                    className="btn-secondary"
                                    onClick={() => setConfirmModal({ ...confirmModal, show: false })}
                                >
                                    Cancel
                                </button>
                                <button
                                    className={`btn-primary ${confirmModal.isDestructive ? 'btn-danger' : ''}`}
                                    onClick={() => {
                                        confirmModal.onConfirm();
                                        setConfirmModal({ ...confirmModal, show: false });
                                    }}
                                >
                                    {confirmModal.confirmText}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Game Edit Modal */}
            {
                editingGame && (
                    <GameEditModal
                        game={editingGame}
                        teams={teams}
                        onClose={() => setEditingGame(null)}
                        onSave={handleSaveGame}
                        onDelete={handleDeleteGame}
                        onRevertToScheduled={handleRevertToScheduled}
                    />
                )
            }
        </div >
    );
};

export default ScheduleManager;
