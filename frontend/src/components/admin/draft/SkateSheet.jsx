import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import draftSkateApi from '../../../services/draftSkateApi';
import { TEAM_COLOR_NAMES } from './draftLayout';
import { byName, count, fullName, listOf } from './draftSetup';
import { ageOf, byJersey, here, jerseyName, savedSay, whyNot, withPending } from './draftSkate';
import DraftModal from './DraftModal';
import { Answer, Icon, JerseyTile, Notice, RatingStrip } from './DraftSetupParts';
import { useLiveSheet } from './useLiveSheet';
import './DraftBoard.css';
import './DraftSetup.css';
import './DraftSkate.css';

/**
 * Where a GM rates the new players at the draft skate. No sign-in: nobody is a GM on this site until
 * the draft is finalized, and that is after the skate.
 *
 * Two links lead here. `?join=` is the one every GM gets, and asks who they are. `?page=` is one
 * GM's own page. The pages made on this phone are remembered, so the first link leads back to them.
 */

const MINE = 'obhl-draft-skate-pages';
const readMine = () => {
    try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch { return []; }
};
const writeMine = (pages) => {
    try { localStorage.setItem(MINE, JSON.stringify(pages)); } catch { /* Blocked storage: their own link still works. */ }
};
/** `page` is {token, name, join}. `join` is empty when they came in through their own link. */
const remember = (page) => writeMine([...readMine().filter(p => p.token !== page.token), page]);
const forget = (token) => writeMine(readMine().filter(p => p.token !== token));

export default function SkateSheet() {
    const [params, setParams] = useSearchParams();
    const page = params.get('page');
    const join = params.get('join');
    const [asking, setAsking] = useState(null);   // {title, body, yes, onYes}
    const open = (mine) => { remember(mine); setParams({ page: mine.token }); };

    return (
        <main className="obi-draft-root is-setup obi-skate-page">
            <div className="obi-setup">
                {page ? <GmPage key={page} token={page} ask={setAsking} />
                    : join ? <Join key={join} join={join} onOpen={open} />
                        : <Dead>This link is missing its last part. Open the one you were sent again.</Dead>}
            </div>

            {/* Outside .obi-setup: a container query makes that box the frame for anything position: fixed. */}
            {asking && (
                <DraftModal
                    title={asking.title}
                    onClose={() => setAsking(null)}
                    footer={<>
                        <button type="button" className="obi-setup-btn" data-autofocus onClick={() => setAsking(null)}>Not yet</button>
                        <button type="button" className="obi-setup-btn is-main" onClick={() => { setAsking(null); asking.onYes(); }}>{asking.yes}</button>
                    </>}
                >
                    {asking.body}
                </DraftModal>
            )}
        </main>
    );
}

const Dead = ({ children }) => (
    <div className="obi-setup-page">
        <Notice kind="stop" title="This page can’t be opened">{children}</Notice>
    </div>
);

// ---------------------------------------------------------------- the link every GM gets

function Join({ join, onOpen }) {
    const [league, setLeague] = useState('');
    const [dead, setDead] = useState('');
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [mine] = useState(() => readMine().filter(p => p.join === join));

    useEffect(() => {
        draftSkateApi.lookUp(join).then(found => setLeague(found.league)).catch(err => setDead(whyNot(err)));
    }, [join]);

    const start = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const { token } = await draftSkateApi.join(join, name);
            onOpen({ token, join, name: name.trim() });
        } catch (err) {
            setError(whyNot(err));
            setBusy(false);
        }
    };

    if (dead) return <Dead>{dead}</Dead>;
    return (
        <>
            <div className="obi-setup-band"><strong>{league ? `${league} draft skate` : 'Draft skate'}</strong></div>
            <div className="obi-setup-page">
                {mine.length > 0 && (
                    <section className="obi-setup-group" aria-label="Pages on this phone">
                        <h2>Welcome back</h2>
                        {mine.map(p => <button key={p.token} type="button" className="obi-setup-btn is-main is-big" onClick={() => onOpen(p)}>Open {p.name}’s page</button>)}
                    </section>
                )}
                <form className="obi-setup-group" onSubmit={start}>
                    <h2>{mine.length ? 'Somebody else?' : 'Rate the new players'}</h2>
                    <p>Type your name to get your own page. Only you change the ratings on it, and the other GMs don’t see them.</p>
                    <div className="obi-skate-join">
                        <input className="obi-setup-field" autoComplete="name" placeholder="First and last name" aria-label="Your first and last name" required minLength={2} maxLength={60}
                            value={name} onChange={(e) => setName(e.target.value)} />
                        <button type="submit" className="obi-setup-btn is-main is-big" disabled={busy || !name.trim()}>{busy ? 'Opening…' : 'Start rating'}</button>
                    </div>
                    {error && <div className="obi-setup-error" role="alert"><Icon name="warn" size={20} />{error}</div>}
                </form>
            </div>
        </>
    );
}

// ---------------------------------------------------------------- somebody who isn't on the sheet

const BLANK = { firstName: '', lastName: '', position: '', jerseyColor: '', jerseyNumber: '' };
const POSITIONS = [['Forward', 'Forward'], ['Defense', 'Defense']];

/**
 * For a new player who came to the skate without being on the sheet, often because they signed up
 * as returning. Every GM gets them. The jersey is needed too, so the others can find them on the ice.
 */
function AddSkater({ token, run, error }) {
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState(BLANK);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [added, setAdded] = useState('');
    const set = (patch) => { setForm(f => ({ ...f, ...patch })); setFailed(false); };
    const ready = form.firstName.trim() && form.lastName.trim() && form.position && form.jerseyColor && form.jerseyNumber;

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        const done = await run(() => draftSkateApi.addSkater(token, form));
        setBusy(false);
        setFailed(!done);
        if (!done) return;
        setAdded(`${form.firstName.trim()} ${form.lastName.trim()}`);
        setForm(BLANK);
        setOpen(false);
    };

    if (!open) {
        return (
            <div className="obi-skate-add">
                {added && <p role="status"><strong>{added}</strong> is on the list for every GM now.</p>}
                <button type="button" className="obi-setup-btn" onClick={() => { setOpen(true); setAdded(''); }}>
                    <Icon name="plus" size={18} weight={2.4} />Add a player who isn’t on the list
                </button>
            </div>
        );
    }
    return (
        <form className="obi-setup-card obi-setup-form obi-skate-add" onSubmit={submit}>
            <h3>Add a player</h3>
            <p>For a new player at the skate who isn’t on the list. Every GM can rate them.</p>
            <div className="obi-setup-fields">
                <label>
                    First name
                    <input className="obi-setup-field" required maxLength={40} autoComplete="off" value={form.firstName} onChange={(e) => set({ firstName: e.target.value })} />
                </label>
                <label>
                    Last name
                    <input className="obi-setup-field" required maxLength={40} autoComplete="off" value={form.lastName} onChange={(e) => set({ lastName: e.target.value })} />
                </label>
            </div>
            <div className="obi-skate-add-position">
                <span className="obi-skate-add-label">Position</span>
                <Answer label="Position" value={form.position} options={POSITIONS} onChange={(position) => set({ position })} />
            </div>
            <div className="obi-setup-fields">
                <label>
                    Jersey color
                    <select className="obi-setup-field" required value={form.jerseyColor} onChange={(e) => set({ jerseyColor: e.target.value })}>
                        <option value="">Pick one</option>
                        {TEAM_COLOR_NAMES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                </label>
                <label>
                    Jersey number
                    <input className="obi-setup-field" required inputMode="numeric" autoComplete="off" maxLength={3} placeholder="Number" value={form.jerseyNumber}
                        onChange={(e) => set({ jerseyNumber: e.target.value.replace(/\D/g, '') })} />
                </label>
            </div>
            {failed && error && <div className="obi-setup-error" role="alert"><Icon name="warn" size={20} />{whyNot(error)}</div>}
            <div className="obi-setup-actions">
                <button type="submit" className="obi-setup-btn is-main" disabled={busy || !ready}>{busy ? 'Adding…' : 'Add them'}</button>
                <button type="button" className="obi-setup-btn" disabled={busy} onClick={() => { setOpen(false); setForm(BLANK); setFailed(false); }}>Cancel</button>
            </div>
        </form>
    );
}

// ---------------------------------------------------------------- one GM's own page

const SORTS = [['jersey', 'By jersey'], ['name', 'By name']];
const ratingsIn = (edits) => Object.fromEntries(Object.entries(edits).map(([id, { rating }]) => [id, rating]));

function GmPage({ token, ask }) {
    const { doc: sheet, pending, error, change, run } = useLiveSheet({
        load: () => draftSkateApi.page(token),
        save: (edits) => draftSkateApi.rate(token, ratingsIn(edits)),
        storageKey: `obhl-draft-skate-unsaved:${token}`
    });
    const [known, setKnown] = useState(() => readMine().some(p => p.token === token));
    const [sort, setSort] = useState('jersey');
    const [busy, setBusy] = useState(false);
    const [refused, setRefused] = useState(false);   // Finalize was pressed and did not go through

    const gone = error?.status === 404;
    useEffect(() => { if (gone) forget(token); }, [gone, token]);

    if (gone) return <Dead>{error.message}</Dead>;
    if (!sheet) return <div className="obi-setup-page"><p role="status">{error ? 'No connection yet. Trying again…' : 'Opening your page…'}</p></div>;

    // Somebody else's page, passed along by mistake, would let two GMs write over each other.
    if (!known) {
        return (
            <>
                <div className="obi-setup-band"><strong>{sheet.league} draft skate</strong></div>
                <div className="obi-setup-page">
                    <h2>Are you {sheet.gmName}?</h2>
                    <p>This page is only for {sheet.gmName}. If you’re another GM, ask the commissioner for the link that everybody gets, and make your own page there.</p>
                    <div>
                        <button type="button" className="obi-setup-btn is-main is-big" onClick={() => { remember({ token, name: sheet.gmName }); setKnown(true); }}>Yes, open my page</button>
                    </div>
                </div>
            </>
        );
    }

    const final = !!sheet.finalizedAt;
    const rookies = withPending(sheet.rookies, pending).sort(sort === 'jersey' ? byJersey : byName);
    const present = here(rookies);
    const away = rookies.filter(r => r.absent);
    const left = present.filter(r => !r.rating);

    const finalize = () => ask({
        title: 'Finalize your ratings?',
        yes: 'Finalize',
        body: (
            <p className="obi-setup-modal-text">
                {left.length > 0 && <>You haven’t rated {left.length > 6 ? count(left.length, 'player') : listOf(left.map(r => [fullName(r), jerseyName(r) && `(${jerseyName(r)})`].filter(Boolean).join(' ')))}. </>}
                After this you can’t change your ratings, unless the commissioner reopens your page.
            </p>
        ),
        onYes: async () => {
            setBusy(true);
            const done = await run(() => draftSkateApi.finalize(token));
            setRefused(!done);
            setBusy(false);
            if (done) window.scrollTo(0, 0);
        }
    });

    return (
        <>
            <div className="obi-setup-band">
                <strong>{sheet.gmName}</strong>
                <span>{sheet.league} draft skate</span>
            </div>
            <div className="obi-setup-page">
                {final ? (
                    <Notice kind="good" title="Your ratings are final">Thanks, that’s everything. To change one, ask the commissioner to reopen your page.</Notice>
                ) : <p>Rate everybody from 1 to 10, where 10 is the best. Tap a rating again to clear it.</p>}
                {error?.stays && <Notice kind="stop" flag="That didn’t work">{whyNot(error)}</Notice>}
                {rookies.length > 0 && <Answer label="Order" value={sort} onChange={setSort} options={SORTS} />}
                <ul className="obi-setup-card obi-skate-list">
                    {present.map(r => (
                        <li key={r.id} className={`obi-setup-row obi-setup-rate ${r.rating ? 'is-rated' : ''}`}>
                            <JerseyTile rookie={r} />
                            <div className="obi-setup-who">
                                <div className="obi-setup-name">{fullName(r)}</div>
                                <div className="obi-setup-meta">{[jerseyName(r) || 'No jersey yet', r.position, ageOf(r), r.addedBy && `added by ${r.addedBy}`].filter(Boolean).join(' · ')}</div>
                            </div>
                            <RatingStrip person={{ ...r, key: r.id }} disabled={final || busy} onChange={(rating) => change(r.id, { rating })} />
                        </li>
                    ))}
                    {present.length === 0 && <li className="obi-setup-row">Nobody to rate yet. The players show up here as soon as they’re added.</li>}
                </ul>
                {away.length > 0 && <p><strong>Not here:</strong> {listOf(away.map(fullName))}</p>}
                <AddSkater token={token} run={run} error={error} />
            </div>
            <div className="obi-setup-bar">
                <div className={`obi-setup-say ${final || !left.length ? 'is-ready' : ''}`} role="status">
                    <span>
                        <strong>{present.length - left.length} of {present.length} rated</strong>
                        <span>{final ? 'Finalized' : refused ? 'Not finalized yet. Try again' : savedSay(pending, error)}</span>
                    </span>
                </div>
                {!final && <button type="button" className="obi-setup-btn is-next" disabled={busy || present.length === left.length} onClick={finalize}>{busy ? 'Finalizing…' : 'Finalize my ratings'}</button>}
            </div>
        </>
    );
}
