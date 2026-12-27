import { useEffect } from 'react';

/** Runs `refresh` when someone comes back to a tab they left open, which on a phone can be days later. */
export default function useOnReturn(refresh) {
    useEffect(() => {
        const onChange = () => { if (document.visibilityState === 'visible') refresh(); };
        document.addEventListener('visibilitychange', onChange);
        return () => document.removeEventListener('visibilitychange', onChange);
    }, [refresh]);
}
