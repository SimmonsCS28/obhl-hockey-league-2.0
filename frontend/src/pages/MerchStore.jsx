import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { openAccountSession } from '../utils/accountSession';
import logo from '../assets/images/buzzard-logo.png';
import './MerchStore.css';

const money = cents => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const labels = {
    OPEN: 'Open', COMPLETE: 'Complete', CANCELLED: 'Cancelled',
    MOCK_PAID: 'Mock paid', MOCK_DECLINED: 'Mock declined', MOCK_VOID: 'Mock voided',
    QUEUED: 'Awaiting pickup prep', READY: 'Ready for pickup', COLLECTED: 'Collected', STOPPED: 'No pickup',
};

// Local concept illustrations use the league crest. No vendor images or tracking requests.
function Sample({ code }) {
    const crew = code === 'crew';
    return <svg className={'ms-art ms-' + code} viewBox="0 0 260 185" aria-hidden="true">
        <ellipse cx="130" cy="166" rx="75" ry="6" fill="#142135" opacity=".12" />
        {code === 'hat' ? <>
            <path d="M63 134V88a67 67 0 0 1 134 0v46Z" fill="#d88a14" />
            <path d="M76 106Q76 35 121 24M184 106Q184 35 139 24M130 24V110" stroke="#a7530c" fill="none" strokeWidth="3" opacity=".45" />
            <rect x="57" y="99" width="146" height="55" rx="7" fill="#f4aa25" stroke="#b87017" strokeWidth="2" />
            {Array.from({ length: 23 }, (_, i) => <path key={i} d={'M' + (64 + i * 6) + ' 104v45'} stroke="#cf7812" opacity=".45" />)}
            <rect x="108" y="105" width="44" height="43" rx="4" fill="#152331" />
            <image href={logo} x="113" y="108" width="34" height="36" />
        </> : <>
            <path d={crew
                ? 'M109 20L77 31Q66 35 59 56L31 139L55 147L83 85V160H177V85L205 147L229 139L201 56Q194 35 183 31L151 20Z'
                : 'M109 20L75 33L43 76L73 96L84 82V160H176V82L187 96L217 76L185 33L151 20Z'}
                fill={crew ? '#192838' : '#f8f2df'} stroke={crew ? '#101c2c' : '#b9b29e'} strokeWidth="2" strokeLinejoin="round" />
            <path d="M109 20Q130 48 151 20Q130 15 109 20" fill={crew ? '#0b131d' : '#d3cab4'} />
            <path d="M106 21Q130 55 154 21M85 152H175" stroke={crew ? '#435064' : '#d6cebb'} strokeWidth="3" fill="none" />
            {crew && <path d="M41 111L67 119M193 119L219 111M85 136H175" stroke="#e6a72b" strokeWidth="6" />}
            <image href={logo} x="98" y="55" width="64" height="64" />
        </>}
    </svg>;
}

function Product({ product, add, busy }) {
    const [size, select] = useState(product.sizes.includes('M') ? 'M' : product.sizes[0]);
    return <article className="ms-product">
        <Sample code={product.code} />
        <div className="ms-pad">
            <small>{product.color}</small>
            <h2>{product.name}</h2>
            <strong>{money(product.unitCents)}</strong>
            <label>Size
                <select value={size} aria-label={product.name + ' size'} onChange={e => select(e.target.value)}>
                    {product.sizes.map(s => <option key={s} value={s} disabled={product.unavailable.includes(s)}>
                        {s}{product.unavailable.includes(s) ? ' · unavailable' : ''}
                    </option>)}
                </select>
            </label>
            <button disabled={busy} onClick={() => add(product, size)}>Add to cart</button>
        </div>
    </article>;
}

function Receipt({ order, counter, update, busy }) {
    return <article className="ms-receipt">
        <div className="ms-row">
            <h3>#{order.id.slice(0, 8).toUpperCase()} · {labels[order.status]}</h3>
            <strong>{money(order.totalCents)}</strong>
        </div>
        <small>{new Date(order.createdAt).toLocaleString()}</small>
        <ul>{order.lines.map(l => <li key={l.sku}>{l.quantity} × {l.product} · {l.variant} · {money(l.unitCents)} each</li>)}</ul>
        <p><strong>{labels[order.payment]}</strong> · {labels[order.fulfillment]}</p>
        {counter && <button disabled={busy} onClick={() => update(order.id, order.fulfillment === 'READY' ? 'COLLECT' : 'READY')}>
            {order.fulfillment === 'READY' ? 'Mark collected' : 'Mark ready'}
        </button>}
        {(counter || order.fulfillment === 'QUEUED') &&
            <button className="ms-quiet" disabled={busy} onClick={() => update(order.id, counter ? 'CANCEL' : 'cancel')}>Cancel mock order</button>}
    </article>;
}

export default function MerchStore() {
    const { user, isAdmin } = useAuth();
    return <MemberStore key={user.id} memberId={user.id} isAdmin={isAdmin} />;
}

function MemberStore({ memberId, isAdmin }) {
    const session = useRef(null);
    const [changed, setChanged] = useState(false);
    const [catalog, setCatalog] = useState([]);
    const [orders, setOrders] = useState([]);
    const [queue, setQueue] = useState([]);
    const [cart, setCart] = useState([]);
    const [attempt, setAttempt] = useState(() => crypto.randomUUID());
    const [decline, setDecline] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [feedbackAt, setFeedbackAt] = useState('cart');
    const count = cart.reduce((sum, l) => sum + l.quantity, 0);
    const total = cart.reduce((sum, l) => sum + l.quantity * l.unitCents, 0);

    useLayoutEffect(() => {
        const active = openAccountSession(memberId, 'merch', () => {
            setOrders([]);
            setQueue([]);
            setCart([]);
            setChanged(true);
        });
        session.current = active;
        Promise.all([active.request('/catalog'), active.request('/orders'), isAdmin ? active.request('/queue') : []])
            .then(([products, mine, pending]) => {
                if (active.current()) { setCatalog(products); setOrders(mine); setQueue(pending); }
            }).catch(() => { if (active.current()) setError('Store unavailable. Check the local merch-demo profile and reload.'); });
        return () => active.close();
    }, [memberId, isAdmin]);

    if (changed) return <section className="ms-store">
        <p role="alert">Your sign-in changed or expired. Reload to check the current account before continuing.</p>
        <button onClick={() => window.location.reload()}>Reload account</button>
    </section>;

    function change(next) {
        setCart(next.filter(l => l.quantity > 0));
        setAttempt(crypto.randomUUID());
        setFeedbackAt('cart');
        setMessage('');
        setError('');
    }

    function add(product, size) {
        const sku = product.code + '-' + size;
        const existing = cart.find(l => l.sku === sku);
        if (count >= 10 || existing?.quantity >= 5) {
            setFeedbackAt('cart');
            setMessage('');
            setError('Limit of five per size and ten items per cart.');
            return;
        }
        change(existing ? cart.map(l => l.sku === sku ? { ...l, quantity: l.quantity + 1 } : l)
            : [...cart, { sku, name: product.name, size, quantity: 1, unitCents: product.unitCents }]);
        setMessage(product.name + ' added. ' + (count + 1) + ' in cart.');
    }

    async function refreshOrders(active) {
        const [mine, pending] = await Promise.all([
            active.request('/orders'), isAdmin ? active.request('/queue') : [],
        ]);
        if (active.current()) { setOrders(mine); setQueue(pending); }
    }

    async function submit(path, body, section = 'cart') {
        const active = session.current;
        if (!active.current()) return;
        setBusy(true);
        setFeedbackAt(section);
        setError('');
        setMessage('');
        try {
            const receipt = await active.request('/' + path, { method: 'POST', body: JSON.stringify(body) });
            if (!active.current()) return;
            if (body) {
                change(receipt.payment === 'MOCK_DECLINED' ? cart : []);
                setDecline(false);
            }
            setMessage('#' + receipt.id.slice(0, 8).toUpperCase() + ' · ' + labels[receipt.payment] + ' · ' +
                labels[receipt.fulfillment] + '. No money moved.');
            try {
                await refreshOrders(active);
            } catch { if (active.current()) setError('Saved. Reload to refresh order status.'); }
        } catch (err) {
            if (!active.current()) return;
            if (section === 'cart') {
                setError(err.message + ' Check your orders before changing the cart.');
            } else {
                // Another tab may have prepared, collected or cancelled this order. Only repeat the reads.
                try {
                    await refreshOrders(active);
                    if (active.current()) setError('Couldn’t confirm your update. The latest pickup status is shown below.');
                } catch {
                    if (active.current()) setError('Couldn’t confirm your update or refresh pickup status. Reload before trying again.');
                }
            }
        } finally {
            if (active.current()) setBusy(false);
        }
    }

    const update = (id, action) => submit((action === 'cancel' ? 'orders/' : 'queue/') + id + '/' + action,
        undefined, action === 'cancel' ? 'orders' : 'pickup');
    const feedback = <><p role="status">{message}</p>{error && <p role="alert">{error}</p>}</>;
    return <div className="ms-store">
        <Link to="/account">← My account</Link>
        <header className="ms-head">
            <div><div className="obi-eyebrow">Old Buzzard Hockey · Demo</div><h1 className="obi-page-title">LEAGUE STORE</h1></div>
            <nav aria-label="Store"><a href="#cart">Cart ({count})</a><a href="#orders">My orders</a>{isAdmin && <a href="#pickup">Pickup queue</a>}</nav>
        </header>
        <p className="ms-note">Try a mock order for rink pickup. All prices are examples in USD. Nothing will be charged, made or delivered.</p>
        <div className="ms-layout">
            <section aria-label="Sample products" className="ms-products">
                {catalog.map(p => <Product key={p.code} product={p} add={add} busy={busy} />)}
            </section>
            <section id="cart" className="ms-cart ms-pad">
                <h2>Your cart</h2>
                {!count && <p>Choose a size and add gear to try checkout.</p>}
                {cart.map(l => <div className="ms-line" key={l.sku}>
                    <div className="ms-row"><b>{l.name} · {l.size}</b><span>{money(l.unitCents * l.quantity)}</span></div>
                    <div className="ms-row">
                        <label>Qty <select disabled={busy} aria-label={l.name + ' ' + l.size + ' quantity'} value={l.quantity}
                            onChange={e => change(cart.map(item => item === l ? { ...l, quantity: Number(e.target.value) } : item))}>
                            {Array.from({ length: Math.min(5, 10 - count + l.quantity) }, (_, i) => <option key={i}>{i + 1}</option>)}
                        </select></label>
                        <button className="ms-quiet" disabled={busy} onClick={() => change(cart.filter(item => item !== l))}>Remove</button>
                    </div>
                </div>)}
                <div className="ms-row ms-total"><b>Mock total</b><strong>{money(total)}</strong></div>
                <label className="ms-check"><input type="checkbox" checked={decline} disabled={busy}
                    onChange={e => { setDecline(e.target.checked); setAttempt(crypto.randomUUID()); }} /> Simulate a decline</label>
                <button className="ms-primary" disabled={!count || busy} onClick={() => submit('orders', {
                    attempt, simulateDecline: decline, items: cart.map(({ sku, quantity }) => ({ sku, quantity })),
                })}>Place mock order</button>
                {feedbackAt === 'cart' && feedback}
            </section>
        </div>
        <section id="orders" className="ms-history">
            <h2>My orders</h2>
            <p>Latest 50 mock orders. Reload to check pickup status.</p>
            {feedbackAt === 'orders' && feedback}
            {!orders.length && <p>No orders yet.</p>}
            {orders.map(o => <Receipt key={o.id} order={o} update={update} busy={busy} />)}
        </section>
        {isAdmin && <section id="pickup" className="ms-history">
            <h2>Pickup queue</h2>
            <p>Admin demo · Match the order number at pickup. The queue shows up to 50 open orders.</p>
            {feedbackAt === 'pickup' && feedback}
            {!queue.length && <p>No pickups waiting.</p>}
            {queue.map(o => <Receipt key={o.id} order={o} counter update={update} busy={busy} />)}
        </section>}
    </div>;
}
