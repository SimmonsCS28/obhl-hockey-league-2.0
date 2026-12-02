import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getSeasons, request, setRequestSeason } from '../services/api';
import { useAuth, ScopedAuthProvider } from './AuthContext';
import { preferredSeason, scopedUser } from '../utils/leagueSelection';

const SeasonContext = createContext(null);
export function SeasonProvider({ children }) {
    const { user, loading: loadingAuth } = useAuth();
    const [allSeasons, setAllSeasons] = useState([]);
    const [memberships, setMemberships] = useState([]);
    const [selection, setSelection] = useState(null);
    const [loadingSeasons, setLoadingSeasons] = useState(true);
    const [membershipOwner, setMembershipOwner] = useState(null);
    const seasons = useMemo(() => allSeasons.filter(s => s.type !== 'TOURNAMENT'), [allSeasons]);
    const owner = user?.id || 'guest';
    const loadingMemberships = loadingAuth || membershipOwner !== owner;
    useEffect(() => {
        let cancelled = false;
        getSeasons('ALL').then(data => { if (!cancelled) setAllSeasons(data); })
            .catch(err => console.error('Failed to load seasons:', err))
            .finally(() => { if (!cancelled) setLoadingSeasons(false); });
        return () => { cancelled = true; };
    }, []);
    useEffect(() => {
        if (loadingAuth) return;
        let cancelled = false;
        (user ? request('/me/memberships') : Promise.resolve([])).then(data => {
            if (!cancelled) { setMemberships(data); setMembershipOwner(owner); }
        }).catch(() => { if (!cancelled) { setMemberships([]); setMembershipOwner(owner); } });
        return () => { cancelled = true; };
    }, [owner, loadingAuth, user]);
    const availableMemberships = membershipOwner === owner ? memberships : [];
    const saved = Number(localStorage.getItem(`obhl.scope.${owner}`));
    const selectedSeasonId = selection?.owner === owner && allSeasons.some(s => s.id === selection.id)
        ? selection.id : seasons.find(s => s.id === saved)?.id || preferredSeason(seasons, availableMemberships)?.id || null;
    // Set synchronously so child effects cannot issue a request with the previous league's scope.
    setRequestSeason(selectedSeasonId);
    const setSelectedSeasonId = useCallback(id => {
        const numericId = Number(id);
        setRequestSeason(numericId);
        localStorage.setItem(`obhl.scope.${owner}`, String(numericId));
        setSelection({ owner, id: numericId });
    }, [owner]);
    const selectedSeason = allSeasons.find(s => s.id === selectedSeasonId) || null;
    const effectiveUser = scopedUser(user, availableMemberships, selectedSeasonId);
    return <SeasonContext.Provider value={{ seasons, allSeasons, memberships: availableMemberships,
        selectedSeasonId, setSelectedSeasonId, selectedSeason, isHistoricalView: selectedSeason?.status === 'completed',
        loadingSeasons: loadingSeasons || loadingMemberships }}>
        <ScopedAuthProvider user={effectiveUser} memberships={availableMemberships} loadingMemberships={loadingMemberships}>
            {children}
        </ScopedAuthProvider>
    </SeasonContext.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components -- paired context hook
export function useSeason() {
    const ctx = useContext(SeasonContext);
    if (!ctx) throw new Error('useSeason must be used within a SeasonProvider');
    return ctx;
}
