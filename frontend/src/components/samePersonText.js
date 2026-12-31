/** The words on a "Same person?" card. Kept apart from the card so they can be tested. */

const STAFF = {
    GOALIE: 'goalie',
    REF: 'referee',
    SCOREKEEPER: 'scorekeeper',
    GOALIE_COORDINATOR: 'goalie coordinator',
    REF_COORDINATOR: 'referee coordinator',
    SCOREKEEPER_COORDINATOR: 'scorekeeper coordinator',
    LEAGUE_ADMIN: 'commissioner'
};

const count = (n, one, many = `${one}s`) => (n > 0 ? `${n} ${n === 1 ? one : many}` : null);

const day = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/** Sign-ins have only been written down since 2026, so a missing one does not mean never. */
export const signInLine = (side) => {
    if (!side.hasAccount) return 'No account';
    return side.lastSignIn ? `Last signed in ${day(side.lastSignIn)}` : 'Has an account, no sign-in on record';
};

export const statLine = (side) => [
    count(side.goals, 'goal'),
    count(side.assists, 'assist'),
    side.inNet > 0 && `${count(side.inNet, 'game')} in net`,
    side.refereed > 0 && `${count(side.refereed, 'game')} refereed`,
    side.scorekept > 0 && `${count(side.scorekept, 'game')} scorekept`
].filter(Boolean).join(', ');

export const staffLine = (side) => side.staffRoles.map(role => STAFF[role] || role.toLowerCase()).join(', ');

/** What joining does to how they sign in, which is the part somebody would notice. */
export function afterJoin(kept, other) {
    const signIn = kept.hasAccount
        ? `They keep signing in with ${kept.email}.${other.hasAccount ? ' The other account is switched off.' : ''}`
        : other.hasAccount ? `Their account changes to ${kept.email}.`
            : `They will be known as ${kept.email}.`;
    return `${signIn} Every season, game and stat moves to one record, and the site will still know them by ${other.email}.`;
}
