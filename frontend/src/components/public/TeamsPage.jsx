import useSeasonList from '../common/useSeasonList';
import { useNavigate } from 'react-router-dom';
import { useSeason } from '../../contexts/SeasonContext';
import { resolveTeamColor } from '../../constants/teamColors';
import SeasonSelector from '../common/SeasonSelector';
import { sortByStandings, ordinal } from '../../utils/standings';
import heroBg from '../../assets/images/buzzard-full.jpg';
import './TeamsPage.css';

function TeamsPage() {
    const navigate = useNavigate();
    const { seasons, selectedSeason, selectedSeasonId, setSelectedSeasonId } = useSeason();
    const { rows, loading, error } = useSeasonList('/api/v1/teams', selectedSeasonId);
    const teams = sortByStandings(rows);

    const { rows: players } = useSeasonList('/stats-api/players', selectedSeasonId);

    const getGMName = (gmId) => {
        if (!gmId) return 'Not assigned';
        const gm = players.find(p => p.id === gmId);
        return gm ? `${gm.firstName} ${gm.lastName}` : 'Not assigned';
    };

    const rosterCount = (teamId) => players.filter(p => p.teamId === teamId).length;

    const record = (t) =>
        `${(t.wins || 0) + (t.overtimeWins || 0)}-${t.losses || 0}-${t.overtimeLosses || 0}`;

    return (
        <div className="obi-page obi-teams">
            <section className="obi-page-hero">
                <img src={heroBg} alt="" className="obi-page-hero-bg" />
                <div className="obi-page-hero-overlay" />
                <div className="obi-page-hero-inner">
                    <div className="obi-eyebrow">Old Buzzard Hockey League</div>
                    <h1 className="obi-page-title">TEAMS</h1>
                    <p className="obi-page-sub">
                        Ten clubs. One ugly trophy. {selectedSeason?.name || 'This season'}.
                    </p>
                </div>
            </section>

            {seasons?.length > 0 && (
                <div className="obi-teams-subbar">
                    <div className="obi-container obi-teams-subbar-inner">
                        <SeasonSelector
                            seasons={seasons}
                            selectedSeasonId={selectedSeasonId}
                            onChange={setSelectedSeasonId}
                        />
                        <span className="obi-showing">Showing <b>{teams.length}</b> clubs</span>
                    </div>
                </div>
            )}

            <section className="obi-teams-body" aria-busy={loading}>
                <div className="obi-container">
                    {loading ? (
                        <div className="obi-teams-msg">Loading teams…</div>
                    ) : error ? (
                        <div className="obi-teams-msg obi-neg">Error: {error}</div>
                    ) : teams.length === 0 ? (
                        <div className="obi-teams-msg">No teams found for this season.</div>
                    ) : (
                        <div className="obi-teams-grid">
                            {teams.map((team, index) => {
                                const color = resolveTeamColor(team.teamColor);
                                return (
                                    <div
                                        key={team.id}
                                        className="obi-team-card"
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => navigate(`/teams/${team.id}`)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/teams/${team.id}`); }}
                                    >
                                        <div className="obi-team-card-bar" style={{ background: color }} />
                                        <div className="obi-team-card-body">
                                            <div className="obi-team-card-head">
                                                <div className="obi-team-card-id">
                                                    <span className="obi-team-swatch" style={{ background: color }} />
                                                    <span className="obi-team-card-name">{team.name}</span>
                                                </div>
                                                <span className="obi-rank-pill">{ordinal(index + 1)} Place</span>
                                            </div>

                                            <div className="obi-team-card-stats">
                                                <div className="obi-stat-box">
                                                    <div className="obi-stat-box-val">{record(team)}</div>
                                                    <div className="obi-stat-box-label">W · L · OTL</div>
                                                </div>
                                                <div className="obi-stat-box obi-stat-box-pts">
                                                    <div className="obi-stat-box-val">{team.points || 0}</div>
                                                    <div className="obi-stat-box-label">PTS</div>
                                                </div>
                                            </div>

                                            <div className="obi-team-card-meta">
                                                <div className="obi-meta-row">
                                                    <span className="obi-meta-label">General Manager</span>
                                                    <span className="obi-meta-val">{getGMName(team.gmId)}</span>
                                                </div>
                                                <div className="obi-meta-row">
                                                    <span className="obi-meta-label">Roster</span>
                                                    <span className="obi-meta-val">{rosterCount(team.id)} skaters</span>
                                                </div>
                                            </div>

                                            <div className="obi-team-card-cta">View Roster →</div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
}

export default TeamsPage;
