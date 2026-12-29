export const leaguePriority = ['B', 'C', 'D', 'D2'];
// The league a signed-in account lands on when nothing better is known.
export const DEFAULT_LEAGUE = 'C';

export function assignedLeagueCodes(memberships) {
    return leaguePriority.filter(code => memberships.some(m => m.leagueCode === code && m.status === 'active'));
}

export function seasonForLeague(seasons, code, current, memberships) {
    const choices = seasons.filter(s => s.type !== 'TOURNAMENT' && (s.leagueCode || DEFAULT_LEAGUE) === code);
    return choices.find(s => current?.sessionId != null && s.sessionId === current.sessionId)
        || preferredSeason(choices, memberships);
}

// The league of the member's current competition: an active-session membership first, otherwise
// the most recent one. Null when the account has no active membership.
export function membershipLeagueCode(seasons, memberships = []) {
    const ids = new Set(memberships.filter(m => m.status === 'active').map(m => m.seasonId));
    const season = preferredSeason(seasons.filter(s => ids.has(s.id)), memberships);
    return season?.leagueCode || assignedLeagueCodes(memberships)[0] || null;
}

// Where a signed-in account lands, best first: the saved default league, the league of their
// membership, then C. Deliberately not leaguePriority order, which would put everyone in B.
export function defaultLeagueOrder(seasons, memberships = [], preferredCode = null) {
    return [...new Set([preferredCode, membershipLeagueCode(seasons, memberships), DEFAULT_LEAGUE])]
        .filter(code => leaguePriority.includes(code));
}

// The working competition for an account that has not chosen one: the first league in
// defaultLeagueOrder that has a season.
export function defaultSeason(seasons, memberships = [], preferredCode = null) {
    return defaultLeagueOrder(seasons, memberships, preferredCode)
        .map(code => seasonForLeague(seasons, code, null, memberships)).find(Boolean)
        || preferredSeason(seasons, memberships);
}

/**
 * The season somebody was working in before. `saved` lasts between visits, but only until that season
 * is over: after a draft everyone belongs in the new season, above all its new GMs. A finished season
 * they opened on purpose is `tab`, which lasts as long as the browser tab.
 */
export function rememberedSeason(seasons, { tab, saved }) {
    return seasons.find(s => s.id === Number(tab))
        || seasons.find(s => s.id === Number(saved) && s.status !== 'completed')
        || null;
}

/*
 * What the public pages show. `pick` is the visitor's own choice: `league` (a league code; a season
 * id stored by the first multi-league release also counts as its league) and optionally `seasonId`
 * for a particular session of that league. Without a pick a signed-out visitor sees no league, so
 * nobody is put in a league they did not choose; a signed-in account gets its default league.
 * `allowedCodes` narrows the leagues a member may browse.
 */
export function publicScope({ seasons, memberships = [], pick = {}, signedIn = false, preferredCode = null,
    allowedCodes = leaguePriority }) {
    const allowed = code => leaguePriority.includes(code) && allowedCodes.includes(code);
    const legacy = /^\d+$/.test(String(pick?.league)) && seasons.find(s => s.id === Number(pick.league));
    const picked = [pick?.league, legacy?.leagueCode].find(allowed);
    const leagueCode = picked
        || (signedIn ? defaultLeagueOrder(seasons, memberships, preferredCode).find(allowed) || allowedCodes.find(allowed) : null)
        || null;
    if (!leagueCode) return { leagueCode: null, season: null };
    const choices = seasons.filter(s => s.type !== 'TOURNAMENT' && (s.leagueCode || DEFAULT_LEAGUE) === leagueCode);
    const season = choices.find(s => s.id === Number(pick?.seasonId)) || preferredSeason(choices, memberships);
    return { leagueCode, season };
}

function rank(league) {
    const index = leaguePriority.indexOf(league);
    return index < 0 ? leaguePriority.length : index;
}

export function sessionGroups(seasons) {
    const groups = new Map();
    for (const season of seasons) {
        const key = season.sessionId ?? `standalone-${season.id}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(season);
    }
    return Array.from(groups.values(), group => group.sort((a, b) =>
        rank(a.leagueCode) - rank(b.leagueCode) || a.id - b.id));
}

export function preferredSeason(seasons, memberships = []) {
    const ordered = [...seasons].sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)) || a.id - b.id);
    const active = ordered.filter(s => s.isActive || s.status === 'active');
    const groups = sessionGroups(active.length ? active : ordered);
    const memberIds = new Set(memberships.filter(m => m.status === 'active').map(m => m.seasonId));
    const choices = groups.flat();
    return choices.find(s => memberIds.has(s.id)) || choices[0] || null;
}
/**
 * The admin tools somebody may open. A commissioner's rights follow the season picked in the top
 * bar, except the draft and the skate before it: they ask which league, and it may have no season yet.
 * The how-tos are the same for every league, so they stay open too.
 */
export function canOpenAdminTool(user, tool) {
    if (user?.roles?.includes('ADMIN')) return true;
    if (['draft', 'draft-skate', 'how-to'].includes(tool) && user?.commissions?.length > 0) return true;
    return Boolean(user?.roles?.includes('LEAGUE_ADMIN'))
        && ['teams', 'assignments', 'draft', 'draft-skate', 'how-to', 'rules', 'livescore', 'gamemgmt', '/admin/schedule', '/coordinator'].includes(tool);
}

export function scopedUser(user, memberships, seasonId) {
    if (!user) return null;
    const membership = memberships.find(m => m.seasonId === seasonId && m.status === 'active');
    const roles = [...new Set(['USER', ...(user.roles?.includes('ADMIN') || user.role === 'ADMIN' ? ['ADMIN'] : []), ...(membership?.roles || [])])];
    if (roles.includes('REF')) roles.push('REFEREE');
    return { ...user, roles, role: roles.includes('ADMIN') ? 'ADMIN' : 'USER', teamId: membership?.teamIds?.[0] || null };
}
