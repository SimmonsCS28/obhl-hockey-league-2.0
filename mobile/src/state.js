import { createContext, useEffect, useState } from 'react';
import { base } from './session';

export const LeagueContext = createContext(null);

export function useFeed(load, id, revision, enabled = true) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    load(base, id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ id, revision, data, updated: Date.now() });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult((previous) => ({
            ...(previous?.id === id ? previous : {}),
            id,
            revision,
            error: true,
          }));
      });
    return () => controller.abort();
  }, [load, id, revision, enabled]);
  return enabled && result && result.id === id
    ? { ...result, refreshing: result.revision !== revision }
    : { refreshing: enabled };
}
