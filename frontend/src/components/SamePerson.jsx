import { useState } from 'react';
import { joinPeople, peopleNotSame } from '../services/api';
import { afterJoin, signInLine, statLine, staffLine } from './samePersonText.js';
import './SamePerson.css';

/**
 * Two records with one name. The admin says whether they are one person, and if so which email and
 * sign-in stays. `onAnswered` runs once that is saved.
 */
export function SamePersonCard({ pair, onAnswered }) {
    const { a, b } = pair;
    const [keep, setKeep] = useState(pair.suggested);
    const [confirming, setConfirming] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const kept = keep === a.personId ? a : b;
    const other = kept === a ? b : a;
    const name = `${kept.firstName || ''} ${kept.lastName || ''}`.trim();

    const answer = async (save) => {
        setSaving(true);
        setError('');
        try {
            await save();
            await onAnswered();
        } catch (err) {
            setError(err.message || 'That could not be saved.');
            setSaving(false);
        }
    };

    return (
        <section className="spc-card" aria-label={name}>
            <h4 className="spc-name">{name}</h4>
            <fieldset className="spc-sides" disabled={saving}>
                <legend className="spc-hint">If they are one person, which email do they use now?</legend>
                {[a, b].map(side => (
                    <label key={side.personId} className={`spc-side ${side === kept ? 'is-kept' : ''}`}>
                        <span className="spc-pick">
                            <input type="radio" name={`keep-${a.personId}-${b.personId}`} checked={side === kept}
                                onChange={() => setKeep(side.personId)} />
                            <span className="spc-email">{side.email || 'No email'}</span>
                        </span>
                        <span className="spc-meta">{signInLine(side)}</span>
                        {side.seasons.length > 0 ? (
                            <ul className="spc-seasons">
                                {side.seasons.map(s => (
                                    <li key={s.season}>{s.season}{(s.team || s.goalie) && <span> · {s.goalie ? 'Goalie' : s.team}</span>}</li>
                                ))}
                            </ul>
                        ) : <span className="spc-meta">Not on any player list</span>}
                        {statLine(side) && <span className="spc-meta">{statLine(side)}</span>}
                        {staffLine(side) && <span className="spc-meta">Staff: {staffLine(side)}</span>}
                    </label>
                ))}
            </fieldset>

            {error && <div className="spc-error" role="alert">{error}</div>}

            {confirming ? (
                <div className="spc-confirm">
                    <p>{afterJoin(kept, other)} This can’t be undone here.</p>
                    <div className="spc-actions">
                        <button type="button" className="spc-btn" disabled={saving} onClick={() => setConfirming(false)}>Back</button>
                        <button type="button" className="spc-btn spc-btn--yes" disabled={saving}
                            onClick={() => answer(() => joinPeople(kept.personId, other.personId))}>
                            {saving ? 'Joining…' : 'Join them'}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="spc-actions">
                    <button type="button" className="spc-btn" disabled={saving}
                        onClick={() => answer(() => peopleNotSame(a.personId, b.personId))}>Different people</button>
                    <button type="button" className="spc-btn spc-btn--yes" disabled={saving} onClick={() => setConfirming(true)}>Same person</button>
                </div>
            )}
        </section>
    );
}

/** Users & Roles: everybody who may be here twice. */
export default function SamePersonTab({ pairs, error, onAnswered }) {
    return (
        <div className="spc-tab">
            <div className="spc-intro">
                <h3 className="spc-title">Same Person?</h3>
                <p>
                    Somebody who comes back with a new email can end up here twice, with their seasons and stats split in two.
                    These records have the same name and were never in the same season.
                </p>
            </div>
            {error && <div className="spc-error" role="alert">{error}</div>}
            {!error && !pairs && <div className="spc-empty">Loading…</div>}
            {pairs?.length === 0 && <div className="spc-empty">Nobody looks like they are here twice.</div>}
            {pairs?.map(pair => <SamePersonCard key={`${pair.a.personId}-${pair.b.personId}`} pair={pair} onAnswered={onAnswered} />)}
        </div>
    );
}
