import { useCallback, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useSeason } from '../../contexts/SeasonContext';
import api from '../../services/api';
import logo from '../../assets/images/buzzard-logo.png';
import bannerBg from '../../assets/images/buzzard-banner.png';
import CoordinatorBoard from './CoordinatorBoard';
import CoordinatorNotifications from './CoordinatorNotifications';
import GoalieStatsPanel from '../goalie/GoalieStatsPanel';
import UserPill from '../common/UserPill';
import HowToLink from '../admin/howto/HowToLink';
import './Coordinator.css';

function CoordinatorDashboard() {
    const { hasRole, isAdmin: globalAdmin } = useAuth();
    const { selectedSeasonId, selectedSeason } = useSeason();
    const isAdmin = globalAdmin || hasRole("LEAGUE_ADMIN");
    // null until SeasonContext has resolved the active season. Don't fall back to a hardcoded id:
    // on a hard refresh that fired a load for an old season which could land after the real one.
    const seasonId = selectedSeasonId;

    const canGoalie = isAdmin || hasRole('GOALIE_COORDINATOR');
    const canRef = selectedSeason?.leagueCode !== 'B' && (isAdmin || hasRole('REF_COORDINATOR'));
    const canScorekeeper = isAdmin || hasRole('SCOREKEEPER_COORDINATOR');

    const roleTabs = [];
    if (canGoalie) roleTabs.push({ key: 'GOALIE', label: 'Goalie' });
    if (canRef) roleTabs.push({ key: 'REF', label: 'Referee' });
    if (canScorekeeper) roleTabs.push({ key: 'SCOREKEEPER', label: 'Scorekeeper' });

    const [activeRole, setActiveRole] = useState(roleTabs[0]?.key || 'GOALIE');
    const [alertCounts, setAlertCounts] = useState({});
    const [activeSection, setActiveSection] = useState('scheduling');
    const [notifyOpen, setNotifyOpen] = useState(false);

    useEffect(() => {
        const loadAlerts = async () => {
            const results = {};
            await Promise.allSettled(
                roleTabs.map(async t => {
                    try {
                        const assignments = await api.getCoordinatorAssignments(seasonId, t.key);
                        // Anything waiting on the coordinator: a self-signup to confirm, or a
                        // decline that has left a slot needing a replacement.
                        results[t.key] = (assignments || []).filter(
                            a => a.status === 'SIGNED_UP' || a.status === 'DECLINED').length;
                    } catch {
                        results[t.key] = 0;
                    }
                })
            );
            // Merge behind anything the board has already reported: it reads the same endpoint and
            // its value is the fresher one if a confirm landed while this was still in flight.
            setAlertCounts(prev => ({ ...results, ...prev }));
        };
        if (roleTabs.length && seasonId != null) loadAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seasonId]);

    // The active board owns its own count once it has loaded — see CoordinatorBoard.
    const handleAlertCount = useCallback((role, count) => {
        setAlertCounts(prev => (prev[role] === count ? prev : { ...prev, [role]: count }));
    }, []);

    if (seasonId == null) {
        return <div className="cc-page"><div className="cc-loading">Loading…</div></div>;
    }

    if (roleTabs.length === 0) {
        return (
            <div className="cc-page">
                <div className="cc-content" style={{ paddingTop: 80, textAlign: 'center' }}>
                    <p style={{ color: 'var(--obi-text-muted)', fontFamily: 'var(--obi-font-body)' }}>
                        You don&apos;t have a coordinator role assigned.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="cc-page">
            {/* Sticky header */}
            <header className="cc-header">
                <div className="cc-header-inner">
                    <Link to="/" className="cc-header-brand">
                        <img src={logo} alt="OBHL" className="cc-header-logo" />
                        <span className="cc-header-wordmark">
                            <span className="cc-wordmark-top">OLD BUZZARD</span>
                            <span className="cc-wordmark-sub">HOCKEY LEAGUE</span>
                        </span>
                    </Link>
                    <nav className="cc-header-nav">
                        <UserPill />
                    </nav>
                </div>
            </header>

            {/* Banner */}
            <section className="cc-banner">
                <img src={bannerBg} alt="" className="cc-banner-bg" />
                <div className="cc-banner-overlay" />
                <div className="cc-banner-inner cc-banner-inner--split">
                    <div className="cc-banner-headings">
                        <div className="cc-banner-eyebrow">
                            <span className="cc-banner-badge">Gated · Coordinator</span>
                            <span className="cc-banner-label">Assignment Console</span>
                        </div>
                        <h1 className="cc-banner-title">Coordinator Console</h1>
                        <p className="cc-banner-sub">
                            Schedule goalies, referees, and scorekeepers, and track goalie performance — all in one place.
                        </p>
                    </div>
                    <div className="cc-banner-actions">
                        <HowToLink topic={activeRole === 'GOALIE' || activeSection === 'goalie-management' ? 'goalie-coordinator' : 'ref-coordinator'} />
                        {/* Settings, not an inbox — so it never carries a count badge. */}
                        <button type="button" className="cc-notify-open" onClick={() => setNotifyOpen(true)}>
                            &#9993; Notifications
                        </button>
                    </div>
                </div>
            </section>

            {/* Sub-nav and role tabs pin as one block, so the tabs sit under the sub-nav, not behind it. */}
            <div className="cc-nav-stack">
                {canGoalie && (
                    <div className="cc-subnav-bar">
                        <div className="cc-tabs-inner">
                            <button
                                className={`cc-nav-link${activeSection === 'scheduling' ? ' is-active' : ''}`}
                                onClick={() => setActiveSection('scheduling')}
                            >Scheduling</button>
                            <button
                                className={`cc-nav-link${activeSection === 'goalie-management' ? ' is-active' : ''}`}
                                onClick={() => setActiveSection('goalie-management')}
                            >Goalie Management</button>
                        </div>
                    </div>
                )}

                {activeSection === 'scheduling' && (
                    <div className="cc-tabs-bar">
                        <div className="cc-tabs-inner">
                            {roleTabs.map(t => {
                                const count = alertCounts[t.key] || 0;
                                const active = activeRole === t.key;
                                return (
                                    <button
                                        key={t.key}
                                        className={`cc-role-tab${active ? ' is-active' : ''}`}
                                        onClick={() => setActiveRole(t.key)}
                                    >
                                        {t.label} Coordinator
                                        {count > 0 && <span className="cc-tab-badge">{count}</span>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {activeSection === 'scheduling' ? (
                <>
                    {/* Board */}
                    <div className="cc-content">
                        <div style={{ marginBottom: 22 }}>
                            <div className="cc-banner-title" style={{ fontSize: 'clamp(28px, 4vw, 40px)', margin: '6px 0 8px' }}>Scheduling</div>
                            <p className="cc-banner-sub" style={{ margin: 0, maxWidth: 700 }}>
                                Assign players to each game&apos;s open slots, confirm self sign-ups, and track who&apos;s confirmed.
                                {activeRole === 'GOALIE'
                                    ? ' Goalie picks are staged until you Send Confirmation Emails, so you can shuffle the week first; each goalie shows pending until they accept.'
                                    : ' Assigning sends an email and shows pending until the player accepts.'}
                                {' '}Confirmed slots publish to live score entry and game management.
                            </p>
                        </div>
                        <CoordinatorBoard key={activeRole} role={activeRole} onAlertCount={handleAlertCount} />
                    </div>
                </>
            ) : (
                <div className="cc-content">
                    <div style={{ marginBottom: 22 }}>
                        <div className="cc-banner-title" style={{ fontSize: 'clamp(28px, 4vw, 40px)', margin: '6px 0 8px' }}>Goalie Management</div>
                        <p className="cc-banner-sub" style={{ margin: 0, maxWidth: 640 }}>
                            Season GAA, recent form, and coordinator ratings for every rostered goalie.
                            Ratings are visible to GMs as read-only Goalie Stats.
                        </p>
                    </div>
                    <GoalieStatsPanel seasonId={seasonId} canEdit={true} />
                </div>
            )}

            {notifyOpen && <CoordinatorNotifications onClose={() => setNotifyOpen(false)} />}

            {/* Footer */}
            <footer className="cc-footer">
                <div className="cc-footer-inner">
                    <span className="cc-footer-copy">© 2026 Old Buzzard Hockey League · Sun Prairie, WI</span>
                    <Link to="/dashboard" className="cc-footer-link">Back to Dashboard</Link>
                </div>
            </footer>
        </div>
    );
}

export default CoordinatorDashboard;
