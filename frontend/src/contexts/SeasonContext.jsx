import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getSeasons, request, setRequestSeason } from '../services/api';
import { useAuth, ScopedAuthProvider } from './AuthContext';
import { assignedLeagueCodes, defaultSeason, leaguePriority, publicScope, rememberedSeason, scopedUser } from '../utils/leagueSelection';

const SeasonContext = createContext(null);

// Storage can be unavailable (private browsing, blocked cookies); the site must still render.
function readStore(store, key) {
    try { return store.getItem(key); } catch { return null; }
}
function writeStore(store, key, value) {
    try {
        if (value == null) store.removeItem(key); else store.setItem(key, String(value));
    } catch { /* the pick still holds for this page view */ }
}
/*
 * Public league pick. A signed-out visitor's league persists on this device (localStorage), so a
 * returning visitor goes straight back to it. A signed-in account lands on its saved default each
 * visit, so its pick lasts only for this tab (sessionStorage). A particular session is always
 * tab-only: a returning visitor sees their league's current season, not last month's.
 */
function pickStores(signedIn) {
    return { league: signedIn ? sessionStorage : localStorage, season: sessionStorage };
}
function readPick(owner, signedIn) {
    const stores = pickStores(signedIn);
    return { league: readStore(stores.league, `obhl.scope.${owner}`),
        seasonId: Number(readStore(stores.season, `obhl.scopeSeason.${owner}`)) || null };
}
export function SeasonProvider({ children }) {
    const { user, loading: loadingAuth } = useAuth();
    const [allSeasons, setAllSeasons] = useState([]);
    const [memberships, setMemberships] = useState([]);
    const [commissions, setCommissions] = useState([]);
    const [catalog, setCatalog] = useState([]);
    const [browseOwner, setBrowseOwner] = useState(null);
    const [publicPick, setPublicPick] = useState(null);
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
        Promise.all([
            user ? request('/me/memberships').catch(() => []) : [],
            // Asked for by itself: memberships only list a commissioner's league once it has a season.
            user ? request('/api/league/draft/leagues').catch(() => []) : []
        ]).then(([data, leagues]) => {
            if (cancelled) return;
            setMemberships(data);
            setCommissions(leagues.map(l => l.code));
            setMembershipOwner(owner);
        });
        return () => { cancelled = true; };
    }, [owner, loadingAuth, user]);
    useEffect(() => {
        let live = true;
        if (user) request('/me/league-preference').then(value => {
            if (live) setPreference({ owner, code: value.leagueCode });
        }).catch(() => { if (live) setPreference({ owner, code: null }); });
        return () => { live = false; };
    }, [owner, user]);
    const preferredCode = preference?.owner === owner ? preference.code : null;
    // Until the account's default league is known, public pages wait rather than showing a stand-in league.
    const preferenceReady = !user || preference?.owner === owner;
    const signedIn = !!user;
    const pick = publicPick?.owner === owner ? publicPick : readPick(owner, signedIn);
    const storePick = next => {
        const stores = pickStores(signedIn);
        writeStore(stores.league, `obhl.scope.${owner}`, next.league);
        writeStore(stores.season, `obhl.scopeSeason.${owner}`, next.seasonId);
        setPublicPick({ owner, ...next });
    };
    const savePreference = async code => {
        await request('/me/league-preference', { method: 'PUT', body: JSON.stringify({ leagueCode: code }) });
        setPreference({ owner, code });
        // A newly saved default takes effect now, not only on the next visit.
        storePick({ league: null, seasonId: null });
    };
    const availableMemberships = membershipOwner === owner ? memberships : [];
    const assignedCodes = assignedLeagueCodes(availableMemberships);
    const browseAll = browseOwner === owner;
    const allowed = s => !assignedCodes.length || assignedCodes.includes(s.leagueCode);
    const workKey = `obhl.workScope.${owner}`;
    const remembered = rememberedSeason(seasons.filter(allowed),
        { tab: readStore(sessionStorage, workKey), saved: readStore(localStorage, workKey) });
    const explicitSeason = selection?.owner === owner && allSeasons.find(s => s.id === selection.id);
    const selectedSeasonId = explicitSeason?.id || remembered?.id
        || defaultSeason(seasons.filter(allowed), availableMemberships, preferredCode)?.id || null;
    // Public pages: a league with no seasons yet is still a valid choice. Operational screens need a real competition.
    const publicCodes = assignedCodes.length && !browseAll ? assignedCodes : leaguePriority;
    const publicView = loadingMemberships || !preferenceReady ? { leagueCode: null, season: null }
        : publicScope({ seasons, memberships: availableMemberships, pick, signedIn, preferredCode, allowedCodes: publicCodes });
    const selectPublicLeague = code => storePick({ league: code || null, seasonId: null });
    const selectPublicSeason = id => {
        const season = seasons.find(s => s.id === Number(id));
        if (season) storePick({ league: season.leagueCode || publicView.leagueCode, seasonId: season.id });
    };
    // Set synchronously so child effects cannot issue a request with the previous league's scope.
    setRequestSeason(selectedSeasonId);
    const setSelectedSeasonId = useCallback(id => {
        const numericId = Number(id);
        const finished = allSeasons.find(s => s.id === numericId)?.status === 'completed';
        setRequestSeason(numericId);
        writeStore(sessionStorage, workKey, finished ? numericId : null);
        if (!finished) writeStore(localStorage, workKey, numericId);
        setSelection({ owner, id: numericId });
    }, [owner, workKey, allSeasons]);
    const selectedSeason = allSeasons.find(s => s.id === selectedSeasonId) || null;
    const effectiveUser = user && {
        ...scopedUser(user, availableMemberships, selectedSeasonId), commissions: membershipOwner === owner ? commissions : []
    };
    return <SeasonContext.Provider value={{ seasons, allSeasons, memberships: availableMemberships,
        selectedSeasonId, setSelectedSeasonId, selectedSeason, catalog, preferredCode, savePreference, assignedCodes, browseAll,
        publicLeague: publicView.leagueCode, publicSeason: publicView.season, selectPublicLeague, selectPublicSeason,
        setBrowseAll: enabled => setBrowseOwner(enabled ? owner : null), isHistoricalView: selectedSeason?.status === 'completed',
        loadingSeasons: loadingSeasons || loadingMemberships || !preferenceReady }}>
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

/*
 * Season scope for the public pages. leagueCode is null while loading and until a signed-out visitor
 * picks a league (needsLeague); selectedSeason is null then, and for a picked league with no seasons yet.
 */
// eslint-disable-next-line react-refresh/only-export-components -- paired context hook
export function usePublicSeason() {
    const ctx = useSeason();
    return { ...ctx, setSelectedSeasonId: ctx.selectPublicSeason, selectedSeason: ctx.publicSeason,
        selectedSeasonId: ctx.publicSeason?.id ?? null, leagueCode: ctx.publicLeague,
        needsLeague: !ctx.publicLeague && !ctx.loadingSeasons };
}
