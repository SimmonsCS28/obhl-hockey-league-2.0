export const leaguePriority = ['B', 'C', 'D', 'D2'];

export function assignedLeagueCodes(memberships) {
    return leaguePriority.filter(code => memberships.some(m => m.leagueCode === code && m.status === 'active'));
}

export function seasonForLeague(seasons, code, current, memberships) {
    const choices = seasons.filter(s => s.type !== 'TOURNAMENT' && (s.leagueCode || 'C') === code);
    return choices.find(s => current?.sessionId != null && s.sessionId === current.sessionId)
        || preferredSeason(choices, memberships);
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
export function scopedUser(user, memberships, seasonId) {
    if (!user) return null;
    const membership = memberships.find(m => m.seasonId === seasonId && m.status === 'active');
    const roles = [...new Set(['USER', ...(user.roles?.includes('ADMIN') || user.role === 'ADMIN' ? ['ADMIN'] : []), ...(membership?.roles || [])])];
    if (roles.includes('REF')) roles.push('REFEREE');
    return { ...user, roles, role: roles.includes('ADMIN') ? 'ADMIN' : 'USER', teamId: membership?.teamIds?.[0] || null };
}
