import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import './attendance.css';

/**
 * What "Stop these reminders" in a reminder links to, without signing in. Opening it changes nothing,
 * because some mail programs open links by themselves.
 */
export default function RemindersPage() {
    const [params] = useSearchParams();
    const link = useMemo(() => ({ player: params.get('player'), code: params.get('code') }), [params]);
    const [on, setOn] = useState(null);
    const [problem, setProblem] = useState(null); // 'broken', 'load' or 'save'
    const [saving, setSaving] = useState(false);

    const attempt = useCallback((asked, otherwise) => asked.then(
        next => { setOn(next.on); setProblem(null); },
        error => setProblem(error.status >= 400 && error.status < 500 ? 'broken' : otherwise)), []);
    const load = useCallback(() => attempt(api.getReminders(link), 'load'), [attempt, link]);
    useEffect(() => { load(); }, [load]);

    async function turn() {
        setSaving(true);
        await attempt(api.setReminders(link, !on), 'save');
        setSaving(false);
    }

    if (problem === 'broken') {
        return <Page><h1>This link doesn&apos;t work anymore</h1><p>It may be from an old email. Use the link in your latest reminder.</p></Page>;
    }
    if (on === null) {
        return <Page>{problem ? <p role="status">Couldn’t load this page. <button type="button" className="attendance-button attendance-retry" onClick={load}>Try again</button></p> : <p role="status">Loading…</p>}</Page>;
    }
    return (
        <Page>
            <h1 aria-live="polite">{on ? 'Stop game reminders?' : 'Game reminders are off'}</h1>
            <p>{on ? 'You won’t be emailed the day before a game anymore, in any league. You can still answer on the site, and your other OBHL emails keep coming.'
                : 'You won’t be emailed the day before a game. You can still answer on the site.'}</p>
            <button type="button" className="attendance-button attendance-reminders" disabled={saving} onClick={turn}>
                {saving ? 'Saving…' : on ? 'Stop reminders' : 'Turn reminders back on'}
            </button>
            {problem === 'save' && <p role="alert">That wasn’t saved. Check your connection and try again.</p>}
        </Page>
    );
}

function Page({ children }) {
    return <div className="attendance-page"><section className="attendance-page-card">{children}</section></div>;
}
