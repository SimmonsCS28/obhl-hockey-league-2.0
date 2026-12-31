/** What people can be in a league, in the order the edit window lists them. */
export const LEAGUE_ROLES = [
    ['LEAGUE_ADMIN', 'League admin (commissioner)'],
    ['SCOREKEEPER', 'Scorekeeper'],
    ['REF', 'Referee'],
    ['GOALIE', 'Goalie'],
    ['SCOREKEEPER_COORDINATOR', 'Scorekeeper coordinator'],
    ['REF_COORDINATOR', 'Referee coordinator'],
    ['GOALIE_COORDINATOR', 'Goalie coordinator']
];

const NAMES = { ...Object.fromEntries(LEAGUE_ROLES), LEAGUE_ADMIN: 'Commissioner', ADMIN: 'Admin', USER: 'User', GM: 'GM' };
/** A role in as few words as the list and its filter have room for. */
export const roleName = (code) => NAMES[code] || code;

/** Every role the filter can find. GM is there because the server says who is one now. */
export const FILTER_ROLES = ['ADMIN', 'USER', 'GM', ...LEAGUE_ROLES.map(([code]) => code)];

/**
 * What the Roles column shows: site-wide roles, then each league role with its leagues. Accounts from
 * before leagues had their own roles may hold one site-wide as well, so that is left out when it repeats.
 */
export function roleBadges({ role, roles, leagueRoles }) {
    const held = roles?.length > 0 ? roles : [role].filter(Boolean);
    const inLeagues = LEAGUE_ROLES.map(([code]) => code).filter(code => leagueRoles?.[code]?.length > 0);
    return [
        ...held.filter(code => !inLeagues.includes(code)).map(code => ({ code, text: roleName(code) })),
        ...inLeagues.map(code => ({ code, text: `${roleName(code)} · ${leagueRoles[code].join(', ')}` }))
    ];
}

/** Whether an account belongs in the list with these filters. 'all' means the filter is not used. */
export function matchesFilters(user, { role = 'all', status = 'all', password = 'all', search = '' }) {
    if (role !== 'all' && !roleBadges(user).some(badge => badge.code === role)) return false;
    if (status !== 'all' && !!user.isActive !== (status === 'active')) return false;
    if (password !== 'all' && !!user.mustChangePassword !== (password === 'required')) return false;
    // Every word must appear somewhere, so "Robert Smith" still finds an account saved as
    // "Bob Smith" whose login is robertsmith@...
    const text = [user.firstName, user.lastName, user.username, user.email].filter(Boolean).join(' ').toLowerCase();
    return search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}
