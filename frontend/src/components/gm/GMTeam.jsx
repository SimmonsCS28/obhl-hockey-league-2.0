import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../services/api';
import SectionTip from '../common/SectionTip';
import HowToLink from '../admin/howto/HowToLink';
import GameDay from '../attendance/GameDay';
import './GMTeam.css';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';

// Section tip copy. It lives here rather than in Dashboard so that both routes GMTeam renders on
// get it, and so a capability and the line promising it change together. Read off the roster
// table below, not off the handoff: the email column is readOnly, so the "fix a teammate's email"
// line the design carried would have promised something the GM cannot do.
const TEAM_TIP = {
    lines: [
        'Rename your team — the new name shows league-wide immediately.',
        'Click into any jersey number box and type the new number, 1–99.',
        'Set a player’s skill rating with the − and + buttons, 1 to 10.',
        'Jersey and rating edits stage up until you hit Save Changes.',
        'Copy the whole roster’s emails to your clipboard.',
    ],
    footnote: 'Goals, assists and PIM come from scoresheets. Emails are read-only here.',
};
// Where the league has attendance on. A tip holds five lines at most, so the roster ones are combined.
const GAME_DAY_TIP = {
    ...TEAM_TIP,
    lines: [
        TEAM_TIP.lines[0],
        'See who’s Going, Out or hasn’t answered, and answer for a player.',
        'Set jersey numbers and skill ratings, then hit Save Changes.',
        TEAM_TIP.lines.at(-1),
    ],
};

const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
};

// Team name bounds. The column is varchar(100), but the longest name the league has ever used is
// 19 characters, so 32 is a generous typo guard that still fits the standings and roster layouts.
const NAME_MAX = 32;
const NAME_MIN = 2;

// Collapse a detailed position code to F / D / G for the roster chip.
const shortPos = (pos) => {
    if (!pos) return '—';
    const p = String(pos).toUpperCase();
    if (p === 'G' || p.startsWith('GOAL')) return 'G';
    if (p === 'D' || p.startsWith('DEF')) return 'D';
    return 'F';
};

/**
 * `playerAnswers`, `onAnswered` and `onGameDay` keep the dashboard and the Game day list in step.
 * `onRenamed(teamId, name)` tells it the team has a new name.
 */
function GMTeam({ playerAnswers, onAnswered, onGameDay, onRenamed }) {
    const { user } = useAuth();
    const [roster, setRoster] = useState([]);
    const [teamInfo, setTeamInfo] = useState(null);
    const [myPlayerId, setMyPlayerId] = useState(null);
    const [hasGameDay, setHasGameDay] = useState(false);
    const showGameDay = useCallback(shown => { setHasGameDay(shown); onGameDay?.(shown); }, [onGameDay]);
    const [playerStats, setPlayerStats] = useState({});
    const [editedPlayers, setEditedPlayers] = useState({});
    const [editedSkills, setEditedSkills] = useState({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState(null);
    const [emailsCopied, setEmailsCopied] = useState(false);

    // Team name editing
    const [isEditingName, setIsEditingName] = useState(false);
    const [editedName, setEditedName] = useState('');
    const [savingName, setSavingName] = useState(false);
    const [nameError, setNameError] = useState(null);
    const [savedFlash, setSavedFlash] = useState(false);
    const nameInputRef = useRef(null);
    // Enter and the Save button can both fire a save, so guard with a ref rather than the
    // savingName state: a second call can arrive before React has re-rendered.
    const savingNameRef = useRef(false);

    useEffect(() => {
        if (user) {
            fetchAll();
        }
    }, [user]);

    const fetchAll = async () => {
        try {
            // Resolve current team via player dashboard — looks up by email + active season
            // so we always get the current season's team regardless of user.teamId being stale.
            const dashData = await api.getPlayerDashboard();
            const currentTeamId = dashData?.team?.id;
            const currentSeasonId = dashData?.team?.seasonId;

            if (!currentTeamId) {
                setLoading(false);
                return;
            }

            setTeamInfo(dashData.team);
            setMyPlayerId(dashData.playerId);

            const rosterRes = await axios.get(
                `${API_BASE_URL}/gm/team/${currentTeamId}/roster?seasonId=${currentSeasonId}`,
                { headers: getAuthHeaders() }
            );
            // Stable order by jersey number
            const sorted = [...rosterRes.data].sort(
                (a, b) => (parseInt(a.jerseyNumber) || 999) - (parseInt(b.jerseyNumber) || 999)
            );
            setRoster(sorted);

            if (currentSeasonId) {
                await fetchPlayerStats(currentTeamId, currentSeasonId);
            }
        } catch (error) {
            console.error('Failed to load team data:', error);
            showMessage('error', 'Failed to load team data');
        } finally {
            setLoading(false);
        }
    };

    const fetchPlayerStats = async (teamId, seasonId) => {
        try {
            const response = await axios.get(
                `${API_BASE_URL}/stats/players?seasonId=${seasonId}&teamId=${teamId}`,
                { headers: getAuthHeaders() }
            );
            const statsMap = {};
            (response.data || []).forEach(stat => {
                statsMap[stat.playerId] = stat;
            });
            setPlayerStats(statsMap);
        } catch (error) {
            console.error('Failed to load player stats:', error);
            // Non-fatal — stats just won't show
        }
    };

    const handleJerseyChange = (playerId, newValue) => {
        setEditedPlayers(prev => ({ ...prev, [playerId]: newValue }));
    };

    const currentSkill = (player) =>
        parseInt(editedSkills[player.id] ?? player.skillRating ?? 0) || 0;

    const stepSkill = (player, delta) => {
        const next = Math.max(1, Math.min(10, currentSkill(player) + delta));
        setEditedSkills(prev => ({ ...prev, [player.id]: next }));
    };

    // Column sorting — functionality restored from the pre-redesign roster table;
    // not yet through a design pass (plain click-to-sort headers with an arrow for now).
    const [sortConfig, setSortConfig] = useState({ key: 'jerseyNumber', direction: 'ascending' });

    const requestSort = (key) => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'ascending' ? 'descending' : 'ascending',
        }));
    };

    const sortIcon = (key) => {
        if (sortConfig.key !== key) return null;
        return sortConfig.direction === 'ascending' ? ' ▲' : ' ▼';
    };

    const sortValue = (player, key) => {
        const stats = playerStats[player.id] || {};
        switch (key) {
            case 'jerseyNumber':
                return parseInt(player.jerseyNumber) || 0;
            case 'lastName':
                return `${(player.lastName || '').toLowerCase()} ${(player.firstName || '').toLowerCase()}`;
            case 'position':
                return shortPos(player.position);
            case 'skillRating':
                return currentSkill(player);
            case 'goals':
                return stats.goals || 0;
            case 'assists':
                return stats.assists || 0;
            case 'points':
                return (stats.goals || 0) + (stats.assists || 0);
            case 'penaltyMinutes':
                return stats.penaltyMinutes || 0;
            default:
                return 0;
        }
    };

    const sortedRoster = [...roster].sort((a, b) => {
        const aVal = sortValue(a, sortConfig.key);
        const bVal = sortValue(b, sortConfig.key);
        if (aVal < bVal) return sortConfig.direction === 'ascending' ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === 'ascending' ? 1 : -1;
        return 0;
    });

    const changeCount = Object.keys(editedPlayers).length + Object.keys(editedSkills).length;

    const handleSave = async () => {
        setSaving(true);
        try {
            for (const [playerId, jerseyNumber] of Object.entries(editedPlayers)) {
                await axios.patch(
                    `${API_BASE_URL}/gm/players/${playerId}/jersey`,
                    { jerseyNumber: parseInt(jerseyNumber) },
                    { headers: getAuthHeaders() }
                );
            }
            for (const [playerId, skillRating] of Object.entries(editedSkills)) {
                await axios.patch(
                    `${API_BASE_URL}/gm/players/${playerId}/skill`,
                    { skillRating: parseInt(skillRating) },
                    { headers: getAuthHeaders() }
                );
            }
            showMessage('success', `${changeCount} player update(s) saved!`);
            const rosterRes = await axios.get(
                `${API_BASE_URL}/gm/team/${teamInfo.id}/roster?seasonId=${teamInfo.seasonId}`,
                { headers: getAuthHeaders() }
            );
            const sorted = [...rosterRes.data].sort(
                (a, b) => (parseInt(a.jerseyNumber) || 999) - (parseInt(b.jerseyNumber) || 999)
            );
            setRoster(sorted);
            setEditedPlayers({});
            setEditedSkills({});
        } catch {
            showMessage('error', 'Failed to save changes');
        } finally {
            setSaving(false);
        }
    };

    // Focus and select here rather than with autoFocus: autoFocus lands before the input is laid
    // out and the selection comes back collapsed, so the GM has to select the old name by hand.
    useEffect(() => {
        if (isEditingName) {
            nameInputRef.current?.focus();
            nameInputRef.current?.select();
        }
    }, [isEditingName]);

    const startEditName = () => {
        setEditedName(teamInfo?.name || '');
        setNameError(null);
        setSavedFlash(false);
        setIsEditingName(true);
    };

    // Blur cancels rather than saves -- a rename is deliberate, and the roster inputs below are
    // the only save-on-blur controls here. Ignored mid-save so an in-flight PUT can still report.
    const cancelEditName = () => {
        if (savingNameRef.current) return;
        setIsEditingName(false);
        setNameError(null);
    };

    const handleSaveTeamName = async () => {
        if (savingNameRef.current) return;
        const trimmed = editedName.trim();
        if (trimmed === teamInfo?.name) {
            setIsEditingName(false);
            return;
        }
        if (trimmed.length < NAME_MIN) {
            setNameError(`Team names need at least ${NAME_MIN} characters.`);
            nameInputRef.current?.focus();
            return;
        }
        savingNameRef.current = true;
        setNameError(null);
        setSavingName(true);
        try {
            await axios.put(
                `${API_BASE_URL}/teams/${teamInfo.id}`,
                { name: trimmed },
                { headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' } }
            );
            setTeamInfo(prev => ({ ...prev, name: trimmed }));
            onRenamed?.(teamInfo.id, trimmed);
            setIsEditingName(false);
            setSavedFlash(true);
            setTimeout(() => setSavedFlash(false), 2600);
        } catch (error) {
            console.error('Failed to rename team:', error);
            // The gateway rejects a name already used in this season with a plain-text reason.
            // It goes on the hint line beside the field, not in the toast: the GM is still in the
            // editor and needs to see what to change without the message timing out on them.
            const reason = typeof error.response?.data === 'string' && error.response.data.trim()
                ? error.response.data
                : 'Failed to save team name.';
            setNameError(reason);
            nameInputRef.current?.focus();
        } finally {
            savingNameRef.current = false;
            setSavingName(false);
        }
    };

    const handleCopyEmails = () => {
        const emails = roster
            .map(p => p.email)
            .filter(email => email && email.toLowerCase() !== user?.email?.toLowerCase())
            .join(', ');
        if (!emails) {
            showMessage('error', 'No player emails found');
            return;
        }
        const flash = () => {
            setEmailsCopied(true);
            clearTimeout(handleCopyEmails._t);
            handleCopyEmails._t = setTimeout(() => setEmailsCopied(false), 2000);
        };
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(emails)
                .then(flash)
                .catch(() => showMessage('error', 'Failed to copy — check browser clipboard permissions'));
        } else {
            // Fallback for non-secure contexts
            const ta = document.createElement('textarea');
            ta.value = emails;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); flash(); }
            catch { showMessage('error', 'Failed to copy'); }
            document.body.removeChild(ta);
        }
    };

    const showMessage = (type, text) => {
        setMessage({ type, text });
        setTimeout(() => setMessage(null), 3000);
    };

    if (loading) return <div className="gm-team-loading">Loading…</div>;

    return (
        <div className="gm-team">
            <div className="gm-team-head">
                <div className="gm-team-headings">
                    <div className="obi-sectiontip-row">
                        <h2 className="gm-team-title">Team Management</h2>
                        <SectionTip id="team-management" section="Team Management" {...(hasGameDay ? GAME_DAY_TIP : TEAM_TIP)} />
                        <HowToLink topic="gm-dashboard" />
                    </div>

                    {/* The team name is a captioned field, not styled-down text: the caption names
                        the value, the box gives it field chrome and the chip carries the verb, so
                        the control reads as editable with no hover and no prior knowledge. */}
                    <div className="obi-gmname-caption">Your team name</div>

                    {isEditingName ? (
                        <div>
                            <div className="obi-gmname-editrow">
                                <input
                                    ref={nameInputRef}
                                    className={`obi-gmname-input${nameError ? ' obi-gmname-input--error' : ''}`}
                                    value={editedName}
                                    onChange={e => setEditedName(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter') handleSaveTeamName();
                                        if (e.key === 'Escape') cancelEditName();
                                    }}
                                    onBlur={cancelEditName}
                                    maxLength={NAME_MAX}
                                    aria-label="Team name"
                                />
                                {/* preventDefault on mousedown so the blur that cancels the edit
                                    doesn't unmount these before their click lands. */}
                                <button
                                    type="button"
                                    className="obi-gmname-save"
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={handleSaveTeamName}
                                    disabled={savingName}
                                >
                                    {savingName ? 'Saving…' : 'Save'}
                                </button>
                                <button
                                    type="button"
                                    className="obi-gmname-cancel"
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={cancelEditName}
                                >
                                    Cancel
                                </button>
                            </div>
                            <div
                                className={`obi-gmname-hint${nameError ? ' obi-gmname-hint--error' : ''}`}
                                aria-live="polite"
                            >
                                {nameError || `Enter to save · Esc to cancel · up to ${NAME_MAX} characters`}
                            </div>
                        </div>
                    ) : (
                        <div className="obi-gmname-rest">
                            {/* A div, not a button: index.css's bare `button` rule forces
                                height/inline-flex/white text and an !important radius. */}
                            <div
                                className="obi-gmname-field"
                                role="button"
                                tabIndex={0}
                                aria-label={`Rename team, currently ${teamInfo?.name || 'My Team'}`}
                                onClick={startEditName}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        startEditName();
                                    }
                                }}
                            >
                                <span className="obi-gmname-value">{teamInfo?.name || 'My Team'}</span>
                                <span className="obi-gmname-cta">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M12 20h9" />
                                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </svg>
                                    Rename
                                </span>
                            </div>
                            <span className="obi-gmname-saved" aria-live="polite">
                                {savedFlash ? '✓ Saved' : ''}
                            </span>
                        </div>
                    )}

                    <p className="gm-team-sub">Edit jersey numbers and skill ratings for your roster. Changes save to your team.</p>
                </div>

                <div className="gm-team-actions">
                    {changeCount > 0 && (
                        <button className="gm-save-btn" onClick={handleSave} disabled={saving}>
                            {saving ? 'Saving…' : `Save Changes (${changeCount})`}
                        </button>
                    )}
                    {roster.length > 0 && (
                        <button
                            className={`gm-copy-btn${emailsCopied ? ' is-copied' : ''}`}
                            onClick={handleCopyEmails}
                            title="Copy all player emails to clipboard"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                            {emailsCopied ? 'Copied!' : 'Copy Emails'}
                        </button>
                    )}
                </div>
            </div>

            {message && (
                <div className={`gm-msg gm-msg-${message.type}`}>{message.text}</div>
            )}

            {teamInfo && <GameDay teamId={teamInfo.id} myPlayerId={myPlayerId} playerAnswers={playerAnswers}
                onAnswered={onAnswered} onShown={showGameDay} />}

            <div className="gm-roster">
                {roster.length > 0 ? (
                    <div className="gm-roster-scroll">
                        <div className="gm-roster-head">
                            <span
                                className="gm-col gm-col-jersey gm-col-sortable"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('jerseyNumber')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('jerseyNumber'); }}
                            >Jersey{sortIcon('jerseyNumber')}</span>
                            <span
                                className="gm-col gm-col-player gm-col-sortable"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('lastName')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('lastName'); }}
                            >Player{sortIcon('lastName')}</span>
                            <span className="gm-col gm-col-email">Email</span>
                            <span
                                className="gm-col gm-col-pos gm-col-sortable"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('position')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('position'); }}
                            >Pos{sortIcon('position')}</span>
                            <span
                                className="gm-col gm-col-stat gm-col-sortable" title="Goals"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('goals')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('goals'); }}
                            >G{sortIcon('goals')}</span>
                            <span
                                className="gm-col gm-col-stat gm-col-sortable" title="Assists"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('assists')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('assists'); }}
                            >A{sortIcon('assists')}</span>
                            <span
                                className="gm-col gm-col-stat gm-col-sortable" title="Points"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('points')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('points'); }}
                            >P{sortIcon('points')}</span>
                            <span
                                className="gm-col gm-col-pim gm-col-sortable" title="Penalty Minutes"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('penaltyMinutes')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('penaltyMinutes'); }}
                            >PIM{sortIcon('penaltyMinutes')}</span>
                            <span
                                className="gm-col gm-col-skill gm-col-sortable"
                                role="button" tabIndex={0}
                                onClick={() => requestSort('skillRating')}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') requestSort('skillRating'); }}
                            >Skill Rating{sortIcon('skillRating')}</span>
                        </div>
                        {sortedRoster.map(player => {
                            const stats = playerStats[player.id] || {};
                            const g = stats.goals || 0;
                            const a = stats.assists || 0;
                            const pim = stats.penaltyMinutes || 0;
                            const rating = currentSkill(player);
                            return (
                                <div className="gm-roster-row" key={player.id}>
                                    <span className="gm-col gm-col-jersey">
                                        <span className="gm-hash">#</span>
                                        <input
                                            type="number"
                                            min="1"
                                            max="99"
                                            className="gm-jersey-input"
                                            value={editedPlayers[player.id] ?? player.jerseyNumber ?? ''}
                                            onChange={(e) => handleJerseyChange(player.id, e.target.value)}
                                        />
                                    </span>
                                    <span className="gm-col gm-col-player">{player.firstName} {player.lastName}</span>
                                    <span className="gm-col gm-col-email">
                                        <input
                                            type="email"
                                            className="gm-email-input"
                                            value={player.email || ''}
                                            readOnly
                                            title={player.email || ''}
                                        />
                                    </span>
                                    <span className="gm-col gm-col-pos">
                                        <span className="gm-pos-chip">{shortPos(player.position)}</span>
                                    </span>
                                    <span className="gm-col gm-col-stat">{g}</span>
                                    <span className="gm-col gm-col-stat">{a}</span>
                                    <span className="gm-col gm-col-stat gm-col-points">{g + a}</span>
                                    <span className="gm-col gm-col-pim">{pim}</span>
                                    <span className="gm-col gm-col-skill">
                                        <button className="gm-step" onClick={() => stepSkill(player, -1)} aria-label="Decrease skill">−</button>
                                        <span className="gm-skill-meter">
                                            <span className="gm-skill-num">{rating || '—'}</span>
                                            <span className="gm-skill-bar">
                                                <span className="gm-skill-fill" style={{ width: `${Math.max(0, Math.min(10, rating)) * 10}%` }} />
                                            </span>
                                        </span>
                                        <button className="gm-step" onClick={() => stepSkill(player, 1)} aria-label="Increase skill">+</button>
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <p className="gm-no-data">No players on roster</p>
                )}
            </div>
        </div>
    );
}

export default GMTeam;
