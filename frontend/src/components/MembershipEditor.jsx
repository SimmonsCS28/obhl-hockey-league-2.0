import { useEffect, useState } from 'react';
import { useSeason } from '../contexts/SeasonContext';
import { request, getTeams } from '../services/api';
const roles = ['PLAYER', 'GOALIE', 'REF', 'SCOREKEEPER', 'GM', 'GOALIE_COORDINATOR', 'REF_COORDINATOR', 'SCOREKEEPER_COORDINATOR'];
export default function MembershipEditor({ userId }) {
    const { seasons, selectedSeasonId } = useSeason();
    const [seasonId, setSeasonId] = useState(selectedSeasonId);
    const [memberships, setMemberships] = useState([]);
    const [teams, setTeams] = useState([]);
    const [draft, setDraft] = useState(null);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => { let live = true;
        request(`/users/${userId}/memberships`).then(data => { if (live) setMemberships(data); }).catch(e => { if (live) setMessage(e.message); });
        return () => { live = false; };
    }, [userId]);
    useEffect(() => { let live = true;
        getTeams(seasonId).then(data => { if (live) setTeams(data); });
        return () => { live = false; };
    }, [seasonId]);
    const current = draft || memberships.find(m => m.seasonId === seasonId) || { status: 'active', roles: [], teamIds: [] };
    const toggle = (field, value) => setDraft({ ...current, [field]: current[field].includes(value) ? current[field].filter(x => x !== value) : [...current[field], value] });
    const save = async () => {
        setBusy(true); setMessage('');
        try {
            await request(`/users/${userId}/memberships/${seasonId}`, { method: 'PUT', body: JSON.stringify(current) });
            setMemberships(await request(`/users/${userId}/memberships`)); setDraft(null);
            setMessage('League membership saved. Changes apply on the next request; refresh to update the member’s display.');
        } catch (e) { setMessage(e.message); } finally { setBusy(false); }
    };
    return <fieldset style={{ padding: 16, margin: '20px 0', border: '1px solid #cbd5e1', borderRadius: 8 }}>
        <legend>Session and league membership</legend>
        <label>League session <select value={seasonId || ''} onChange={e => { setSeasonId(Number(e.target.value)); setDraft(null); setMessage(''); }}>
            {seasons.map(s => <option key={s.id} value={s.id}>{s.sessionName || s.name} · {s.leagueCode}</option>)}
        </select></label>
        <label style={{ display: 'block', margin: '12px 0' }}>Status <select value={current.status} onChange={e => setDraft({ ...current, status: e.target.value })}>
            <option value="active">Active member</option><option value="inactive">Inactive member</option>
        </select></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>{roles.map(role => <label key={role}>
            <input type="checkbox" checked={current.roles.includes(role)} onChange={() => toggle('roles', role)} /> {role.toLowerCase().replaceAll('_', ' ')}
        </label>)}</div>
        <p>Team assignments for this league session</p>
        {teams.map(t => <label key={t.id} style={{ display: 'block' }}><input type="checkbox" checked={current.teamIds.includes(t.id)} onChange={() => toggle('teamIds', t.id)} /> {t.name}</label>)}
        <button type="button" disabled={busy || !seasonId} onClick={save} style={{ marginTop: 14 }}>Save league membership</button>
        {message && <p role="status">{message}</p>}
    </fieldset>;
}
