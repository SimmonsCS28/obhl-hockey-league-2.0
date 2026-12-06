import { useEffect, useState } from 'react';

// A return visit can display the last result for that season while it revalidates.
export default function useSeasonList(path, seasonId) {
    const [results, setResults] = useState({});
    useEffect(() => {
        if (!seasonId) return;
        const controller = new AbortController();
        async function load() {
            try {
                const response = await fetch(path + '?seasonId=' + seasonId, { signal: controller.signal });
                if (!response.ok) throw new Error('Could not load league data.');
                const rows = await response.json();
                if (!controller.signal.aborted) setResults(old => ({ ...old, [seasonId]: { rows } }));
            } catch (error) {
                if (!controller.signal.aborted) setResults(old => ({ ...old, [seasonId]: { error: error.message } }));
            }
        }
        load();
        return () => controller.abort();
    }, [path, seasonId]);
    const result = results[seasonId];
    return { rows: result?.rows || [], error: result?.error, loading: !!seasonId && !result };
}
