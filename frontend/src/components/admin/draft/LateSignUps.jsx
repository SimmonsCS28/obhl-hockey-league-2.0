import { useRef, useState } from 'react';

import DraftService from '../../../services/DraftService';
import { findLate, fullName, REGISTRATION_FILE_TYPES } from './draftSetup';
import DraftModal from './DraftModal';
import { Notice } from './DraftSetupParts';

/** Adds people from a newer registration file to the pool. Nobody already in the draft is touched. */
export default function LateSignUps({ leagueId, inDraft, onAdd, onClose }) {
    const [late, setLate] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const inputRef = useRef(null);

    const read = async (file) => {
        if (!file) return;
        setLoading(true);
        setError('');
        try {
            const rows = await DraftService.importRegistration(file, leagueId);
            // Same name, other email: probably the same person again, so they start unticked.
            setLate(findLate(rows, inDraft).map(l => ({ ...l, add: !l.sameName })));
        } catch (err) {
            setError(err.message);
        }
        setLoading(false);
    };
    const ticked = (late || []).filter(l => l.add);

    return (
        <DraftModal
            title="Add late sign-ups"
            onClose={onClose}
            footer={<>
                <button type="button" className="obi-draft-btn" onClick={onClose}>Cancel</button>
                <button type="button" className="obi-draft-btn is-primary" disabled={!ticked.length} onClick={() => onAdd(ticked.map(l => l.player))}>
                    {ticked.length ? `Add ${ticked.length} to the pool` : 'Add to the pool'}
                </button>
            </>}
        >
            <p style={{ marginTop: 0 }}>Download the registration from DaySmart again and choose it here. Only people who are not in this draft yet are added. Teams stay as they are.</p>
            <input ref={inputRef} type="file" accept={REGISTRATION_FILE_TYPES} hidden onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} />
            <button type="button" className="obi-draft-btn" disabled={loading} onClick={() => inputRef.current.click()} style={{ marginBottom: 14 }}>
                {loading ? 'Reading…' : late ? 'Choose another file' : 'Choose file'}
            </button>
            {error && <Notice kind="stop">{error}</Notice>}
            {late && late.length === 0 && <Notice kind="good">Everyone in that file is already in this draft.</Notice>}
            {late && late.map((l, i) => (
                <label key={l.player.email} className="obi-draft-row" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={l.add} onChange={(e) => setLate(all => all.map((x, n) => (n === i ? { ...x, add: e.target.checked } : x)))} />
                    <span className="obi-draft-row-name">{fullName(l.player)}</span>
                    <span className="obi-draft-row-meta">
                        {l.sameName ? 'Same name as someone in the draft' : l.player.skillRating ? `${l.player.position} · ${l.player.skillRating}` : `${l.player.position} · no rating yet`}
                    </span>
                </label>
            ))}
        </DraftModal>
    );
}
