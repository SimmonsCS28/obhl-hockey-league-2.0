/**
 * The draft skate's rules, with no React in them: how the new players are listed, and how their
 * ratings get into the draft setup wizard.
 */
import { byName, fullName, plain, withSkateRating } from './draftSetup.js';
import { TEAM_COLOR_NAMES } from './draftLayout.js';

/** "White 12" */
export const jerseyName = (r) => [r.jerseyColor, r.jerseyNumber].filter(Boolean).join(' ');

/** "age 34", or nothing when the registration file had no birth date for them. */
export const ageOf = (r) => (r.age > 0 ? `age ${r.age}` : '');

/** One colour at a time, lowest number first. Anybody without a jersey yet comes last. */
export function byJersey(a, b) {
    const color = (r) => (r.jerseyColor ? TEAM_COLOR_NAMES.indexOf(r.jerseyColor) : TEAM_COLOR_NAMES.length);
    const number = (r) => (r.jerseyNumber ? Number(r.jerseyNumber) : 1000);
    return color(a) - color(b) || number(a) - number(b) || byName(a, b);
}

/** What the server said, with the edits it has not confirmed yet on top. */
export const withPending = (rookies, pending) => rookies.map(r => (pending[r.id] ? { ...r, ...pending[r.id] } : r));

export const here = (rookies) => rookies.filter(r => !r.absent);

/** Rookie id -> the others in the very same jersey, who nobody could tell apart on the ice. */
export function sharedJerseys(rookies) {
    const wearing = here(rookies).filter(r => r.jerseyColor && r.jerseyNumber);
    return Object.fromEntries(wearing
        .map(r => [r.id, wearing.filter(o => o !== r && jerseyName(o) === jerseyName(r))])
        .filter(([, others]) => others.length));
}

/** The line that says whether everything has reached the server. */
export function savedSay(pending, error) {
    if (!Object.keys(pending).length) return 'All changes saved';
    return error ? 'Not saved yet. Trying again…' : 'Saving…';
}

/** Without a status it never reached the server, and the browser's own words for that help nobody. */
export const whyNot = (error) => (error.status ? error.message : 'Check your connection and try again.');

// ---------------------------------------------------------------- into the draft

/**
 * Who each rookie is among the people who signed up. An email and a name together settle it first,
 * because a family can share one email. A name alone only counts for somebody new, or for somebody a
 * GM added at the skate: they have no email, and often signed up as returning. Their being on the
 * ice is what makes them new, so their skate rating is used. Two people with that name are left out.
 */
function pairUp(rookies, people) {
    const pairs = new Map();
    const taken = new Set();
    const sameEmail = (r, p) => !!r.email && r.email === p.email;
    const sameName = (r, p) => plain(fullName(r)) === plain(fullName(p));
    [
        (r, p) => sameEmail(r, p) && sameName(r, p),
        sameEmail,
        (r, p) => (p.isRookie || !!r.addedBy) && sameName(r, p)
    ].forEach(same => rookies.filter(r => !pairs.has(r.id)).forEach(r => {
        const found = people.filter(p => !taken.has(p.key) && same(r, p));
        if (found.length !== 1) return;
        pairs.set(r.id, found[0]);
        taken.add(found[0].key);
    }));
    return pairs;
}

/** Everybody from the skate with who they are in this draft, or null, and the rating they would get. */
export function skateRows(skate, setup) {
    const pairs = pairUp(skate.rookies, setup.people);
    const changed = setup.skate?.ratings || {};
    return [...skate.rookies].sort(byName).map(rookie => ({
        rookie,
        person: pairs.get(rookie.id) || null,
        rating: rookie.id in changed ? changed[rookie.id] : rookie.average
    }));
}

/**
 * Puts the question in the setup when there are ratings to ask about. `setup.skate` only holds the
 * answer and the ratings that were changed. No jersey ever goes into a draft.
 */
export function noteSkate(setup, skate) {
    if (!skate?.rookies.some(r => r.average)) return setup.skate && setup.skate.answer !== 'final' ? { ...setup, skate: null } : setup;
    return setup.skate?.id === skate.id ? setup : { ...setup, skate: { id: skate.id, answer: null, ratings: {} } };
}

/** Opens the list to look over. Somebody who has their skate rating shows the one they have now. */
export function reviewSkate(setup, skate) {
    const now = skateRows(skate, setup).filter(r => r.person?.beforeSkate).map(r => [r.rookie.id, r.person.rating]);
    return { ...setup, skate: { ...setup.skate, answer: 'review', ratings: { ...setup.skate.ratings, ...Object.fromEntries(now) } } };
}

export const changeSkateRating = (setup, rookieId, rating) => ({
    ...setup, skate: { ...setup.skate, ratings: { ...setup.skate.ratings, [rookieId]: rating } }
});

export function finalizeSkate(setup, skate) {
    const ratings = new Map(skateRows(skate, setup).filter(r => r.person).map(r => [r.person.key, r.rating]));
    return {
        ...setup,
        people: setup.people.map(p => (ratings.has(p.key) ? withSkateRating(p, ratings.get(p.key)) : p)),
        skate: { ...setup.skate, answer: 'final' }
    };
}

/** Whoever had a skate rating gets back what they had before it. */
export const skipSkate = (setup) => ({
    ...setup, people: setup.people.map(p => withSkateRating(p, null)), skate: { ...setup.skate, answer: 'skip' }
});

/** A newer file can bring in somebody who was at the skate. Then the ratings need another look. */
export function recheckSkate(setup, skate) {
    if (!skate || setup.skate?.answer !== 'final') return setup;
    return skateRows(skate, setup).some(r => r.person && r.rating && !r.person.beforeSkate) ? reviewSkate(setup, skate) : setup;
}
