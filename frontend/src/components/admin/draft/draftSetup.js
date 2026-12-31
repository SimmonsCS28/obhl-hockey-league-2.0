/**
 * The draft setup wizard's rules, with no React in them.
 *
 * A setup is one plain object. It is saved inside the draft while setup is going on, and
 * toBoard() turns it into the board's own saved format at the end.
 */
import { TEAM_COLOR_NAMES } from './draftLayout.js';

export const STEPS = [
    { id: 'season', label: 'League and season' },
    { id: 'teams', label: 'Teams' },
    { id: 'registration', label: 'Registration' },
    { id: 'review', label: 'Check players' },
    { id: 'gms', label: 'GMs' },
    { id: 'buddies', label: 'Buddies' },
    { id: 'finish', label: 'Create the board' }
];

export const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/**
 * What the registration file pickers offer. Phones filter by file type, not by name, and a
 * downloaded CSV is often filed as one of these other types, which hid it on Android. The server
 * tells CSV from Excel by what is inside, so a wider list here lets nothing wrong through.
 */
export const REGISTRATION_FILE_TYPES = [
    '.csv', '.xlsx',
    'text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
].join(',');

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 14;
/** A GM with no team picked yet. They get one at random when the board is made. */
export const ANY_TEAM = 0;

const team = (id) => ({
    id,
    name: `Team ${id}`,
    color: TEAM_COLOR_NAMES[(id - 1) % TEAM_COLOR_NAMES.length]
});

export function newSetup({ league, season, teamCount }) {
    return {
        league,
        season,
        teams: Array.from({ length: teamCount }, (_, i) => team(i + 1)),
        fileName: '',
        people: [],
        gms: {},             // person key -> team id, or ANY_TEAM
        gmList: [],          // everybody who has been on the GM page, in the order they got there
        gmsFilledIn: false,
        aside: [],           // added by hand as a GM and then removed: not in the draft, one press to put back
        buddyAnswers: {}
    };
}

/** The season's name, with the league in front when the name does not say it already. */
export const draftTitle = ({ league, season }) => (
    season.name.toLowerCase().includes(league.name.toLowerCase()) ? season.name : `${league.name}, ${season.name}`
);

export function withTeamCount(setup, count) {
    const n = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, count));
    return {
        ...setup,
        teams: Array.from({ length: n }, (_, i) => setup.teams[i] || team(i + 1)),
        gms: Object.fromEntries(Object.entries(setup.gms).map(([key, id]) => [key, id > n ? ANY_TEAM : id]))
    };
}

/** What gets saved while setup is under way. `isLive: false` is what says it is not a board yet. */
export const toSetupPayload = (setup) => ({
    seasonId: setup.season.id,
    seasonName: setup.season.name,
    teamCount: setup.teams.length,
    isLive: false,
    playerPool: [],
    teams: [],
    setup
});

// ---------------------------------------------------------------- people

export const fullName = (p) => `${p.firstName} ${p.lastName}`.trim();
export const byName = (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "a", "a and b", "a, b and c" */
export const listOf = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
/** What tells two people apart at a glance. */
export const aboutPerson = (p) => [p.position, p.rating && `rated ${p.rating}`, p.isRef && 'referee'].filter(Boolean).join(' · ');

export const plain = (text) => String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Turns the server's rows into people. `before` is who was there already: a newer download of
 * the same league keeps every answer given so far, and anyone added by hand stays.
 */
export function importPeople(rows, before = []) {
    const seen = new Set();
    const known = new Map(before.filter(p => p.email).map(p => [p.email, p]));
    const people = rows.map((row, i) => {
        const fresh = {
            key: row.email && !seen.has(row.email) ? row.email : `row-${i + 1}`,
            firstName: row.firstName,
            lastName: row.lastName,
            email: row.email || '',
            position: row.position,
            rating: row.skillRating > 0 ? row.skillRating : null,
            unrated: !(row.skillRating > 0),   // nothing on file. Stays true once somebody fills it in
            level: row.selfRating || '',
            age: row.age ?? null,          // from a birth date in the file, when it has one
            isRookie: row.status === 'Rookie',
            askNew: !!row.newUnanswered && !row.ratingFoundInDb,
            goalie: !!row.onGoalieList || row.position === 'Goalie',
            isRef: !!row.isRef,
            refByRole: !!row.isRef,            // what their roles said, so a change by hand can be told apart
            isGm: !!row.isGm,
            buddyPick: row.buddyPick || '',
            match: row.potentialMatchFound
                ? { id: row.potentialMatchId, email: row.potentialMatchEmail, rating: row.potentialMatchSkill, isRef: !!row.potentialMatchIsRef }
                : null,
            samePerson: null
        };
        const old = fresh.key === row.email ? known.get(row.email) : null;
        seen.add(row.email);
        // A rating from the draft skate stays on top of whatever the file brings.
        const ratings = old?.beforeSkate
            ? { rating: old.rating, unrated: !old.rating, beforeSkate: { rating: fresh.rating, unrated: fresh.unrated } }
            : { rating: fresh.rating || old?.rating };
        return old
            ? {
                ...fresh, key: old.key, position: old.position, ...ratings,
                isRookie: old.isRookie, askNew: old.askNew, samePerson: old.samePerson,
                isRef: old.isRef === old.refByRole ? fresh.isRef : old.isRef
            }
            : fresh;
    });
    const emails = new Set(people.map(p => p.email));
    return [...people, ...before.filter(p => p.addedByHand && !emails.has(p.email))];
}

/** A different set of people. Nobody who left can still be a GM. */
export function withPeople(setup, people) {
    const here = new Set(people.map(p => p.key));
    return { ...setup, people, gms: Object.fromEntries(Object.entries(setup.gms).filter(([key]) => here.has(key))) };
}

export function withFile(setup, rows, fileName) {
    const next = withPeople(setup, importPeople(rows, setup.people));
    const emails = new Set(next.people.map(p => p.email));
    return { ...next, fileName, keepGoalies: false, aside: (setup.aside || []).filter(p => !emails.has(p.email)) };
}

/** The people from the file, without the ones a commissioner added on the GM page. */
export const signedUp = (people) => people.filter(p => !p.addedByHand);

/** Who a newer file added, and who is not in it any more. */
export function fileChange(before, after) {
    const missing = (from, to) => {
        const keys = new Set(signedUp(to).map(p => p.key));
        return signedUp(from).filter(p => !keys.has(p.key)).length;
    };
    return { added: missing(after, before), gone: missing(before, after) };
}

/** What was read from the file, a line at a time, so a wrong file is easy to spot. */
export function fileSummary(everyone) {
    const people = signedUp(everyone);
    const { matches, unrated } = findProblems(people);
    const n = (test) => people.filter(test).length;
    const is = (many, one, rest) => many > 0 && `${many} ${many === 1 ? one : rest}`;
    const returning = n(p => !p.isRookie && !p.askNew);
    const rated = n(p => p.rating);
    const refs = n(p => p.isRef);
    const waiting = [
        is(unrated.length, 'doesn’t yet', 'don’t yet'),
        matches.length > 0 && `${matches.length} may have played here under another email`
    ].filter(Boolean);
    return [
        `${listOf([is(returning, 'is returning', 'are returning'), is(n(p => p.isRookie), 'is new', 'are new'), is(n(p => p.askNew), 'didn’t say', 'didn’t say')].filter(Boolean))}.`,
        `${listOf([count(n(p => p.position === 'Forward'), 'forward'), `${n(p => p.position === 'Defense')} defense`, n(p => p.goalie) > 0 && count(n(p => p.goalie), 'goalie')].filter(Boolean))}.`,
        `${rated} already ${rated === 1 ? 'has' : 'have'} a rating.${waiting.length ? ` ${listOf(waiting)}.` : ''}`,
        refs ? `${refs} ${refs === 1 ? 'is a referee' : 'referee'} in this league.` : 'Nobody here has the referee role in this league.'
    ];
}

/**
 * People in a newer file who are not in the draft yet, ready for the pool. `sameName` marks one
 * who may already be in the draft under another email.
 */
export function findLate(rows, inDraft) {
    const emails = new Set(inDraft.map(p => (p.email || '').toLowerCase()));
    const names = new Set(inDraft.map(p => plain(fullName(p))));
    return importPeople(rows)
        .filter(p => p.email && !p.goalie && !emails.has(p.email) && !p.key.startsWith('row-'))
        .map(p => ({ sameName: names.has(plain(fullName(p))), player: { ...boardPlayer(p), buddyPick: splitPick(p.buddyPick).join(', ') } }));
}

/** Somebody the site knows who is not in the file. The site stores positions as F and D. */
export const personFromSite = (row) => ({
    key: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    position: /^d/i.test(row.position || '') ? 'Defense' : 'Forward',
    rating: row.skillRating > 0 ? row.skillRating : null,
    unrated: !(row.skillRating > 0),
    level: '',
    isRookie: false,
    askNew: false,
    goalie: false,
    isRef: !!row.isRef,
    isGm: false,
    buddyPick: '',
    match: null,
    samePerson: null,
    addedByHand: true
});

const groupsOf = (people, by) => {
    const groups = new Map();
    people.forEach(p => {
        const id = by(p);
        if (id) groups.set(id, [...(groups.get(id) || []), p]);
    });
    return [...groups.values()].filter(g => g.length > 1);
};

/** Everything about the sign-ups that a person should look at. */
export function findProblems(people) {
    const undecided = (p) => p.match && p.samePerson === null;
    return {
        noEmail: people.filter(p => !p.email),
        sameEmail: groupsOf(people, p => p.email),
        matches: people.filter(undecided),
        unanswered: people.filter(p => p.askNew && !p.samePerson),
        goalies: people.filter(p => p.goalie),
        sameName: groupsOf(people, p => plain(fullName(p))),
        unrated: people.filter(p => !p.rating && !undecided(p)),
        /** Everyone the rating list shows: `unrated`, plus the ones rated by hand since. */
        toRate: people.filter(p => (p.unrated || !p.rating) && !undecided(p))
    };
}

/**
 * "They are the same person" takes the old rating and referee role. Changing the answer gives them
 * back. A rating from the draft skate is newer than the old one, so that one stays.
 */
export const answerMatch = (person, same) => {
    const rating = same && person.match.rating > 0 ? person.match.rating : null;
    const onFile = { rating, unrated: !rating };
    return {
        ...person,
        samePerson: same,
        ...(person.beforeSkate ? { beforeSkate: onFile } : onFile),
        isRef: person.match.isRef ? same : person.isRef
    };
};

/** Gives somebody their rating from the draft skate. Null takes it away and brings back what they had before. */
export function withSkateRating(person, rating) {
    const { beforeSkate, ...rest } = person;
    if (!rating) return beforeSkate ? { ...rest, ...beforeSkate } : person;
    return { ...rest, rating, unrated: false, beforeSkate: beforeSkate || { rating: person.rating, unrated: person.unrated } };
}

/** The sign-up of somebody the site knows, even if they used a different email this time. */
export function findSignUp(row, people) {
    const byEmail = people.find(p => p.email === row.email || (p.samePerson && p.match.email === row.email));
    if (byEmail) return byEmail;
    const byName = findBuddy(fullName(row), people);
    return byName.kind === 'match' ? byName.options[0] : null;
}

// ---------------------------------------------------------------- GMs

/** Everybody on the GM page. Somebody who was removed keeps their row, so a wrong press is one press to undo. */
export function gmRows({ people, gms, gmList = [], aside = [] }) {
    const known = new Map([...aside, ...people].map(p => [p.key, p]));
    return [...new Set([...gmList, ...Object.keys(gms)])]
        .filter(key => known.has(key))
        .map(key => ({ person: known.get(key), isGm: key in gms }));
}

export function makeGm(setup, person) {
    const { people, gms, gmList = [], aside = [] } = setup;
    return {
        ...setup,
        people: people.some(p => p.key === person.key) ? people : [...people, person],
        aside: aside.filter(p => p.key !== person.key),
        gms: { ...gms, [person.key]: gms[person.key] ?? ANY_TEAM },
        gmList: [...new Set([...gmList, person.key])]
    };
}

/** Back to being a player. Somebody who never signed up was only here to be a GM, so they leave the draft. */
export function removeGm(setup, person) {
    const gmList = gmRows(setup).map(row => row.person.key);
    const people = person.addedByHand ? setup.people.filter(p => p.key !== person.key) : setup.people;
    const gms = { ...setup.gms };
    delete gms[person.key];
    return { ...setup, people, gms, gmList, aside: person.addedByHand ? [...(setup.aside || []), person] : setup.aside };
}

/** Last season's GMs who signed up again, and anybody the file itself marks as one. */
export const startGms = (setup, last) => [
    ...last.map(row => findSignUp(row, setup.people)).filter(Boolean).sort(byName), ...setup.people.filter(p => p.isGm)
].reduce((all, person) => makeGm(all, person), { ...setup, gmsFilledIn: true });

/** Picking a team somebody has swaps the two, so no team is ever given out twice. */
export const seatGm = (setup, key, id) => ({
    ...setup,
    gms: Object.fromEntries(Object.entries(setup.gms)
        .map(([other, had]) => [other, other === key ? id : id && had === id ? setup.gms[key] : had]))
});

// ---------------------------------------------------------------- buddies

const NICKNAMES = [
    'abigail abby', 'alexander alexandra alex al', 'allen alan al', 'amanda mandy', 'andrew andy drew', 'anthony tony',
    'benjamin ben', 'bradley brad', 'cameron cam', 'catherine katherine kathryn cathy kathy kate katie', 'charles charlie chuck',
    'christopher christian christine christina chris', 'cynthia cindy', 'daniel danielle dan danny', 'david dave',
    'deborah deb debbie', 'donald don', 'douglas doug', 'edward ed eddie', 'elizabeth liz beth', 'frederick fred',
    'gabriel gabe', 'gerald jerry', 'gregory greg', 'jacob jake', 'james jim jimmy jamie', 'jeffrey geoffrey jeff geoff',
    'jennifer jen jenny', 'jessica jess', 'john johnny jack jonathan jon', 'joseph joe joey', 'joshua josh', 'kenneth ken kenny',
    'kimberly kim', 'lawrence larry', 'margaret maggie meg', 'matthew matt', 'maxwell max', 'michael mike mikey mick',
    'nathaniel nathan nate', 'nicholas nick', 'patrick patricia pat', 'peter pete', 'philip phillip phil', 'raymond ray',
    'rebecca becky becca', 'richard rich rick dick', 'robert rob bob bobby robbie', 'ronald ron', 'russell russ',
    'samuel samantha sam', 'stephen steven stephanie steve', 'susan sue', 'theodore ted theo', 'thomas tom tommy', 'timothy tim',
    'victoria vicky tori', 'vincent vince vinny', 'william will bill billy', 'zachary zach zack'
].map(line => new Set(line.split(' ')));

/** Edit distance, given up on once it passes 2. */
function distance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) {
            next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        row = next;
    }
    return Math.min(row[b.length], 3);
}

const nearly = (a, b) => a === b || distance(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0);

const sameFirst = (a, b) => nearly(a, b)
    || NICKNAMES.some(names => names.has(a) && names.has(b))
    || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

/**
 * The names in one buddy answer. People write "A, B", "A and B", "A. B" and "A (or B)", so
 * anything that is not a letter ends a name. The exceptions are the marks names have inside
 * them: "J.T.", "St. John", "O'Brien" and "Lee-Fox".
 */
export function splitPick(text) {
    if (/^\W*(n\/?a|none|no|nobody|no one|nope|any|anyone|tbd)?\W*$/i.test(text || '')) return [];
    return text.normalize('NFC')
        .replace(/\b(\p{L}|jr|sr|st)\./giu, '$1')
        .split(/[^\p{L}\s'’-]+|\n|\s-+\s|\band\b|\bor\b/iu)
        .map(name => name.replace(/^[\s'’-]+|[\s'’-]+$/g, '').replace(/\s+/g, ' '))
        .filter(name => plain(name).length > 1);
}

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
/** The words of a name, without a "Jr" or "II" that only one of the two places may have. */
const wordsOf = (name) => plain(name).split(' ').filter((word, i) => i === 0 || !SUFFIXES.has(word));

/**
 * Who a typed name means. `match` is certain. `guess` is one likely person, and `several` is a
 * choice between a few; both wait for somebody to say so. `none` is nobody in the file.
 */
export function findBuddy(name, people, self) {
    const wanted = plain(name);
    const others = people.filter(p => p !== self);
    const exact = others.filter(p => plain(fullName(p)) === wanted);
    if (exact.length) return { kind: exact.length === 1 ? 'match' : 'several', options: exact };
    if (self && plain(fullName(self)) === wanted) return { kind: 'self', options: [] };

    const [first, ...rest] = wordsOf(name);
    const last = rest.join('');
    const likely = others.filter(p => {
        const f = plain(p.firstName).split(' ')[0];
        const l = wordsOf(p.lastName).join('');
        if (!last) return first.length >= 3 && (first === l || first === f || NICKNAMES.some(n => n.has(first) && n.has(f)));
        if (last.length === 1) return sameFirst(first, f) && l.startsWith(last);
        return sameFirst(first, f) && (nearly(last, l) || nearly(rest.at(-1), l));   // the second one skips a middle name
    });
    return { kind: likely.length === 0 ? 'none' : likely.length === 1 ? 'guess' : 'several', options: likely };
}

// Never a word that is also somebody's name, like May or Will.
const FILLER = new Set(('if he she they him her his we us our my me im you to the a in on at for with is are be play plays playing '
    + 'league team please would like want wants both either also friend maybe').split(' '));
const REMARK = /^(if|he|she|they|but|because)\b/i;

/**
 * The names in a person's buddy answer, read against who signed up. That is what tells two
 * names with nothing between them from one long name, and a name from a remark about it.
 */
function namesAsked(person, people) {
    const found = (name) => findBuddy(name, people, person).kind;
    const read = (text) => {
        if (found(text) === 'match') return [text];
        const words = text.split(' ');
        for (let i = 2; i <= words.length - 2; i++) {
            const rest = read(words.slice(i).join(' '));
            const name = words.slice(0, i).join(' ');
            if (rest.length && [name, ...rest].every(n => found(n) !== 'none')) return [name, ...rest];
        }
        if (found(text) !== 'none') return [text];
        const name = words.filter(w => !FILLER.has(plain(w))).join(' ');
        return name && (!REMARK.test(text) || found(name) !== 'none') ? [name] : [];
    };
    const pieces = splitPick(person.buddyPick);
    const names = pieces.flatMap(read);
    if (pieces.length && !names.length) return [person.buddyPick.trim()];   // unreadable, so a person gets to see it
    return names.filter((name, i) => names.findIndex(n => plain(n) === plain(name)) === i);
}

const answerKey = (person, name) => `${person.key}|${plain(name)}`;
export const NOBODY = 'nobody';

/** Every buddy request, one row per name, with the answer given or the certain match filled in. */
export function buddyRequests(setup) {
    const byKey = new Map(setup.people.map(p => [p.key, p]));
    return setup.people.flatMap(person => namesAsked(person, setup.people).map(name => {
        const id = answerKey(person, name);
        const found = findBuddy(name, setup.people, person);
        const answer = setup.buddyAnswers[id];
        const buddy = answer
            ? byKey.get(answer) || null
            : found.kind === 'match' ? found.options[0] : null;
        return { id, person, name, ...found, answered: !!answer, buddy };
    })).filter(r => r.kind !== 'self');
}

export function summarizeBuddies(requests) {
    const asked = new Set(requests.filter(r => r.buddy).map(r => `${r.person.key}|${r.buddy.key}`));
    const twoWay = [...asked].filter(pair => {
        const [a, b] = pair.split('|');
        return asked.has(`${b}|${a}`);
    }).length / 2;
    return {
        twoWay,
        oneWay: asked.size - twoWay * 2,
        toConfirm: requests.filter(r => !r.answered && (r.kind === 'guess' || r.kind === 'several')),
        notFound: requests.filter(r => !r.buddy && (r.kind === 'none' || r.answered))
    };
}

// ---------------------------------------------------------------- moving on

/** The two lists on the buddy page, each with its own count, so a number always matches the list it is about. */
export function openBuddies(requests) {
    const open = (kind) => requests.filter(r => r.kind === kind && !r.answered).length;
    const guesses = open('guess');
    const several = open('several');
    return { guesses, several, text: [guesses && `${guesses} to confirm`, several && `${several} to choose`].filter(Boolean).join(', ') };
}

/**
 * Where one step stands. `ok` is whether it can be left, `say` is the line beside Next, and
 * `note` is the line under its name in the list of steps. `requests` saves working out the
 * buddy requests again when the caller has them.
 */
export function standing(setup, stepId, requests) {
    const yes = (say, note = '') => ({ ok: true, say, note });
    const no = (say, note) => ({ ok: false, say, note });
    if (stepId === 'season') return setup ? yes(`${setup.season.name} is ready to draft`, setup.season.name) : no('Pick a season', 'Not picked yet');

    const { people, teams, gms } = setup;
    if (stepId === 'teams') {
        const note = count(teams.length, 'team');
        return teams.some(t => !t.name.trim()) ? no('Every team needs a name', note) : yes(note, note);
    }
    if (stepId === 'registration') {
        const read = signedUp(people);
        if (!read.length) return no('Add the registration file', 'No file yet');
        if (read.every(p => p.goalie)) return no('That’s the goalie list', 'Goalie list');
        if (setup.skate?.answer === null) return no('Import the draft skate ratings, or skip them', 'Skate ratings?');
        if (setup.skate?.answer === 'review') return no('Finalize the draft skate ratings', 'Skate ratings not final');
        return yes(`${count(read.length, 'player')} read`, count(read.length, 'player'));
    }
    if (stepId === 'review') {
        const { noEmail, sameEmail, matches, unrated } = findProblems(people);
        const emails = noEmail.length + sameEmail.length;
        const open = emails + matches.length;
        const note = `${count(open, 'question')} open`;
        if (emails && !matches.length) return no(`Fix ${count(emails, 'email')} first`, note);
        if (emails) return no(`Settle ${count(open, 'question')} first`, note);
        if (open) return no(`Settle ${count(open, 'question')}: ${open === 1 ? 'is it the same person?' : 'are they the same people?'}`, note);
        return unrated.length ? yes(`Ready. ${count(unrated.length, 'rating')} can wait`, `${unrated.length} without a rating`) : yes('Everyone is rated', 'All rated');
    }
    if (stepId === 'gms') {
        const chosen = Object.values(gms);
        const seats = chosen.filter(Boolean);
        const extra = chosen.length - teams.length;
        const note = `${chosen.length} of ${teams.length} chosen`;
        if (extra > 0) return no(`${count(extra, 'GM')} too many`, note);
        if (extra < 0) return no(`Pick ${count(-extra, 'more GM')}`, note);
        if (new Set(seats).size < seats.length) return no('Two GMs have the same team', note);
        return yes(`${chosen.length} GMs for ${teams.length} teams`, note);
    }
    if (stepId === 'buddies') {
        const all = requests || buddyRequests(setup);
        const { text } = openBuddies(all);
        if (!all.length) return yes('Nobody asked for a buddy', 'Nobody asked');
        return text ? yes('Ready. Open names can wait', text) : yes('Every name is settled', 'All settled');
    }
    return yes('Ready to create the board');
}

/** The first step with something in the way, so the board is never made from a half-done setup. */
export const firstBlocked = (setup) => STEPS.find(s => s.id !== 'buddies' && !standing(setup, s.id).ok) || null;

function seatGms(setup, random) {
    const seats = Object.fromEntries(Object.entries(setup.gms).filter(([, id]) => id));
    const taken = new Set(Object.values(seats));
    const free = setup.teams.map(t => t.id).filter(id => !taken.has(id));
    Object.entries(setup.gms).filter(([, id]) => !id).forEach(([key]) => {
        const [id] = free.splice(Math.floor(random() * free.length), 1);
        if (id) seats[key] = id;
    });
    return seats;
}

/** Gives every GM without a team one of the teams nobody has. */
export const drawTeams = (setup, random = Math.random) => ({ ...setup, gms: { ...setup.gms, ...seatGms(setup, random) } });

const boardPlayer = (p) => ({
    firstName: p.firstName,
    lastName: p.lastName,
    email: p.email,
    position: p.position,
    skillRating: p.rating || 0,
    isVeteran: !p.isRookie,
    status: p.isRookie ? 'Rookie' : 'Veteran',
    isRef: p.isRef,
    isGm: false,
    buddyPick: '',
    dbId: p.samePerson ? p.match.id : null,
    samePersonEmail: p.samePerson ? p.match.email : null
});

/**
 * The finished board, in the same shape a saved draft has.
 *
 * Buddy answers are written back as full names because that is what the board looks people up
 * by. A name two people share cannot be looked up, so it is marked and left for a person.
 */
export function toBoard(setup, random = Math.random) {
    const seats = seatGms(setup, random);
    const shared = new Set(findProblems(setup.people).sameName.flat().map(p => p.key));
    const asked = new Map();
    buddyRequests(setup).forEach(r => {
        const who = r.buddy ? [r.buddy] : r.options;
        const text = who.length && who.every(p => shared.has(p.key)) ? `${r.name} (name shared by two players)`
            : r.buddy ? fullName(r.buddy) : r.name;
        asked.set(r.person.key, [...(asked.get(r.person.key) || []), text]);
    });
    const player = (p) => ({
        ...boardPlayer(p), isGm: p.key in setup.gms, buddyPick: (asked.get(p.key) || []).join(', ')
    });
    return {
        seasonId: setup.season.id,
        seasonName: setup.season.name,
        teamCount: setup.teams.length,
        isLive: true,
        playerPool: setup.people.filter(p => !seats[p.key]).map(player),
        teams: setup.teams.map(t => ({
            ...t,
            players: setup.people.filter(p => seats[p.key] === t.id).map(player)
        }))
    };
}
