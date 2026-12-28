import { useEffect, useState } from 'react';

import draftSkateApi from '../../../services/draftSkateApi';
import { noteSkate } from './draftSkate';

/**
 * Finds the league's draft skate and puts the question in the setup. It looks as soon as the league
 * is known, because a setup that was started before the skate opens past the registration step. It
 * looks again when that step is opened, for GMs who have rated since.
 */
export function useSkate(leagueId, onStep, update) {
    const [look, setLook] = useState({});
    const [tries, setTries] = useState(0);

    useEffect(() => {
        if (!leagueId) return undefined;
        let current = true;
        draftSkateApi.current(leagueId)
            .then(({ skate }) => {
                if (!current) return;
                setLook({ leagueId, found: skate });
                update(s => noteSkate(s, skate));
            })
            .catch(err => { if (current) setLook({ leagueId, error: err.message }); });
        return () => { current = false; };
    }, [leagueId, onStep, tries, update]);

    return { ...(look.leagueId === leagueId ? look : {}), retry: () => setTries(n => n + 1) };
}
