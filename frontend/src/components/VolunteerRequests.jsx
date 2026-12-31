import { useCallback, useEffect, useState } from 'react';
import { request } from '../services/api';

const volunteerRoles = { GOALIE: 'Goalie', REF: 'Referee', SCOREKEEPER: 'Scorekeeper' };

/** `onApproved` runs once somebody has their new role, so the page around this can show them. */
export function VolunteerRequests({ league, review = false, onApproved }) {
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(true);
    const [done, setDone] = useState('');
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
        setDone('');
        try { const result = await request(url, options); await refresh(); return result || {}; }
        catch (e) { setError(e.message); return null; }
        finally { setBusy(false); }
    }

    async function answer(row, approve) {
        const result = await act(`${path}/${row.personId}/${row.role}`, { method: 'PUT', body: JSON.stringify({ approve }) });
        if (!result) return;
        const job = volunteerRoles[row.role].toLowerCase();
        if (!approve) setDone(`${row.name} was declined. They don’t get an email about it.`);
        else setDone(`${row.name} is now a ${job}. ${result.emailed ? 'We let them know by email.' : 'The email didn’t go out, so tell them yourself.'}`);
        if (approve) onApproved?.();
    }
    return <section aria-label="Volunteer requests">
        {error && <p role="alert">{error}</p>}
        {review ? <>
            <h2>{league} League volunteer requests</h2>
            {done && <p role="status">{done}</p>}
            {!rows.length && !busy && !error && <p>No requests awaiting approval.</p>}
            {rows.map(row => <div key={row.personId + row.role}>
                <strong>{row.name}</strong> · {volunteerRoles[row.role]}{' '}
                {[true,false].map(approve => <button type="button" key={String(approve)} disabled={busy}
                    onClick={() => answer(row, approve)}>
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
