import { useSeason } from '../../contexts/SeasonContext';
import SeasonSelector from '../common/SeasonSelector';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveTeamColor } from '../../constants/teamColors';
import { sortByStandings } from '../../utils/standings';
import SeasonOverviewCards from '../common/SeasonOverviewCards';
import WeeklyHighlight from './WeeklyHighlight';
import bannerImg from '../../assets/images/buzzard-banner.png';
import { parseGameDate, fmtGameDate, fmtGameTime } from '../../utils/gameTime';
import './Home.css';

const fmtWhen = (s) =>
    `${fmtGameDate(s, { weekday: 'short', month: 'short', day: 'numeric' })} · ${fmtGameTime(s)}`;

const fmtAnnDate = (s) => {
    if (!s) return '';
    const d = new Date(s.length === 10 ? s + 'T12:00:00' : (s.endsWith('Z') ? s : s + 'Z'));
    return `Posted ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
};

// The rich-text editor saves announcements with &nbsp; between every word. Non-breaking
// spaces prevent line wrapping, so the browser treats a whole paragraph as one giant
// "word" and slices it mid-word. Convert them back to normal spaces so text wraps naturally.
const normalizeAnnouncement = (html) => (html || '').replace(/&nbsp;/g, ' ');

function Home() {
    const { selectedSeason: activeSeason, seasons, selectedSeasonId, setSelectedSeasonId } = useSeason();
    const [feed, setFeed] = useState(null);
    const leagueId = activeSeason?.leagueDefinitionId;
    const [news, setNews] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        const params = new URLSearchParams({ activeOnly: 'true' });
        if (leagueId != null) params.set('leagueDefinitionId', leagueId);
        fetch('/api/v1/announcements?' + params, { signal: controller.signal })
            .then(async response => {
                if (!response.ok) throw new Error('Could not load announcements');
                const rows = await response.json();
                if (!controller.signal.aborted) setNews({ leagueId, rows });
            }).catch(() => {
                if (!controller.signal.aborted) setNews({ leagueId, rows: [], error: true });
            });
        return () => controller.abort();
    }, [leagueId]);
    const announcements = (news?.rows || []).filter(post =>
        post.leagueDefinitionId == null || post.leagueDefinitionId === leagueId);
    useEffect(() => {
        if (!selectedSeasonId) return;
        let cancelled = false;
        async function getList(url) {
            const response = await fetch(url);
            if (!response.ok) throw new Error('Unable to load league games');
            return response.json();
        }
        Promise.all([
            getList(`/api/v1/teams?seasonId=${selectedSeasonId}`),
            getList(`/games-api/games?seasonId=${selectedSeasonId}`),
        ]).then(([teams, games]) => {
            if (!cancelled) setFeed({ id: selectedSeasonId, teams, games });
        }).catch(() => { if (!cancelled) setFeed({ id: selectedSeasonId, error: true }); });
        return () => { cancelled = true; };
    }, [selectedSeasonId]);
    const current = feed?.id === selectedSeasonId ? feed : null;
    const teams = current?.teams || [];
    const games = current?.games || [];
    const sessionLeagues = seasons.filter(s => s.sessionId === activeSeason?.sessionId)
        .map(s => s.leagueCode).filter(Boolean).sort().join(' / ');

    const teamById = (id) => teams.find(t => t.id === id);
    const teamName = (id) => teamById(id)?.name || 'TBD';
    const teamColor = (id) => resolveTeamColor(teamById(id)?.teamColor);

    // Last week = most recent completed week; Upcoming = earliest future week
    const completed = [...games]
        .filter(g => g.status === 'completed')
        .sort((a, b) => (b.week || 0) - (a.week || 0));
    const lastWeekNum = completed.length ? completed[0].week : null;
    // Show the whole week (a full week is 5 games); don't cap at 4.
    const lastWeek = completed.filter(g => g.week === lastWeekNum);

    const [now] = useState(() => Date.now());
    const upcoming = [...games]
        .filter(g => g.status === 'scheduled' && parseGameDate(g.gameDate)?.getTime() >= now)
        .sort((a, b) => parseGameDate(a.gameDate) - parseGameDate(b.gameDate));
    const nextWeekNum = upcoming.length ? upcoming[0].week : null;
    const nextWeek = upcoming.filter(g => g.week === nextWeekNum);

    return (
        <div className="obi-page obi-home" aria-busy={(!!selectedSeasonId && !current) || !news || news.leagueId !== leagueId}>
            {/* HERO — banner */}
            <section className="obi-hero">
                <img src={bannerImg} alt="" className="obi-hero-bg" />
                <div className="obi-hero-overlay" />
                <div className="obi-hero-inner">
                    <div className="obi-hero-badge">
                        <span className="obi-pulse-dot" />
                        <span>{activeSeason?.sessionName || activeSeason?.name || 'Old Buzzard Hockey League'}{sessionLeagues && ` · ${sessionLeagues}`}</span>
                    </div>
                    <h1 className="obi-hero-title">OLD BIRDS.<br />SHARP TALONS.</h1>
                    <p className="obi-hero-sub">
                        Adult beer-league hockey at the Sun Prairie Ice Arena.
                    </p>
                    <div className="obi-hero-cta">
                        <Link to="/schedule" className="obi-btn-gold">View Schedule</Link>
                        <Link to="/standings" className="obi-btn-ghost">Standings</Link>
                    </div>
                </div>
            </section>

            {/* ANNOUNCEMENTS */}
            {(announcements.length > 0 || news?.error) && (
                <section className="obi-news">
                    <div className="obi-container">
                        <div className="obi-news-head">
                            <span className="obi-news-pill">OBHL News</span>
                            <span className="obi-news-rule" />
                        </div>
                        {news?.error && <p role="status">Announcements are temporarily unavailable.</p>}
                        <div className="obi-news-grid">
                            {announcements.map(ann => (
                                <div key={ann.id} className="obi-news-card">
                                    <div className="obi-news-title">{ann.title}</div>
                                    <div
                                        className="obi-news-body"
                                        dangerouslySetInnerHTML={{ __html: normalizeAnnouncement(ann.content) }}
                                    />
                                    <div className="obi-news-date">{ann.leagueDefinitionId == null ? 'OBHL-wide' : activeSeason?.leagueName} · {fmtAnnDate(ann.startDate || ann.createdAt)}</div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {/* WEEKLY VIDEO HIGHLIGHT — self-hiding when nothing is posted */}
            <WeeklyHighlight />

            {/* SEASON AT A GLANCE */}
            {activeSeason && (
                <section className="obi-glance">
                    <div className="obi-container">
                        <div className="obi-glance-head">
                            <div>
                                <div className="obi-eyebrow">{activeSeason.sessionName || activeSeason.name}</div>
                                <h2 className="obi-glance-title">{activeSeason.leagueName || 'League'} scoreboard</h2>
                            </div>
                            <Link to="/seasons" className="obi-glance-link">Full season details →</Link>
                        </div>
                        <div className="obi-home-filters"><SeasonSelector seasons={seasons} selectedSeasonId={selectedSeasonId} onChange={setSelectedSeasonId} /></div>
                        <SeasonOverviewCards season={activeSeason} />
                        {current?.error && <p role="status">League games are unavailable.</p>}
                        {teams.length > 0 && <div className="obi-home-table">
                            <div className="obi-week-head"><h3 className="obi-week-title">Team standings</h3><Link className="obi-glance-link" to="/standings">Full standings →</Link></div>
                            <ol>{sortByStandings(teams).slice(0, 3).map((team, i) => <li key={team.id}>
                                <span>{i + 1}</span><Link to={`/teams/${team.id}`}>{team.name}</Link><strong>{team.points || 0} pts</strong>
                            </li>)}</ol>
                        </div>}
                    </div>
                </section>
            )}

            {/* THIS WEEK */}
            {(lastWeek.length > 0 || nextWeek.length > 0) && (
                <section className="obi-week">
                    <div className="obi-container">
                        <div className="obi-week-grid">
                            {/* Last week */}
                            <div>
                                <div className="obi-week-head">
                                    <span className="obi-week-title">Last Week's Results</span>
                                    {lastWeekNum != null && <span className="obi-week-sub">Week {lastWeekNum}</span>}
                                </div>
                                <div className="obi-week-list">
                                    {lastWeek.length === 0 ? (
                                        <div className="obi-week-empty">No results yet this season.</div>
                                    ) : lastWeek.map(g => (
                                        <div key={g.id} className="obi-result-card">
                                            <div className="obi-result-row">
                                                <span className="obi-team-side">
                                                    <span className="obi-team-dot" style={{ background: teamColor(g.homeTeamId) }} />
                                                    <span className="obi-team-side-name">{teamName(g.homeTeamId)}</span>
                                                </span>
                                                <span className="obi-score">{g.homeScore ?? 0}</span>
                                                <span className="obi-score-dash">—</span>
                                                <span className="obi-score">{g.awayScore ?? 0}</span>
                                                <span className="obi-team-side obi-team-side-right">
                                                    <span className="obi-team-side-name">{teamName(g.awayTeamId)}</span>
                                                    <span className="obi-team-dot" style={{ background: teamColor(g.awayTeamId) }} />
                                                </span>
                                            </div>
                                            <div className="obi-result-meta">
                                                {fmtWhen(g.gameDate)}{g.rink ? ` · ${g.rink}` : ''}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Upcoming */}
                            <div>
                                <div className="obi-week-head">
                                    <span className="obi-week-title">Upcoming Week</span>
                                    {nextWeekNum != null && <span className="obi-week-sub">Week {nextWeekNum}</span>}
                                </div>
                                <div className="obi-week-list">
                                    {nextWeek.length === 0 ? (
                                        <div className="obi-week-empty">No upcoming games scheduled.</div>
                                    ) : nextWeek.map(g => (
                                        <div key={g.id} className="obi-upcoming-card">
                                            <div className="obi-result-row">
                                                <span className="obi-team-side">
                                                    <span className="obi-team-dot" style={{ background: teamColor(g.homeTeamId) }} />
                                                    <span className="obi-team-side-name">{teamName(g.homeTeamId)}</span>
                                                </span>
                                                <span className="obi-vs">VS</span>
                                                <span className="obi-team-side obi-team-side-right">
                                                    <span className="obi-team-side-name">{teamName(g.awayTeamId)}</span>
                                                    <span className="obi-team-dot" style={{ background: teamColor(g.awayTeamId) }} />
                                                </span>
                                            </div>
                                            <div className="obi-upcoming-meta">
                                                <span className="obi-when">{fmtWhen(g.gameDate)}</span>
                                                <span className="obi-venue">{g.rink || 'Sun Prairie Ice Arena'}</span>
                                            </div>
                                        </div>
                                    ))}
                                    {nextWeek.length > 0 && (
                                        <Link to="/schedule" className="obi-week-full-btn">Full Schedule</Link>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            )}

            {!activeSeason && (
                <section className="obi-glance">
                    <div className="obi-container">
                        <div className="obi-week-empty">No active season at this time. Check back soon!</div>
                    </div>
                </section>
            )}
        </div>
    );
}

export default Home;
