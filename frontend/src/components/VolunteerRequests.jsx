import { useCallback, useEffect, useState } from 'react';
import { request } from '../services/api';

const volunteerRoles = { GOALIE: 'Goalie', REF: 'Referee', SCOREKEEPER: 'Scorekeeper' };

export function VolunteerRequests({ league, review = false }) {
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(true);
    const path = review ? `/leagues/${league}/volunteer-requests` : '/me/volunteer-requests';
    const refresh = useCallback(() => request(path).then(setRows), [path]);
    useEffect(() => {
        let active = true;
        request(path).then(data => { if (active) setRows(data); })
            .catch(e => { if (active) setError(e.message); })
            .finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, [path]);

    async function act(url, options) {
        setBusy(true);
        setError('');
        try { await request(url, options); await refresh(); }
        catch (e) { setError(e.message); }
        finally { setBusy(false); }
    }
    return <section aria-label="Volunteer requests">
        {error && <p role="alert">{error}</p>}
        {review ? <>
            <h2>{league} League volunteer requests</h2>
            {!rows.length && !busy && !error && <p>No requests awaiting approval.</p>}
            {rows.map(row => <div key={row.personId + row.role}>
                <strong>{row.name}</strong> · {volunteerRoles[row.role]}{' '}
                {[true,false].map(approve => <button type="button" key={String(approve)} disabled={busy}
                    onClick={() => act(`${path}/${row.personId}/${row.role}`, {method:'PUT', body:JSON.stringify({approve})})}>
                    {approve ? 'Approve' : 'Decline'}
                </button>)}
            </div>)}
        </> : Object.entries(volunteerRoles).filter(([role]) => role !== 'REF' || league !== 'B').map(([role,label]) => {
            const status = rows.find(row => row.league === league && row.role === role)?.status;
            const active = status === 'pending' || status === 'approved';
            return <p key={role}><strong>{label}</strong> {status && <span> · {status}</span>}{' '}
                <button type="button" disabled={busy} onClick={() => act(`${path}/${league}/${role}`, {method:active ? 'DELETE' : 'PUT'})}>
                    {active ? (status === 'pending' ? 'Withdraw request' : 'Step down') : 'Request role'}
                </button></p>;
        })}
    </section>;
}
