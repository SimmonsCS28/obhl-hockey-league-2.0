import { useCallback, useEffect, useRef, useState } from 'react';

const SAVE_AFTER_MS = 400;
const POLL_MS = 5000;
/** The server said no, and sending the same thing again would not change that. */
const REFUSED = [400, 404, 409];

const read = (key) => {
    try { return JSON.parse((key && localStorage.getItem(key)) || '{}'); } catch { return {}; }
};
const store = (key, edits) => {
    if (!key) return;
    try {
        if (Object.keys(edits).length) localStorage.setItem(key, JSON.stringify(edits));
        else localStorage.removeItem(key);
    } catch { /* Blocked storage: the edits still go out from this page. */ }
};

/**
 * A list that several people have open at once, for a rink with bad reception.
 *
 * What the server has is in `doc`, and is looked up again every few seconds. What was changed here
 * and is not confirmed yet is in `pending`, row id -> what changed, for the page to show on top. It
 * is sent again until it arrives. With a `storageKey` it even survives closing the page.
 *
 * `load()` and `save(pending, doc)` both return the whole document. `doc` is undefined until the
 * first one is in. `error.stays` is set when something was refused, so it needs reading. Any other
 * error is a bad connection, and goes away when the next try works.
 */
export function useLiveSheet({ load, save, storageKey }) {
    const [doc, setDocState] = useState(undefined);
    const [pending, setPendingState] = useState(() => read(storageKey));
    const [error, setError] = useState(null);

    const docRef = useRef(doc);
    const pendingRef = useRef(pending);
    const sending = useRef(null);
    const timer = useRef(null);
    const version = useRef(0);   // goes up with every change that arrived, so an older answer is not shown after it
    const calls = useRef({ load, save });
    useEffect(() => { calls.current = { load, save }; });

    const setDoc = useCallback((next) => { docRef.current = next; setDocState(next); }, []);
    const setPending = useCallback((next) => {
        pendingRef.current = next;
        setPendingState(next);
        store(storageKey, next);
    }, [storageKey]);

    const refresh = useCallback(async () => {
        const started = version.current;
        try {
            const next = await calls.current.load();
            if (started === version.current && !sending.current) setDoc(next);
            setError(e => (e?.stays ? e : null));
        } catch (err) {
            setError(err);
            if (err.status === 404) setDoc(undefined);
        }
    }, [setDoc]);

    /** Sends everything that is waiting. True once nothing is. */
    const flush = useCallback(() => {
        clearTimeout(timer.current);
        const sendAll = async () => {
            while (Object.keys(pendingRef.current).length) {
                const sent = pendingRef.current;
                try {
                    const next = await calls.current.save(sent, docRef.current);
                    version.current++;
                    setDoc(next);
                    // Whatever was changed again in the meantime is still waiting.
                    setPending(Object.fromEntries(Object.entries(pendingRef.current).filter(([id, edit]) => edit !== sent[id])));
                    setError(null);
                } catch (err) {
                    const stays = REFUSED.includes(err.status);
                    setError(Object.assign(err, { stays }));
                    if (!stays) return false;
                    setPending({});
                    version.current++;
                    return null;
                }
            }
            return true;
        };
        sending.current ||= sendAll().then(done => {
            sending.current = null;
            if (done === null) refresh();
            return !!done;
        });
        return sending.current;
    }, [refresh, setDoc, setPending]);

    const change = useCallback((id, edit) => {
        setPending({ ...pendingRef.current, [id]: { ...pendingRef.current[id], ...edit } });
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, SAVE_AFTER_MS);
    }, [flush, setPending]);

    /** Anything that is not an edit to a row. It goes after the edits, and returns the document too. */
    const run = useCallback(async (action) => {
        if (!(await flush())) return false;
        try {
            const next = await action();
            version.current++;
            setDoc(next);
            setError(null);
            return true;
        } catch (err) {
            setError(Object.assign(err, { stays: true }));
            return false;
        }
    }, [flush, setDoc]);

    useEffect(() => {
        const look = () => {
            if (document.hidden) return;
            if (Object.keys(pendingRef.current).length) flush(); else refresh();
        };
        // Edits left over from last time go out first, and that answers with the document too.
        if (Object.keys(pendingRef.current).length) flush(); else refresh();
        const every = setInterval(look, POLL_MS);
        document.addEventListener('visibilitychange', look);
        window.addEventListener('online', look);
        return () => {
            clearInterval(every);
            document.removeEventListener('visibilitychange', look);
            window.removeEventListener('online', look);
            flush();   // leaving right after an edit still saves it
        };
    }, [flush, refresh]);

    return { doc, pending, error, change, run };
}
