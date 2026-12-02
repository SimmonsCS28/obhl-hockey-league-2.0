import { useEffect, useState } from 'react';
import { useSeason } from '../contexts/SeasonContext';
import { request, getTeams } from '../services/api';
const roles = ['PLAYER', 'GOALIE', 'REF', 'SCOREKEEPER', 'GM', 'GOALIE_COORDINATOR', 'REF_COORDINATOR', 'SCOREKEEPER_COORDINATOR'];
export default function MembershipEditor({ userId }) {
    const { seasons, catalog, selectedSeasonId } = useSeason();
    const [seasonId, setSeasonId] = useState(selectedSeasonId);
    const [memberships, setMemberships] = useState([]);
    const [localRoles, setLocalRoles] = useState([]);
    const [leagueId, setLeagueId] = useState('');
    const [appointments, setAppointments] = useState(null);
    useEffect(() => {
        let live = true;
        setAppointments(null);
        if (leagueId) request(`/users/${userId}/leagues/${leagueId}/roles`).then(data => {
            if (live) setAppointments(data);
        }).catch(e => { if (live) setMessage(e.message); });
        return () => { live = false; };
    }, [userId, leagueId]);
    useEffect(() => {
        let live = true;
        setLocalRoles(null);
        if (seasonId) request(`/users/${userId}/memberships/${seasonId}/roles`).then(data => {
            if (live) setLocalRoles(data);
        }).catch(e => { if (live) setMessage(e.message); });
        return () => { live = false; };
    }, [userId, seasonId]);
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
    const current = draft || { status: 'active', teamIds: [], ...memberships.find(m => m.seasonId === seasonId), roles: localRoles || [] };
    const toggle = (field, value) => setDraft({ ...current, [field]: current[field].includes(value) ? current[field].filter(x => x !== value) : [...current[field], value] });
    const save = async () => {
        setBusy(true); setMessage('');
        try {
            await request(`/users/${userId}/memberships/${seasonId}`, { method: 'PUT', body: JSON.stringify(current) });
            setMemberships(await request(`/users/${userId}/memberships`)); setLocalRoles(current.roles); setDraft(null);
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
        <button type="button" disabled={busy || !seasonId || !localRoles} onClick={save} style={{ marginTop: 14 }}>Save league membership</button>
        <fieldset><legend>Continuing league appointments</legend>
            <label>League <select value={leagueId} onChange={e => setLeagueId(e.target.value)}>
                <option value="">Select league</option>
                {catalog.map(l => <option key={l.id} value={l.id}>{l.code}</option>)}
            </select></label>
            {appointments && <div>{['LEAGUE_ADMIN', ...roles.filter(r => !['PLAYER','GM'].includes(r))]
                .filter(r => catalog.find(l => String(l.id) === leagueId)?.code !== 'B' || !r.startsWith('REF'))
                .map(r => <label key={r}><input type="checkbox" checked={appointments.includes(r)}
                    onChange={() => setAppointments(appointments.includes(r) ? appointments.filter(v => v !== r) : [...appointments,r])} />
                    {r.toLowerCase().replaceAll('_',' ')} </label>)}</div>}
            <button type="button" disabled={!appointments || busy} onClick={async () => {
                setBusy(true);
                try {
                    await request(`/users/${userId}/leagues/${leagueId}/roles`, { method:'PUT', body:JSON.stringify(appointments) });
                    setMessage('League appointments saved.');
                } catch (e) { setMessage(e.message); } finally { setBusy(false); }
            }}>Save league appointments</button>
        </fieldset>
        {message && <p role="status">{message}</p>}
    </fieldset>;
}
