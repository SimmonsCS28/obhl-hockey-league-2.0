import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getSeasons, request, setRequestSeason } from '../services/api';
import { useAuth, ScopedAuthProvider } from './AuthContext';
import { assignedLeagueCodes, leaguePriority, preferredSeason, scopedUser } from '../utils/leagueSelection';

const SeasonContext = createContext(null);
export function SeasonProvider({ children }) {
    const { user, loading: loadingAuth } = useAuth();
    const [allSeasons, setAllSeasons] = useState([]);
    const [memberships, setMemberships] = useState([]);
    const [catalog, setCatalog] = useState([]);
    const [browseOwner, setBrowseOwner] = useState(null);
    const [publicSelection, setPublicSelection] = useState(null);
    const [preference, setPreference] = useState(null);
    const [selection, setSelection] = useState(null);
    const [loadingSeasons, setLoadingSeasons] = useState(true);
    const [membershipOwner, setMembershipOwner] = useState(null);
    const seasons = useMemo(() => allSeasons.filter(s => s.type !== 'TOURNAMENT'), [allSeasons]);
    const owner = user?.id || 'guest';
    const loadingMemberships = loadingAuth || membershipOwner !== owner;
    useEffect(() => {
        let current = true;
        request('/session-catalog').then(data => { if (current) setCatalog(data.leagues); })
            .catch(err => console.error('Failed to load league catalog:', err));
        return () => { current = false; };
    }, []);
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
    useEffect(() => {
        let live = true;
        if (user) request('/me/league-preference').then(value => {
            if (live) setPreference({ owner, code: value.leagueCode });
        }).catch(() => {});
        return () => { live = false; };
    }, [owner, user]);
    const preferredCode = preference?.owner === owner ? preference.code : null;
    const savePreference = async code => {
        await request('/me/league-preference', { method: 'PUT', body: JSON.stringify({ leagueCode: code }) });
        setPreference({ owner, code });
    };
    const availableMemberships = membershipOwner === owner ? memberships : [];
    const assignedCodes = assignedLeagueCodes(availableMemberships);
    const browseAll = browseOwner === owner;
    const allowed = s => !assignedCodes.length || assignedCodes.includes(s.leagueCode);
    const saved = localStorage.getItem(`obhl.workScope.${owner}`);
    const explicitSeason = selection?.owner === owner && allSeasons.find(s => s.id === selection.id);
    const selectedSeasonId = explicitSeason?.id || seasons.find(s => s.id === Number(saved) && allowed(s))?.id
        || preferredSeason(seasons.filter(s => allowed(s) && s.leagueCode === preferredCode), availableMemberships)?.id
        || preferredSeason(seasons.filter(allowed), availableMemberships)?.id || null;
    // Empty leagues are valid public filters. Operational screens still need a real competition.
    const publicCode = publicSelection?.owner === owner ? publicSelection.value : localStorage.getItem(`obhl.scope.${owner}`);
    const setPublicScope = value => {
        localStorage.setItem(`obhl.scope.${owner}`, value);
        setPublicSelection({ owner, value });
    };
    const emptyCode = publicCode;
    const emptyLeague = leaguePriority.includes(emptyCode)
        && (!assignedCodes.length || browseAll || assignedCodes.includes(emptyCode))
        && !seasons.some(s => s.leagueCode === emptyCode) ? emptyCode : null;
    const selectEmptyLeague = setPublicScope;
    // Set synchronously so child effects cannot issue a request with the previous league's scope.
    setRequestSeason(selectedSeasonId);
    const setSelectedSeasonId = useCallback(id => {
        const numericId = Number(id);
        setRequestSeason(numericId);
        localStorage.setItem(`obhl.workScope.${owner}`, String(numericId));
        setSelection({ owner, id: numericId });
    }, [owner]);
    const selectedSeason = allSeasons.find(s => s.id === selectedSeasonId) || null;
    const effectiveUser = scopedUser(user, availableMemberships, selectedSeasonId);
    return <SeasonContext.Provider value={{ seasons, allSeasons, memberships: availableMemberships,
        selectedSeasonId, setSelectedSeasonId, selectedSeason, catalog, publicCode, setPublicScope, preferredCode, savePreference, emptyLeague, selectEmptyLeague, assignedCodes, browseAll,
        setBrowseAll: enabled => setBrowseOwner(enabled ? owner : null), isHistoricalView: selectedSeason?.status === 'completed',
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

// eslint-disable-next-line react-refresh/only-export-components -- paired context hook
export function usePublicSeason() {
    const ctx = useSeason();
    const visibleSeasons = ctx.assignedCodes.length && !ctx.browseAll
        ? ctx.seasons.filter(s => ctx.assignedCodes.includes(s.leagueCode)) : ctx.seasons;
    const selectedSeason = ctx.emptyLeague ? null : visibleSeasons.find(s => s.id === Number(ctx.publicCode))
        || preferredSeason(visibleSeasons.filter(s => s.leagueCode === ctx.preferredCode), ctx.memberships)
        || preferredSeason(visibleSeasons, ctx.memberships);
    return { ...ctx, setSelectedSeasonId: ctx.setPublicScope, selectedSeason, selectedSeasonId: selectedSeason?.id ?? null,
        leagueCode: ctx.emptyLeague || selectedSeason?.leagueCode || 'C' };
}
