import { useEffect, useState } from 'react';
import { usePublicSeason } from '../../contexts/SeasonContext';
import { computeSeasonStats, seasonStatusMeta } from '../../utils/seasonStats';
import SeasonSelector from '../common/SeasonSelector';
import SeasonOverviewCards from '../common/SeasonOverviewCards';
import heroBg from '../../assets/images/buzzard-full.jpg';
import SeasonRecap from './SeasonRecap';
import './SeasonsPage.css';

function SeasonsPage() {
    const { seasons, selectedSeason, selectedSeasonId, setSelectedSeasonId, loadingSeasons, leagueCode } = usePublicSeason();
    // Stats are tagged with the season they were computed for, so a season switch shows
    // nothing (not stale numbers) until the new fetch lands — and we never setState
    // synchronously in the effect body.
    const [statsState, setStatsState] = useState({ seasonId: null, stats: null });

    // Fetch teams/players/games for the SELECTED season (not just the active one) to
    // compute the "Season by the Numbers" grid; recompute whenever the selection changes.
    useEffect(() => {
        if (!selectedSeasonId || !selectedSeason || selectedSeason.status === 'completed') return undefined;
        let cancelled = false;
        (async () => {
            try {
                const [teamsRes, playersRes, gamesRes] = await Promise.all([
                    fetch(`/api/v1/teams?seasonId=${selectedSeasonId}`),
                    fetch(`/stats-api/players?seasonId=${selectedSeasonId}`),
                    fetch(`/games-api/games?seasonId=${selectedSeasonId}`),
                ]);
                const teams = teamsRes.ok ? await teamsRes.json() : [];
                const players = playersRes.ok ? await playersRes.json() : [];
                const games = gamesRes.ok ? await gamesRes.json() : [];
                if (!cancelled) {
                    setStatsState({ seasonId: selectedSeasonId, stats: computeSeasonStats(selectedSeason, teams, players, games) });
                }
            } catch (err) {
                console.error('Failed to load season stats:', err);
                if (!cancelled) setStatsState({ seasonId: selectedSeasonId, stats: null });
            }
        })();
        return () => { cancelled = true; };
    }, [selectedSeasonId, selectedSeason]);

    // Only surface stats that belong to the currently-selected season.
    const stats = statsState.seasonId === selectedSeasonId ? statsState.stats : null;
    const count = seasons.filter(s => s.leagueCode === leagueCode).length;
    const st = selectedSeason ? seasonStatusMeta(selectedSeason.status) : null;

    return (
        <div className="obi-page obi-seasons">
            <section className="obi-page-hero">
                <img src={heroBg} alt="" className="obi-page-hero-bg" />
                <div className="obi-page-hero-overlay" />
                <div className="obi-page-hero-inner">
                    <div className="obi-eyebrow">Old Buzzard Hockey League</div>
                    <h1 className="obi-page-title">SEASONS</h1>
                    <p className="obi-page-sub">Every campaign in league history — active, upcoming, and archived.</p>
                </div>
            </section>

            <section className="obi-seasons-body">
                {loadingSeasons ? <p className="obi-container recap-state" role="status">Loading seasons…</p> : (
                    <div className="obi-container">
                        {/* League and session filters */}
                        <div className="obi-seasons-toolbar">
                            <SeasonSelector
                                seasons={seasons}
                                selectedSeasonId={selectedSeasonId}
                                onChange={setSelectedSeasonId}
                            />
                            {leagueCode && <span className="obi-seasons-count">
                                <b>{count}</b> session{count === 1 ? '' : 's'} on record
                            </span>}
                        </div>

                        {!selectedSeason && <p>{leagueCode ? `No sessions for ${leagueCode} League yet.` : 'Choose a league above to see its seasons.'}</p>}
                        {selectedSeason && (
                            <div className="obi-seasons-panel" aria-busy={selectedSeason.status !== 'completed' && statsState.seasonId !== selectedSeasonId}>
                                <div className="obi-seasons-panel-head">
                                    <div>
                                        <div className={`obi-seasons-status-eyebrow is-${st.mod}`}>{st.eyebrow}</div>
                                        <h2 className="obi-seasons-name">{selectedSeason.name}</h2>
                                    </div>
                                    {selectedSeason.isActive && (
                                        <span className="obi-seasons-active-badge">
                                            <span className="obi-seasons-active-dot" />Active Season
                                        </span>
                                    )}
                                </div>

                                {selectedSeason.status === 'completed' ? <SeasonRecap key={selectedSeasonId} season={selectedSeason} /> : <>
                                <div className="obi-seasons-grid">
                                    <SeasonOverviewCards season={selectedSeason} />
                                </div>

                                {stats && (
                                    <div className="obi-seasons-numbers">
                                        <div className="obi-seasons-numbers-head">
                                            <span className="obi-seasons-numbers-title">Season by the Numbers</span>
                                            <span className="obi-seasons-numbers-rule" />
                                        </div>
                                        <div className="obi-seasons-numbers-grid">
                                            {stats.map((s) => (
                                                <div key={s.label} className="obi-seasons-stat">
                                                    <div className="obi-seasons-stat-val">{s.value}</div>
                                                    <div className="obi-seasons-stat-label">{s.label}</div>
                                                    <div className="obi-seasons-stat-sub">{s.sub}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                </>}
                            </div>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}

export default SeasonsPage;
