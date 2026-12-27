import { usePublicSeason } from '../contexts/SeasonContext';
import SeasonSelector from './common/SeasonSelector';
import useSeasonList from './common/useSeasonList';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PlayoffBracket from './PlayoffBracket';
import { resolveTeamColor } from '../constants/teamColors';
import { earliestUpcomingWeek, isPastGameDay } from '../utils/currentWeek';
import heroBg from '../assets/images/buzzard-full.jpg';
import { parseGameDate, fmtGameDate, fmtGameTime } from '../utils/gameTime';
import './SchedulePage.css';

const ROUND_LABELS = { QUARTERFINAL: 'Quarterfinal', SEMIFINAL: 'Semifinal', FINAL: 'Championship' };

const computeCurrentWeek = (gamesList) =>
    earliestUpcomingWeek(gamesList.filter(g => g.gameType !== 'PLAYOFF'));

// Once the last regular-season game day has passed, the playoffs are what
// people come to the Schedule for — open on that tab instead of on a finished
// regular season. `every` on an empty list also covers a playoff-only season.
const playoffsAreCurrent = (gamesList) => {
    if (!gamesList.some(g => g.gameType === 'PLAYOFF')) return false;
    return gamesList
        .filter(g => g.gameType !== 'PLAYOFF' && g.gameDate)
        .every(isPastGameDay);
};

const SchedulePage = () => {
    const navigate = useNavigate();
    const { seasons, selectedSeasonId: selectedSeason, setSelectedSeasonId: setSelectedSeason, needsLeague } = usePublicSeason();
    const teamData = useSeasonList('/api/v1/teams', selectedSeason);
    const gameData = useSeasonList('/games-api/games', selectedSeason);
    const teams = teamData.rows;
    const games = gameData.rows;
    const loading = teamData.loading || gameData.loading;
    const error = teamData.error || gameData.error;
    const [filters, setFilters] = useState({});
    const current = filters.seasonId === selectedSeason ? filters : {};
    const selectedTeam = current.team || 'all';
    const selectedWeek = current.week || String(computeCurrentWeek(games) ?? 'all');
    const activeTab = current.tab || (playoffsAreCurrent(games) ? 'playoffs' : 'regular');
    const changeFilter = (key, value) => setFilters({ ...current, seasonId: selectedSeason, [key]: value });
    const [showCompleted, setShowCompleted] = useState(true);
    const [showCalendarModal, setShowCalendarModal] = useState(false);

    const teamById = (id) => teams.find(t => t.id === id);
    const teamName = (id) => teamById(id)?.name || 'TBD';
    const teamColor = (id) => resolveTeamColor(teamById(id)?.teamColor);

    const regularSeasonGames = games.filter(g => g.gameType !== 'PLAYOFF');
    const playoffGames = games.filter(g => g.gameType === 'PLAYOFF');
    const hasPlayoffs = playoffGames.length > 0;

    // A playoff week has an ice slot for every team but only a handful of bracket
    // fixtures; the leftovers are consolation games, which carry no playoffRound
    // and so never reach the bracket. Listed under it so they're still findable.
    const bracketGames = playoffGames.filter(g => g.playoffRound);
    const consolationGames = playoffGames.filter(g => !g.playoffRound);
    const consolationWeeks = [...new Set(consolationGames.map(g => g.week).filter(w => w != null))]
        .sort((a, b) => a - b);
    const currentConsolationWeek = earliestUpcomingWeek(consolationGames);
    const roundOfWeek = (w) => ROUND_LABELS[bracketGames.find(g => g.week === w)?.playoffRound];

    const availableWeeks = [...new Set(regularSeasonGames.map(g => g.week).filter(w => w != null))]
        .sort((a, b) => a - b);

    const currentWeek = computeCurrentWeek(games);

    const weekStatus = (wkGames, isCurrent) => {
        if (wkGames.length > 0 && wkGames.every(g => g.status === 'completed')) {
            return { label: 'Completed', cls: 'is-completed' };
        }
        // Every game day has gone by but not every game got a score (past seasons
        // brought over from DaySmart have many). Not "This Week", even when a
        // finished season falls back to opening on its last week.
        if (wkGames.length > 0 && wkGames.every(isPastGameDay)) {
            return { label: 'Past', cls: 'is-past' };
        }
        if (isCurrent) return { label: 'This Week', cls: 'is-thisweek' };
        return { label: 'Scheduled', cls: 'is-scheduled' };
    };

    const weekRange = (wkGames) => {
        const dates = wkGames.map(g => parseGameDate(g.gameDate)).sort((a, b) => a - b);
        if (dates.length === 0) return '';
        const first = fmtGameDate(dates[0]);
        const last = fmtGameDate(dates[dates.length - 1]);
        return first === last ? first : `${first} – ${last}`;
    };

    const filtered = regularSeasonGames.filter(g => {
        const weekMatch = selectedWeek === 'all' || g.week === parseInt(selectedWeek);
        const teamMatch = selectedTeam === 'all' ||
            g.homeTeamId === parseInt(selectedTeam) || g.awayTeamId === parseInt(selectedTeam);
        const completedMatch = showCompleted || g.status !== 'completed';
        return weekMatch && teamMatch && completedMatch;
    });

    const weeksToShow = availableWeeks.filter(w => filtered.some(g => g.week === w));

    const generateICS = (teamId) => {
        const team = teams.find(t => t.id === teamId);
        if (!team) return;
        const teamGames = games.filter(g => g.homeTeamId === teamId || g.awayTeamId === teamId);
        const lines = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OBHL//Hockey Schedule//EN',
            'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
            `X-WR-CALNAME:${team.name} - OBHL Schedule`, 'X-WR-TIMEZONE:America/Chicago',
        ];
        const fmtICS = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        teamGames.forEach((game) => {
            const start = parseGameDate(game.gameDate);
            const end = new Date(start.getTime() + 90 * 60 * 1000);
            lines.push(
                'BEGIN:VEVENT', `UID:obhl-game-${game.id}@oldbuzzardhockey.com`,
                `DTSTAMP:${fmtICS(new Date())}`, `DTSTART:${fmtICS(start)}`, `DTEND:${fmtICS(end)}`,
                `SUMMARY:${teamName(game.homeTeamId)} vs ${teamName(game.awayTeamId)}`,
                `LOCATION:${game.rink || 'TBD'}`,
                `DESCRIPTION:Week ${game.week || 'TBD'} - ${teamName(game.homeTeamId)} vs ${teamName(game.awayTeamId)}`,
                'STATUS:CONFIRMED', 'SEQUENCE:0', 'END:VEVENT'
            );
        });
        lines.push('END:VCALENDAR');
        const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
        const link = document.createElement('a');
        link.href = window.URL.createObjectURL(blob);
        link.download = `${team.name.replace(/\s+/g, '_')}_Schedule.ics`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setShowCalendarModal(false);
    };

    const renderGameRow = (game) => {
        const done = game.status === 'completed';
        const live = game.status === 'in_progress';
        // Its day has gone by and no score was ever entered: not upcoming, so no
        // start time and no Preview call-to-action, but its details stay reachable.
        const unscored = !done && !live && isPastGameDay(game);
        const rowCls = done ? 'is-done' : live ? 'is-live' : unscored ? 'is-unscored' : 'is-upcoming';
        const btnCls = done ? 'obi-btn-recap' : live ? 'obi-btn-view' : unscored ? 'obi-btn-details' : 'obi-btn-preview';
        const btnLabel = done ? 'Recap' : live ? 'View' : unscored ? 'Details' : 'Preview';
        const day = fmtGameDate(game.gameDate, { weekday: 'short' }).toUpperCase();
        const date = fmtGameDate(game.gameDate);
        const time = fmtGameTime(game.gameDate);
        const homeWin = done && game.homeScore > game.awayScore;
        const awayWin = done && game.awayScore > game.homeScore;

        return (
            <div key={game.id} className={`obi-game-row ${rowCls}`}>
                <div className="obi-game-date">
                    <div className="obi-game-day">{day}</div>
                    <div className="obi-game-datenum">{date}</div>
                </div>

                <div className="obi-game-match">
                    <div className="obi-game-teams">
                        <span className="obi-game-team obi-game-team-home">
                            {game.homeTeamId ? (
                                <Link to={`/teams/${game.homeTeamId}`} className="obi-game-team-name">{teamName(game.homeTeamId)}</Link>
                            ) : <span className="obi-game-team-name obi-tbd">TBD</span>}
                            <span className="obi-team-dot" style={{ background: teamColor(game.homeTeamId) }} />
                        </span>

                        {done || live ? (
                            <span className="obi-game-score">
                                <span className={done ? (homeWin ? 'obi-win' : 'obi-lose') : 'obi-win'}>{game.homeScore ?? 0}</span>
                                <span className="obi-score-sep">–</span>
                                <span className={done ? (awayWin ? 'obi-win' : 'obi-lose') : 'obi-win'}>{game.awayScore ?? 0}</span>
                            </span>
                        ) : (
                            <span className="obi-game-vs">VS</span>
                        )}

                        <span className="obi-game-team obi-game-team-away">
                            <span className="obi-team-dot" style={{ background: teamColor(game.awayTeamId) }} />
                            {game.awayTeamId ? (
                                <Link to={`/teams/${game.awayTeamId}`} className="obi-game-team-name">{teamName(game.awayTeamId)}</Link>
                            ) : <span className="obi-game-team-name obi-tbd">TBD</span>}
                        </span>
                    </div>
                    <div className="obi-game-meta">
                        {live ? (
                            <span className="obi-live-badge"><span className="obi-live-dot" />Live</span>
                        ) : done ? 'Final' : unscored ? 'No score recorded' : time}{game.rink ? ` · ${game.rink}` : ''}
                    </div>
                </div>

                <button
                    className={`obi-game-btn ${btnCls}`}
                    onClick={() => navigate(`/game/${game.id}/${done ? 'recap' : live ? 'live' : 'preview'}`)}
                >
                    {btnLabel}
                </button>
            </div>
        );
    };

    return (
        <div className="obi-page obi-schedule">
            <section className="obi-page-hero">
                <img src={heroBg} alt="" className="obi-page-hero-bg" />
                <div className="obi-page-hero-overlay" />
                <div className="obi-page-hero-inner">
                    <div className="obi-eyebrow">Old Buzzard Hockey League</div>
                    <h1 className="obi-page-title">SCHEDULE</h1>
                    <p className="obi-page-sub">All games at the Sun Prairie Ice Arena.</p>
                </div>
            </section>

            <section className="obi-schedule-body" aria-busy={loading}>
                <div className="obi-container">
                    {/* Toolbar */}
                    <div className="obi-schedule-toolbar">
                        <div className="obi-schedule-selects">
                            <SeasonSelector seasons={seasons} selectedSeasonId={selectedSeason} onChange={setSelectedSeason} />
                            <select
                                className="obi-season-select"
                                value={selectedTeam}
                                onChange={(e) => changeFilter('team', e.target.value)}
                            >
                                <option value="all">All Teams</option>
                                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                            {/* Functionality restored from the pre-redesign schedule; not yet
                                through a design pass — plain checkbox for now. */}
                            <label className="obi-show-completed">
                                <input
                                    type="checkbox"
                                    checked={showCompleted}
                                    onChange={(e) => setShowCompleted(e.target.checked)}
                                />
                                Show Completed Games
                            </label>
                        </div>
                        <button className="obi-ghost-btn" disabled={!selectedSeason} onClick={() => setShowCalendarModal(true)}>
                            ⤓ Download Calendar
                        </button>
                    </div>

                    {/* Playoff tabs */}
                    {hasPlayoffs && (
                        <div className="obi-schedule-tabs">
                            <button
                                className={`obi-chip ${activeTab === 'regular' ? 'is-active' : ''}`}
                                onClick={() => changeFilter('tab', 'regular')}
                            >Regular Season</button>
                            <button
                                className={`obi-chip ${activeTab === 'playoffs' ? 'is-active' : ''}`}
                                onClick={() => changeFilter('tab', 'playoffs')}
                            >Playoffs</button>
                        </div>
                    )}

                    {/* Week filter chips (regular season) */}
                    {activeTab === 'regular' && availableWeeks.length > 0 && (
                        <div className="obi-week-chips">
                            <button
                                className={`obi-chip ${selectedWeek === 'all' ? 'is-active' : ''}`}
                                onClick={() => changeFilter('week', 'all')}
                            >All Weeks</button>
                            {availableWeeks.map(w => (
                                <button
                                    key={w}
                                    className={`obi-chip ${selectedWeek === String(w) ? 'is-active' : ''}`}
                                    onClick={() => changeFilter('week', String(w))}
                                >Week {w}</button>
                            ))}
                        </div>
                    )}

                    {loading ? (
                        <div className="obi-schedule-msg">Loading games…</div>
                    ) : error ? <p role="alert">{error}</p> : activeTab === 'playoffs' ? (
                        <>
                            <PlayoffBracket games={bracketGames} teams={teams} />
                            {consolationGames.length > 0 && (
                                <div className="obi-consolation">
                                    <div className="obi-consolation-head">
                                        <h2 className="obi-consolation-title">Consolation Games</h2>
                                        <p className="obi-consolation-sub">
                                            Playoff-week games for teams outside the bracket. These don't
                                            affect the bracket, but they're on the ice all the same.
                                        </p>
                                    </div>
                                    <div className="obi-weeks">
                                        {consolationWeeks.map(w => {
                                            const wkGames = consolationGames
                                                .filter(g => g.week === w)
                                                .sort((a, b) => parseGameDate(a.gameDate) - parseGameDate(b.gameDate));
                                            const status = weekStatus(wkGames, w === currentConsolationWeek);
                                            const round = roundOfWeek(w);
                                            return (
                                                <div key={w} className="obi-week-block">
                                                    <div className="obi-week-block-head">
                                                        <span className="obi-week-block-label">Week {w}</span>
                                                        <span className="obi-week-block-range">
                                                            {weekRange(wkGames)}{round ? ` · ${round} week` : ''}
                                                        </span>
                                                        <span className={`obi-week-badge ${status.cls}`}>{status.label}</span>
                                                        <span className="obi-week-rule" />
                                                    </div>
                                                    <div className="obi-week-games">
                                                        {wkGames.map(renderGameRow)}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </>
                    ) : weeksToShow.length === 0 ? (
                        <div className="obi-schedule-msg">{needsLeague ? 'Choose a league above to see its schedule.' : 'No games scheduled yet.'}</div>
                    ) : (
                        <div className="obi-weeks">
                            {weeksToShow.map(w => {
                                const wkGames = filtered
                                    .filter(g => g.week === w)
                                    .sort((a, b) => parseGameDate(a.gameDate) - parseGameDate(b.gameDate));
                                const status = weekStatus(regularSeasonGames.filter(g => g.week === w), w === currentWeek);
                                return (
                                    <div key={w} className="obi-week-block">
                                        <div className="obi-week-block-head">
                                            <span className="obi-week-block-label">Week {w}</span>
                                            <span className="obi-week-block-range">{weekRange(wkGames)}</span>
                                            <span className={`obi-week-badge ${status.cls}`}>{status.label}</span>
                                            <span className="obi-week-rule" />
                                        </div>
                                        <div className="obi-week-games">
                                            {wkGames.map(renderGameRow)}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </section>

            {showCalendarModal && (
                <div className="obi-cal-overlay" onClick={() => setShowCalendarModal(false)}>
                    <div className="obi-cal-modal" onClick={(e) => e.stopPropagation()}>
                        <h2 className="obi-cal-title">Download Team Schedule</h2>
                        <p className="obi-cal-sub">Choose a team to download their schedule (.ics):</p>
                        <div className="obi-cal-teams">
                            {teams.map(team => (
                                <button
                                    key={team.id}
                                    className="obi-cal-team-btn"
                                    onClick={() => generateICS(team.id)}
                                >
                                    <span className="obi-team-dot" style={{ background: resolveTeamColor(team.teamColor) }} />
                                    {team.name}
                                </button>
                            ))}
                        </div>
                        <button className="obi-cal-cancel" onClick={() => setShowCalendarModal(false)}>Cancel</button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SchedulePage;
