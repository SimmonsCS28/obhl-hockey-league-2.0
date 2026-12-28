import { useEffect, useMemo, useState } from 'react';

import leagueDraftApi from '../../../services/leagueDraftApi';
import SectionTip from '../../common/SectionTip';
import { TEAM_COLORS } from './draftLayout';
import {
    ANY_TEAM, NOBODY, STEPS, aboutPerson, answerMatch, byName, count, drawTeams, findProblems, findSignUp, fullName, gmRows, listOf, makeGm,
    openBuddies, personFromSite, removeGm, seatGm, startGms, summarizeBuddies, withPeople
} from './draftSetup';
import { Answer, CountedHeading, Icon, Jersey, Notice, PersonName, Search } from './DraftSetupParts';

// The help behind the ⓘs. At most five lines, 14 words each.
const DRAW_TIP = {
    title: 'What “Draw teams now” does',
    lines: [
        'Runs the random draw right away, so you see who got which team.',
        'GMs you already gave a team keep it.',
        'You can still change any of them after.',
        'If you skip it, the draw happens when you create the board.'
    ]
};
const BUDDY_TIP = {
    title: 'How to match the names',
    lines: [
        'Left: the name exactly as the player typed it.',
        'Right: someone who signed up, by the name they registered with.',
        'Yes links the two as buddies.',
        'No links nobody. You can then pick the right person if you know.',
        'You can change any answer until you create the board.'
    ]
};

const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const FIRST_FEW = 12;
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five'];
const inWords = (n) => NUMBER_WORDS[n] || n;
const has = (p, text) => fullName(p).toLowerCase().includes(text.trim().toLowerCase());
const stepNumber = (id) => STEPS.findIndex(s => s.id === id) + 1;
/** A cleared rating goes back on the list of people to rate. */
const rated = (rating) => ({ rating, ...(rating ? {} : { unrated: true }) });

// ---------------------------------------------------------------- 4. check players

/** One to ten, side by side. Arrow keys move along it, and picking the same number again clears it. */
function RatingStrip({ person, onChange }) {
    return (
        <div className={`obi-setup-strip ${person.rating ? 'is-rated' : ''}`} role="radiogroup" aria-label={`Rating for ${fullName(person)}, 1 to 10`}>
            {RATINGS.map(n => (
                <label key={n} className={person.rating === n ? 'is-on' : ''}>
                    <input
                        type="radio"
                        name={`rating-${person.key}`}
                        value={n}
                        checked={person.rating === n}
                        onChange={() => onChange(n)}
                        onClick={() => { if (person.rating === n) onChange(null); }}
                    />
                    {n}
                </label>
            ))}
        </div>
    );
}

/** Typed in full before it counts, so half an address never looks like a finished one. */
function EmailForm({ person, onSave }) {
    const [email, setEmail] = useState(person.email);
    const clean = email.trim().toLowerCase();
    return (
        <form className="obi-setup-email" onSubmit={(e) => { e.preventDefault(); onSave(clean); }}>
            <label>
                Email for {fullName(person)}
                <input className="obi-setup-field" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button type="submit" className="obi-setup-btn" disabled={clean === person.email}>Save</button>
        </form>
    );
}

function SharedEmail({ group, onSave, onRemove }) {
    const [editing, setEditing] = useState(null);
    return (
        <Notice kind="warn" flag="Needs an answer before you go on" title={`${inWords(group.length).replace(/^./, c => c.toUpperCase())} players share ${group[0].email}`}>
            <p>{listOf(group.map(fullName))}. Give one of them their own email, or take one out.</p>
            {group.map(p => (
                <div key={p.key} className="obi-setup-row">
                    <div className="obi-setup-who"><div className="obi-setup-name">{fullName(p)}</div><div className="obi-setup-meta">{aboutPerson(p)}</div></div>
                    <button type="button" className="obi-setup-btn" aria-expanded={editing === p.key} onClick={() => setEditing(e => (e === p.key ? null : p.key))}>Change email</button>
                    <button type="button" className="obi-setup-btn" aria-label={`Take out ${fullName(p)}`} onClick={() => onRemove(p)}>Take out</button>
                    {editing === p.key && <EmailForm person={p} onSave={(email) => onSave(p, email)} />}
                </div>
            ))}
        </Notice>
    );
}

function SamePerson({ person, onAnswer }) {
    const { match, samePerson } = person;
    const before = [match.rating > 0 ? `Rated ${match.rating}` : 'Never rated', match.isRef && 'referee'].filter(Boolean).join(', ');
    return (
        <div className={`obi-setup-card obi-setup-same ${samePerson === null ? 'is-open' : ''}`}>
            <div className="obi-setup-same-name">{fullName(person)}</div>
            <div className="obi-setup-pair">
                <div><b>Signed up now</b><div>{person.email || 'No email yet'}</div><div className="obi-setup-meta">{person.position}</div></div>
                <div><b>Played here before</b><div>{match.email}</div><div className="obi-setup-meta">{before}</div></div>
            </div>
            <div className="obi-setup-actions">
                <Answer label={`Is ${fullName(person)} the same person?`} value={samePerson} onChange={onAnswer} options={[[true, 'Same person'], [false, 'Someone else']]} />
                {samePerson !== null && (
                    <span>
                        {!samePerson ? 'Treated as a new person, so there’s no rating yet.'
                            : match.rating > 0 ? `Rated ${match.rating}${match.isRef ? ' and marked as a referee' : ''}, as before.`
                                : 'Linked to who they were before. They were never rated.'}
                    </span>
                )}
            </div>
        </div>
    );
}

function SameName({ group, onRemove }) {
    const [open, setOpen] = useState(false);
    const name = fullName(group[0]);
    return (
        <section className="obi-setup-group" aria-label={`Players named ${name}`}>
            <h3>Good to know: {inWords(group.length)} players named {name}</h3>
            <p>
                {group.map((p, i) => `${i ? 'The other' : 'One'} plays ${p.position.toLowerCase()} and ${p.rating ? `is rated ${p.rating}` : 'has no rating yet'}.`).join(' ')}
                {' '}If somebody asked to play with {name}, you’ll say which one in step {stepNumber('buddies')}.
            </p>
            <div><button type="button" className="obi-setup-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>They signed up twice by mistake? Take one out</button></div>
            {open && (
                <div className="obi-setup-card">
                    {group.map(p => (
                        <div key={p.key} className="obi-setup-row">
                            <div className="obi-setup-who"><div className="obi-setup-name">{fullName(p)}</div><div className="obi-setup-meta">{aboutPerson(p)} · {p.email || 'no email'}</div></div>
                            <button type="button" className="obi-setup-btn" aria-label={`Take out ${name}, ${p.email || p.position}`} onClick={() => onRemove(p)}>Take out</button>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}

export function ReviewStep({ setup, update }) {
    const { people } = setup;
    const problems = useMemo(() => findProblems(people), [people]);
    const [everyone, setEveryone] = useState(false);
    const [removed, setRemoved] = useState(null);   // {person, at, gm}

    const change = (key, patch) => update(s => ({ people: s.people.map(p => (p.key === key ? { ...p, ...patch } : p)) }));
    const answerSame = (person, same) => update(s => ({ people: s.people.map(p => (p.key === person.key ? answerMatch(p, same) : p)) }));
    const remove = (person) => {
        setRemoved({ person, at: people.indexOf(person), gm: setup.gms[person.key] });
        update(s => withPeople(s, s.people.filter(p => p.key !== person.key)));
    };
    const undoRemove = () => {
        const { person, at, gm } = removed;
        update(s => ({
            people: [...s.people.slice(0, at), person, ...s.people.slice(at)],
            gms: gm === undefined ? s.gms : { ...s.gms, [person.key]: gm }
        }));
        setRemoved(null);
    };

    const { noEmail, sameEmail, matches, unrated } = problems;
    const matched = people.filter(p => p.match);
    const toRate = [...problems.toRate].sort(byName);
    const sharing = new Set(sameEmail.flat());
    const sameName = problems.sameName.filter(group => !group.every(p => sharing.has(p)));
    const nothing = !noEmail.length && !sameEmail.length && !matched.length && !toRate.length && !sameName.length;

    return (
        <>
            <h2>Check the players</h2>
            <div className="obi-setup-tabs" role="group" aria-label="Which players to show">
                <button type="button" className="obi-setup-btn" aria-pressed={!everyone} onClick={() => setEveryone(false)}>Needs a look</button>
                <button type="button" className="obi-setup-btn" aria-pressed={everyone} onClick={() => setEveryone(true)}>Everyone ({people.length})</button>
            </div>
            {removed && (
                <div className="obi-setup-card obi-setup-row" role="status">
                    <div className="obi-setup-who">{fullName(removed.person)} was taken out of this draft.</div>
                    <button type="button" className="obi-setup-btn" onClick={undoRemove}>Put them back</button>
                </div>
            )}

            {everyone ? <Everyone people={people} change={change} onRemove={remove} /> : (
                <>
                    {nothing && <Notice kind="good" title="Everyone is ready">Every player has an email and a rating. You can still look through the full list.</Notice>}

                    {noEmail.map(p => (
                        <Notice key={p.key} kind="warn" flag="Needs an answer before you go on" title={`${fullName(p)} has no email`}>
                            <p>We tell players apart by email, so everyone needs their own.</p>
                            <EmailForm person={p} onSave={(email) => change(p.key, { email })} />
                            <button type="button" className="obi-setup-link" onClick={() => remove(p)}>Take {p.firstName} out of this draft</button>
                        </Notice>
                    ))}
                    {sameEmail.map(group => (
                        <SharedEmail key={group[0].email} group={group} onSave={(p, email) => change(p.key, { email })} onRemove={remove} />
                    ))}

                    {matched.length > 0 && (
                        <section className="obi-setup-group" aria-label="Same person">
                            <CountedHeading title={matched.length === 1 ? 'Is this the same person?' : 'Are these the same people?'} left={matches.length} word="to settle first" />
                            <p>Someone with {matched.length === 1 ? 'this name' : 'each of these names'} already played here under a different email.</p>
                            {matched.map(p => <SamePerson key={p.key} person={p} onAnswer={(same) => answerSame(p, same)} />)}
                        </section>
                    )}

                    {toRate.length > 0 && (
                        <section className="obi-setup-group" aria-label="Ratings">
                            <CountedHeading title="Players without a rating" left={unrated.length} word="left, can wait" />
                            <p>
                                Rate the ones you know. The rest can wait: you can rate them on the board, for example after a skate.
                                “Level” is what they called themselves on DaySmart, not our rating.
                            </p>
                            <div className="obi-setup-card">
                                {toRate.map(p => (
                                    <div key={p.key} className={`obi-setup-row obi-setup-rate ${p.rating ? 'is-rated' : ''}`}>
                                        <div className="obi-setup-who">
                                            <div className="obi-setup-name"><PersonName person={p} /></div>
                                            <div className="obi-setup-meta">
                                                {[p.position, !problems.unanswered.includes(p) && (p.isRookie ? 'new' : 'returning'), p.level && `says ${p.level}`].filter(Boolean).join(' · ')}
                                            </div>
                                            {problems.unanswered.includes(p) && (
                                                <div className="obi-setup-ask">
                                                    <span>Didn’t say if they’re new.</span>
                                                    <Answer small label={`Is ${fullName(p)} new?`} value={null} onChange={(isRookie) => change(p.key, { isRookie, askNew: false })}
                                                        options={[[true, 'New'], [false, 'Returning']]} />
                                                </div>
                                            )}
                                        </div>
                                        <RatingStrip person={p} onChange={(rating) => change(p.key, rated(rating))} />
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}

                    {sameName.map(group => <SameName key={group.map(p => p.key).join()} group={group} onRemove={remove} />)}
                </>
            )}
        </>
    );
}

function Everyone({ people, change, onRemove }) {
    const [search, setSearch] = useState('');
    const [all, setAll] = useState(false);
    const found = useMemo(() => people.filter(p => has(p, search)).sort(byName), [people, search]);
    const listed = all || search.trim() ? found : found.slice(0, FIRST_FEW);
    return (
        <>
            <Search value={search} onChange={setSearch} placeholder="Find a player" label="Find a player" />
            {found.length === 0 ? <p>Nobody by that name signed up.</p> : (
                <div className="obi-setup-scroll">
                    <table className="obi-setup-table">
                        <thead>
                            <tr>
                                <th scope="col">Player</th><th scope="col">Position</th><th scope="col">New or returning</th><th scope="col">Rating</th><th scope="col">Referee</th>
                                <th scope="col"><span className="obi-setup-hidden">Take out</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {listed.map(p => (
                                <tr key={p.key}>
                                    <th scope="row"><div className="obi-setup-name">{fullName(p)}</div><div className="obi-setup-meta">{p.email || 'No email'}</div></th>
                                    <td>
                                        <select className="obi-setup-field" value={p.position} aria-label={`Position of ${fullName(p)}`} onChange={(e) => change(p.key, { position: e.target.value })}>
                                            <option>Forward</option>
                                            <option>Defense</option>
                                            {p.position === 'Goalie' && <option>Goalie</option>}
                                        </select>
                                    </td>
                                    <td>
                                        <select className="obi-setup-field" value={p.isRookie ? 'new' : 'back'} aria-label={`${fullName(p)}, new or returning`} onChange={(e) => change(p.key, { isRookie: e.target.value === 'new', askNew: false })}>
                                            <option value="back">Returning</option>
                                            <option value="new">New</option>
                                        </select>
                                    </td>
                                    <td>
                                        <select className={`obi-setup-field ${p.rating ? '' : 'is-empty'}`} value={p.rating || ''} aria-label={`Rating for ${fullName(p)}`} onChange={(e) => change(p.key, rated(Number(e.target.value) || null))}>
                                            <option value="">None</option>
                                            {RATINGS.map(n => <option key={n}>{n}</option>)}
                                        </select>
                                    </td>
                                    <td>
                                        <label className="obi-setup-tick">
                                            <input type="checkbox" checked={p.isRef} aria-label={`${fullName(p)} referees`} onChange={() => change(p.key, { isRef: !p.isRef })} />
                                            {p.isRef ? 'Referee' : 'No'}
                                        </label>
                                    </td>
                                    <td>
                                        <button type="button" className="obi-setup-x" aria-label={`Take ${fullName(p)} out`} title="Take out of this draft" onClick={() => onRemove(p)}><Icon name="x" size={18} /></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {found.length > listed.length && <div><button type="button" className="obi-setup-btn" onClick={() => setAll(true)}>Show the other {found.length - listed.length}</button></div>}
        </>
    );
}

// ---------------------------------------------------------------- 5. GMs

export function GmsStep({ setup, update }) {
    const { people, teams, gms, league, gmsFilledIn } = setup;
    const [last, setLast] = useState(null);
    const [search, setSearch] = useState('');
    const [found, setFound] = useState([]);
    const [error, setError] = useState('');

    useEffect(() => {
        leagueDraftApi.lastGms(league.id).then(setLast).catch(err => { setError(err.message); setLast([]); });
    }, [league.id]);

    // Last season's GMs are filled in once. After that the list belongs to the commissioner.
    useEffect(() => {
        if (last && !gmsFilledIn) update(s => startGms(s, last));
    }, [last, gmsFilledIn, update]);

    const query = search.trim();
    useEffect(() => {
        if (query.length < 2) return undefined;
        let current = true;
        const wait = setTimeout(() => {
            leagueDraftApi.findPeople(league.id, query)
                .then(rows => { if (current) setFound(rows); })
                .catch(err => { if (current) setError(err.message); });
        }, 300);
        return () => { current = false; clearTimeout(wait); };
    }, [query, league.id]);

    const rows = gmRows(setup);
    const listed = new Set(rows.map(row => row.person.key));
    const lastGms = (last || []).map(row => findSignUp(row, people) || personFromSite(row));
    const wasGm = new Set(lastGms.map(p => p.key));
    const chosen = rows.filter(row => row.isGm).length;
    const missing = teams.length - chosen;
    const undrawn = Object.values(gms).some(id => id === ANY_TEAM);

    // Before anything is typed, the ones to offer are last season's GMs who are not on the page yet.
    const offers = query.length < 2
        ? (missing > 0 ? lastGms.filter(p => !listed.has(p.key)) : [])
        : [
            ...people.filter(p => !listed.has(p.key) && has(p, query)).sort(byName).slice(0, 8),
            ...found.filter(row => has(row, query) && !findSignUp(row, people)).map(personFromSite).filter(p => !listed.has(p.key)).slice(0, 8)
        ];
    const offerAbout = (p) => (p.addedByHand
        ? (wasGm.has(p.key) ? 'GM last season, but hasn’t signed up for this one' : `Not signed up${p.rating ? ` · last rated ${p.rating}` : ''}`)
        : `${wasGm.has(p.key) ? 'GM last season' : 'Signed up'} · ${aboutPerson(p)}`);
    const gmAbout = (p) => [wasGm.has(p.key) && 'GM last season', p.addedByHand ? 'added without signing up' : aboutPerson(p)].filter(Boolean).join(' · ');
    const add = (person) => { update(s => makeGm(s, person)); setSearch(''); };

    return (
        <>
            <h2>Who are the {teams.length} GMs?</h2>
            <p>
                {!last || wasGm.size > 0 ? 'Last season’s GMs who signed up again are already here. ' : `Find the ${teams.length} people who will run a team and add them here. `}
                If somebody isn’t a GM this time, press <strong>Remove as GM</strong> in their row.
            </p>
            {error && <Notice kind="stop" flag="That didn’t load">{error}</Notice>}
            <div className="obi-setup-card obi-setup-inform">
                <div>
                    <strong>{undrawn || !chosen ? 'Teams go to GMs by random draw' : 'Every GM has a team'}</strong>
                    <p>
                        {undrawn || !chosen ? 'It happens when you create the board. If a team is already decided, pick it in that GM’s row.' : 'Change any of them in their row.'}
                    </p>
                </div>
                {undrawn && missing >= 0 && (
                    <span className="obi-setup-draw">
                        <button type="button" className="obi-setup-btn" onClick={() => update(s => drawTeams(s))}>Draw teams now</button>
                        <SectionTip id="draft-setup-draw" {...DRAW_TIP} />
                    </span>
                )}
            </div>

            {!last && <p>Loading last season’s GMs…</p>}
            {rows.length > 0 && (
                <ol className="obi-setup-gms">
                    {rows.map(({ person: p, isGm }, i) => {
                        const number = isGm ? rows.slice(0, i + 1).filter(row => row.isGm).length : null;
                        const team = teams.find(t => t.id === gms[p.key]);
                        return (
                            <li key={p.key} className={!isGm ? 'is-off' : number > teams.length ? 'is-extra' : ''}>
                                <span className="obi-setup-gm-number" aria-hidden="true">{number}</span>
                                <div className="obi-setup-who">
                                    <div className="obi-setup-name"><PersonName person={p} /></div>
                                    <div className="obi-setup-meta">
                                        {isGm ? gmAbout(p) : p.addedByHand ? 'Not a GM this time, and hasn’t signed up' : 'Not a GM this time, so they go in the draft pool'}
                                    </div>
                                </div>
                                <div className="obi-setup-gm-controls">
                                    {isGm && (
                                        <>
                                            <span className="obi-setup-gm-jersey">{team && <Jersey color={TEAM_COLORS[team.color]} />}</span>
                                            <select className="obi-setup-field" value={gms[p.key]} aria-label={`Team for ${fullName(p)}`} onChange={(e) => update(s => seatGm(s, p.key, Number(e.target.value)))}>
                                                <option value={ANY_TEAM}>Random draw</option>
                                                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                                            </select>
                                        </>
                                    )}
                                    <button type="button" className={`obi-setup-btn ${isGm ? 'is-plain' : ''}`} aria-label={`${isGm ? 'Remove as GM' : 'Make GM'}: ${fullName(p)}`}
                                        onClick={() => update(s => (isGm ? removeGm(s, p) : makeGm(s, p)))}>
                                        {isGm ? 'Remove as GM' : 'Make GM'}
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}

            {last && (
                <section className={`obi-setup-add ${missing ? 'is-open' : ''}`} aria-label="Add a GM">
                    <h3>
                        {missing !== 0 && <Icon name="warn" size={20} />}
                        {missing > 0 ? `Pick ${count(missing, 'more GM')}` : missing < 0 ? `${chosen} GMs for ${teams.length} teams. Remove ${-missing}.` : 'Someone else instead?'}
                    </h3>
                    {missing >= 0 && <Search value={search} onChange={setSearch} placeholder="Type a name" label="Find another GM" />}
                    {missing >= 0 && offers.map(p => (
                        <div key={p.key} className="obi-setup-offer">
                            <div className="obi-setup-who">
                                <div className="obi-setup-name"><PersonName person={p} /></div>
                                <div className="obi-setup-meta">{offerAbout(p)}</div>
                            </div>
                            <button type="button" className="obi-setup-btn" onClick={() => add(p)} aria-label={`${p.addedByHand ? 'Add as GM' : 'Make GM'}: ${fullName(p)}`}>
                                {!p.addedByHand ? 'Make GM' : wasGm.has(p.key) ? 'Add anyway' : 'Add as GM'}
                            </button>
                        </div>
                    ))}
                </section>
            )}
        </>
    );
}

// ---------------------------------------------------------------- 6. buddies

const YES_NO = [['yes', 'Yes'], ['no', 'No']];

/** Everybody who signed up, for when none of the suggestions is right. */
function PickSomeone({ request, people, shared, none, onPick }) {
    const label = (p) => `${p.lastName}, ${p.firstName}${shared.has(p.key) ? ` (${p.email})` : ''}`;
    return (
        <select className="obi-setup-field" value={request.buddy?.key || ''} aria-label={`Who ${fullName(request.person)} meant by “${request.name}”`} onChange={(e) => onPick(e.target.value)}>
            <option value="">{none}</option>
            {people.filter(p => p !== request.person).map(p => <option key={p.key} value={p.key}>{label(p)}</option>)}
        </select>
    );
}

/** What comes after a No: nobody is linked, unless they pick the right person. */
function Instead({ request, ...pick }) {
    return (
        <div className="obi-setup-instead">
            {request.buddy ? <span>Linked to <PersonName person={request.buddy} right /> instead.</span> : <span>Not linked to anyone. Know who they meant?</span>}
            <PickSomeone request={request} none="Nobody. Leave it as typed" {...pick} />
        </div>
    );
}

export function BuddiesStep({ setup, update, requests }) {
    const { people } = setup;
    const everyone = useMemo(() => [...people].sort(byName), [people]);
    const shared = useMemo(() => new Set(findProblems(people).sameName.flat().map(p => p.key)), [people]);
    const [showExact, setShowExact] = useState(false);

    const { twoWay, oneWay, notFound } = summarizeBuddies(requests);
    const open = openBuddies(requests);
    const ofKind = (kind) => requests.filter(r => r.kind === kind);
    const [guesses, several, unknown, exact] = ['guess', 'several', 'none', 'match'].map(ofKind);

    /** No key takes the answer back. */
    const answer = (r, key) => update(s => {
        const buddyAnswers = { ...s.buddyAnswers };
        if (key) buddyAnswers[r.id] = key; else delete buddyAnswers[r.id];
        return { buddyAnswers };
    });
    const yesToAll = () => update(s => ({
        buddyAnswers: { ...Object.fromEntries(guesses.map(r => [r.id, r.options[0].key])), ...s.buddyAnswers }
    }));
    const saidNo = (r) => r.answered && !r.options.includes(r.buddy);
    const picker = (r) => ({ request: r, people: everyone, shared, onPick: (key) => answer(r, key || NOBODY) });
    /** The whole answer, when the name was only part of it. */
    const whole = (r) => (r.name === r.person.buddyPick.trim() ? '' : r.person.buddyPick.trim());

    if (requests.length === 0) {
        return (
            <>
                <h2>Match the buddy requests</h2>
                <Notice kind="good" title="Nothing to match">Nobody in this file asked to play with anyone.</Notice>
            </>
        );
    }

    return (
        <>
            <div className="obi-sectiontip-row obi-setup-tipped">
                <h2>Match the buddy requests</h2>
                <SectionTip id="draft-setup-buddies" {...BUDDY_TIP} />
            </div>
            <p>Players type a friend’s name when they sign up, so nicknames and typos are normal. You’re checking who they meant.</p>
            <div className="obi-setup-tally">
                <span><strong>{twoWay}</strong> {twoWay === 1 ? 'pair' : 'pairs'} asked for each other</span>
                <span><strong>{oneWay}</strong> asked one way</span>
                <span><strong>{notFound.length}</strong> not linked</span>
            </div>

            {guesses.length > 0 && (
                <section className="obi-setup-group" aria-label="Names to confirm">
                    <CountedHeading title="Is this who they meant?" left={open.guesses} word="to confirm">
                        {open.guesses > 0 && <button type="button" className="obi-setup-btn" onClick={yesToAll}>Yes to all {open.guesses}</button>}
                    </CountedHeading>
                    <div className="obi-setup-card">
                        <div className="obi-setup-link-head" aria-hidden="true"><span>Player</span><span>Typed this name</span><span /><span>Person who signed up</span><span>Same person?</span></div>
                        <ul className="obi-setup-links">
                            {guesses.map(r => {
                                const suggested = r.options[0];
                                const no = saidNo(r);
                                const value = !r.answered ? null : no ? 'no' : 'yes';
                                return (
                                    <li key={r.id} className={r.answered ? '' : 'is-open'}>
                                        <div className="obi-setup-asker"><PersonName person={r.person} /><span> asked for</span></div>
                                        <div><div className="obi-setup-typed">“{r.name}”</div>{whole(r) && <div className="obi-setup-meta">from “{whole(r)}”</div>}</div>
                                        <span className={`obi-setup-mark is-${value || 'open'}`}><Icon name={{ yes: 'check', no: 'x' }[value] || 'arrow'} size={22} /></span>
                                        <div className="obi-setup-meant"><div className="obi-setup-name"><PersonName person={suggested} struck={no} /></div><div className="obi-setup-meta">{aboutPerson(suggested)}</div></div>
                                        <Answer label={`Did ${fullName(r.person)} mean ${fullName(suggested)}?`} value={value} options={YES_NO}
                                            onChange={(said) => answer(r, said === value ? null : said === 'yes' ? suggested.key : NOBODY)} />
                                        {no && <Instead {...picker(r)} />}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </section>
            )}

            {several.length > 0 && (
                <section className="obi-setup-group" aria-label="Names that fit more than one person">
                    <CountedHeading title="Which one did they mean?" left={open.several} word="to choose" />
                    {several.map(r => {
                        const no = saidNo(r);
                        const oneName = r.options.every(p => fullName(p) === fullName(r.options[0]));
                        return (
                            <div key={r.id} className={`obi-setup-card obi-setup-which ${r.answered ? '' : 'is-open'}`}>
                                <div>
                                    <PersonName person={r.person} /> typed <span className="obi-setup-typed">“{r.name}”</span>
                                    {oneName ? `, and ${inWords(r.options.length)} people by that name signed up.` : `, which fits ${inWords(r.options.length)} people who signed up.`}
                                    {whole(r) && <div className="obi-setup-meta">from “{whole(r)}”</div>}
                                </div>
                                <div className="obi-setup-options" role="group" aria-label={`Who ${fullName(r.person)} meant by “${r.name}”`}>
                                    {[...r.options, null].map(p => {
                                        const on = p ? r.buddy === p : no;
                                        return (
                                            <button key={p ? p.key : NOBODY} type="button" className="obi-setup-choice" aria-pressed={on} onClick={() => answer(r, on ? null : p ? p.key : NOBODY)}>
                                                <span className="obi-setup-ring">{on && <Icon name="check" size={14} weight={3.6} />}</span>
                                                <span className="obi-setup-choice-text">
                                                    <span className="obi-setup-name">{p ? fullName(p) : r.options.length === 2 ? 'Neither' : 'None of them'}</span>
                                                    <span className="obi-setup-meta">{p ? aboutPerson(p) : 'Link nobody'}</span>
                                                    {p && <span className="obi-setup-meta">{p.email}</span>}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                                {no && <Instead {...picker(r)} />}
                            </div>
                        );
                    })}
                </section>
            )}

            {unknown.length > 0 && (
                <section className="obi-setup-group" aria-label="Names nobody signed up with">
                    <h3>Nobody by {unknown.length === 1 ? 'this name' : 'these names'} signed up: {unknown.length}</h3>
                    <p>Nothing to do here unless you know who they meant. They may still sign up later.</p>
                    <div className="obi-setup-card">
                        {unknown.map(r => (
                            <div key={r.id} className="obi-setup-row">
                                <div className="obi-setup-who">
                                    <div className="obi-setup-typed">“{r.name}”</div>
                                    <div className="obi-setup-meta"><PersonName person={r.person} /> {whole(r) ? `wrote “${whole(r)}”` : 'typed this'}</div>
                                </div>
                                <PickSomeone {...picker(r)} none="Not signed up" onPick={(key) => answer(r, key)} />
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {exact.length > 0 && (
                <div>
                    <button type="button" className="obi-setup-link" aria-expanded={showExact} onClick={() => setShowExact(s => !s)}>
                        {showExact ? 'Hide' : 'See'} the {count(exact.length, 'name')} that matched exactly
                    </button>
                    {showExact && (
                        <ul className="obi-setup-exact">
                            {exact.map(r => <li key={r.id}><PersonName person={r.person} /> asked for <PersonName person={r.buddy} /></li>)}
                        </ul>
                    )}
                </div>
            )}
        </>
    );
}
