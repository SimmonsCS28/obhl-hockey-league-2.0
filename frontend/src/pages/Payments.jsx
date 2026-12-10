import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { request } from '../services/api';
import { hostedTestUrl } from '../utils/paymentCheckout';
import './Payments.css';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = cents => dollars.format(cents / 100);
const registration = {
    awaiting_payment: 'Waiting for payment',
    confirmed: 'Practice registration confirmed',
    cancelled: 'Practice registration cancelled',
};

export default function Payments() {
    const { user } = useAuth();
    return <MemberPayments key={user.id} name={user.firstName || user.username} />;
}

function MemberPayments({ name }) {
    const [account, setAccount] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState(() => {
        const result = new URLSearchParams(window.location.search).get('return');
        if (result === 'cancel') return 'You left checkout. Resume the same attempt or check its status.';
        if (result === 'success') return 'Back from checkout. Check status below if your payment is still pending.';
        return '';
    });
    const hosted = account?.provider === 'stripe-test';
    const keys = useRef(new Map());
    const history = useRef(null);

    useEffect(() => {
        let current = true;
        request('/payments').then(data => { if (current) setAccount(data); })
            .catch(() => { if (current) setError('Could not load payments. Check the local gateway and reload.'); });
        return () => { current = false; };
    }, []);

    async function act(path, options, message) {
        setBusy(true);
        setNotice('');
        setError('');
        try {
            const result = await request('/payments' + path, { method: 'POST', ...options });
            const data = await request('/payments');
            setAccount(data);
            keys.current.delete(result.offer);
            setNotice(message || ('Payment ' + result.state + '.'));
            history.current?.focus();
        } catch (err) {
            setError(err.message || 'Request interrupted. Reload to check payment history before retrying.');
            // A lost response may still have created a durable reservation. Offer recovery in place.
            try { setAccount(await request('/payments')); } catch { /* preserve the original error */ }
        } finally {
            setBusy(false);
        }
    }

    async function openCheckout(attempt) {
        setBusy(true);
        setError('');
        try {
            const { url } = await request('/payments/' + attempt.id + '/checkout', { method: 'POST' });
            window.location.assign(hostedTestUrl(url, attempt.session));
        } catch (err) {
            setError(err.message || 'Could not open test checkout. Check status before retrying.');
            setBusy(false);
        }
    }

    function begin(code) {
        if (!keys.current.has(code)) keys.current.set(code, crypto.randomUUID());
        act('', {
            headers: { 'Idempotency-Key': keys.current.get(code) },
            body: JSON.stringify({ offer: code }),
        }, hosted ? 'Continue to Stripe test checkout below. Use only synthetic test details.' : 'Choose a practice checkout result below.');
    }

    const paid = account?.attempts.filter(a => a.state === 'paid').reduce((sum,a) => sum + a.cents,0);
    return (
        <section className="pay-wrap" aria-labelledby="pay-title">
            <Link to="/account">← My account</Link>
            <div className="pay-title-row">
                <h1 id="pay-title">Registration &amp; fees</h1>
                <span className="pay-badge">{hosted ? 'Stripe test mode' : 'Practice mode'}</span>
            </div>
            <p>Try a checkout, {name}. No money moves and your league roster stays unchanged.</p>
            {hosted && <p>Checkout opens on Stripe. Use only sandbox payment details and a synthetic email.</p>}
            {error && <p role="alert">{error}</p>}
            {!account && !error && <p role="status">Loading your fees…</p>}
            {account && <div className="pay-columns" aria-busy={busy}>
                <section>
                    <h2>Available this season</h2>
                    {!account.offers.length && <p>No fees are open.</p>}
                    {account.offers.map(o => {
                        const existing = account.attempts.find(a => a.offer === o.code && ['paid','pending'].includes(a.state));
                        return <article key={o.code}>
                            <small>{o.league} League · {o.season}</small>
                            <h3>{o.label}</h3>
                            <div className="pay-row">
                                <strong>{money(o.cents)}</strong>
                                {existing ? <a href={'#payment-' + existing.id}>{existing.state === 'paid' ? 'View receipt' : 'Resume checkout'} →</a> :
                                    <button className="pay-primary" disabled={busy} onClick={() => begin(o.code)}>
                                        {o.kind === 'registration' ? 'Start registration' : 'Review fee'}
                                    </button>}
                            </div>
                        </article>;
                    })}
                </section>
                <section>
                    <div className="pay-row">
                        <h2 tabIndex={-1} ref={history}>Payment history</h2>
                        <small>{money(paid)} paid · USD</small>
                    </div>
                    <p role="status">{notice}</p>
                    {!account.attempts.length && <p>Your practice payments and registration status will appear here.</p>}
                    {account.attempts.map(a => <article key={a.id} id={'payment-' + a.id}>
                        <div className="pay-row">
                            <span className={'pay-badge pay-' + a.state}>{a.state}</span>
                            <strong>{money(a.cents)}</strong>
                        </div>
                        <h3>{a.label.split(' · ')[0]}</h3>
                        <small>{a.label.split(' · ').slice(1).join(' · ')}</small>
                        {a.registration && <p>{registration[a.registration]}</p>}
                        <small>{new Date(a.createdAt).toLocaleDateString()} · Ref {a.id.slice(0,8)}</small>
                        {a.state === 'pending' && <>
                            {hosted ? (
                                <button className="pay-primary pay-hosted" disabled={busy} onClick={() => openCheckout(a)}>
                                    Open Stripe test checkout
                                </button>
                            ) : <>
                            <p>Simulate checkout</p>
                            <div className="pay-actions">
                                <button className="pay-primary" disabled={busy} onClick={() => act('/' + a.id + '/simulate/paid')}>Simulate payment</button>
                                <button disabled={busy} onClick={() => act('/' + a.id + '/simulate/failed')}>Decline</button>
                                <button disabled={busy} onClick={() => act('/' + a.id + '/simulate/expired')}>Expire</button>
                            </div>
                            <details>
                                <summary>Test a missing notification</summary>
                                <p>Mark the mock checkout paid without notifying the league. Then check status to recover it.</p>
                                <button disabled={busy} onClick={() => act('/' + a.id + '/simulate/paid?dropDelivery=true', {},
                                    'Notification skipped. Check status to retrieve the provider result.')}>Skip notification</button>
                            </details>
                            </>}
                            <button disabled={busy} onClick={() => act('/' + a.id + '/reconcile')}>Check status</button>
                        </>}
                    </article>)}
                </section>
            </div>}
        </section>
    );
}
