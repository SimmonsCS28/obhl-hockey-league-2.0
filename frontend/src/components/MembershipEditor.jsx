import { useEffect, useImperativeHandle, useState } from 'react';
import { useSeason } from '../contexts/SeasonContext';
import { request, getTeams } from '../services/api';

const LEAGUE_ROLES = [
    ['LEAGUE_ADMIN', 'League admin (commissioner)'],
    ['SCOREKEEPER', 'Scorekeeper'],
    ['REF', 'Referee'],
    ['GOALIE', 'Goalie'],
    ['SCOREKEEPER_COORDINATOR', 'Scorekeeper coordinator'],
    ['REF_COORDINATOR', 'Referee coordinator'],
    ['GOALIE_COORDINATOR', 'Goalie coordinator']
];
const SEASON_ROLES = [['PLAYER', 'Player'], ['GM', 'GM'], ...LEAGUE_ROLES.slice(1)];
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const flip = (list, value) => (list.includes(value) ? list.filter(x => x !== value) : [...list, value]);

function Check({ label, checked, disabled, onToggle }) {
    return (
        <button type="button" className="um-check-row" role="checkbox" aria-checked={checked} disabled={disabled} onClick={onToggle}>
            <span className={`um-checkbox${checked ? ' is-checked' : ''}`} aria-hidden="true">{checked ? '✓' : ''}</span>
            <span className="um-check-label">{label}</span>
        </button>
    );
}

/**
 * A person's league roles, which hold in every season, and what they are in one chosen season.
 * It has no save button of its own: the window's Save Changes calls save() through the ref.
 */
export default function MembershipEditor({ userId, disabled, ref }) {
    const { seasons, catalog, selectedSeasonId } = useSeason();
    const [leagues, setLeagues] = useState({});
    const [seasonId, setSeasonId] = useState(selectedSeasonId);
    const [season, setSeason] = useState(null);
    const [draft, setDraft] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let live = true;
        catalog.forEach(({ id, code }) => {
            request(`/users/${userId}/leagues/${id}/roles`)
                .then(held => { if (live) setLeagues(all => ({ ...all, [id]: { saved: held, picked: held } })); })
                .catch(() => { if (live) setError(`Could not load the ${code} League roles. Close this window and open it again.`); });
        });
        return () => { live = false; };
    }, [userId, catalog]);

    useEffect(() => {
        if (!seasonId) return undefined;
        let live = true;
        Promise.all([
            request(`/users/${userId}/memberships`),
            request(`/users/${userId}/memberships/${seasonId}/roles`),
            getTeams({ seasonId })
        ]).then(([memberships, roles, teams]) => {
            const { status = 'active', teamIds = [] } = memberships.find(m => m.seasonId === seasonId) || {};
            if (live) setSeason({ id: seasonId, teams, held: { status, teamIds, roles } });
        }).catch(() => { if (live) setError('Could not load that season. Close this window and open it again.'); });
        return () => { live = false; };
    }, [userId, seasonId]);

    useImperativeHandle(ref, () => ({
        async save() {
            for (const [id, { saved, picked }] of Object.entries(leagues)) {
                if (sameSet(saved, picked)) continue;
                await request(`/users/${userId}/leagues/${id}/roles`, { method: 'PUT', body: JSON.stringify(picked) });
                setLeagues(all => ({ ...all, [id]: { saved: picked, picked } }));
            }
            if (draft) {
                await request(`/users/${userId}/memberships/${seasonId}`, { method: 'PUT', body: JSON.stringify(draft) });
                setDraft(null);
            }
        }
    }), [leagues, draft, userId, seasonId]);

    const loaded = season?.id === seasonId ? season : null;
    const shown = draft || loaded?.held;

    return (
        <>
            <div className="um-roles-head">
                <span className="um-label" style={{ marginBottom: 0 }}>League roles</span>
                <span className="um-roles-count">These hold in every season</span>
            </div>
            {error && <div className="um-league-error" role="alert">{error}</div>}
            {catalog.map(({ id, code }) => (
                <div key={id} className="um-league" role="group" aria-label={`${code} League roles`}>
                    <div className="um-league-name">{code} League</div>
                    {leagues[id] ? (
                        <div className="um-league-roles">
                            {/* B League's referees are not run through this site. */}
                            {LEAGUE_ROLES.filter(([role]) => code !== 'B' || !role.startsWith('REF')).map(([role, label]) => (
                                <Check
                                    key={role} label={label} disabled={disabled} checked={leagues[id].picked.includes(role)}
                                    onToggle={() => setLeagues(all => ({ ...all, [id]: { ...all[id], picked: flip(all[id].picked, role) } }))}
                                />
                            ))}
                        </div>
                    ) : <span className="um-roles-count">Loading…</span>}
                </div>
            ))}

            <details className="um-season">
                <summary>One season only: teams, player and GM</summary>
                <label className="um-label" htmlFor="um-memberSeason">Season</label>
                <select
                    id="um-memberSeason" className="um-select" value={seasonId || ''} disabled={disabled || Boolean(draft)}
                    onChange={e => setSeasonId(Number(e.target.value))}
                >
                    {seasons.map(s => <option key={s.id} value={s.id}>{s.sessionName || s.name} · {s.leagueCode}</option>)}
                </select>
                {draft && <p className="um-roles-count">Save these changes before you pick another season.</p>}
                {shown ? (
                    <>
                        <div className="um-league-roles">
                            <Check
                                label="Active member" disabled={disabled} checked={shown.status === 'active'}
                                onToggle={() => setDraft({ ...shown, status: shown.status === 'active' ? 'inactive' : 'active' })}
                            />
                            {SEASON_ROLES.map(([role, label]) => (
                                <Check
                                    key={role} label={label} disabled={disabled} checked={shown.roles.includes(role)}
                                    onToggle={() => setDraft({ ...shown, roles: flip(shown.roles, role) })}
                                />
                            ))}
                        </div>
                        <div className="um-label">Teams in this season</div>
                        {loaded?.teams.length ? (
                            <div className="um-league-roles">
                                {loaded.teams.map(t => (
                                    <Check
                                        key={t.id} label={t.name} disabled={disabled} checked={shown.teamIds.includes(t.id)}
                                        onToggle={() => setDraft({ ...shown, teamIds: flip(shown.teamIds, t.id) })}
                                    />
                                ))}
                            </div>
                        ) : <span className="um-roles-count">No teams yet</span>}
                    </>
                ) : <span className="um-roles-count">Loading…</span>}
            </details>
        </>
    );
}
