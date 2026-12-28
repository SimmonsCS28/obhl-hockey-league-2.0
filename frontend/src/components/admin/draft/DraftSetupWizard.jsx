import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import DraftService from '../../../services/DraftService';
import leagueDraftApi from '../../../services/leagueDraftApi';
import { TEAM_COLORS, TEAM_COLOR_NAMES } from './draftLayout';
import {
    MAX_TEAMS, MIN_TEAMS, STEPS, buddyRequests, count, draftTitle, fileChange, fileSummary, findProblems, firstBlocked,
    newSetup, openBuddies, signedUp, standing, toBoard, toSetupPayload, withFile, withPeople, withTeamCount
} from './draftSetup';
import { SAVE_STATES, saveStatusLabel, useAutoSave } from './useAutoSave';
import DraftModal from './DraftModal';
import { BuddiesStep, GmsStep, ReviewStep } from './DraftSetupPeople';
import { Icon, Jersey, Notice, PersonName } from './DraftSetupParts';
import './DraftSetup.css';

const NOTHING_TO_SAVE = {};
const NOBODY_YET = [];
const NO_ANSWERS = {};
const payloadOf = (setup) => (setup === NOTHING_TO_SAVE ? NOTHING_TO_SAVE : toSetupPayload(setup));
const indexOf = (id) => STEPS.findIndex(s => s.id === id);

const FULL_DAY = { month: 'long', day: 'numeric', year: 'numeric' };
const noon = (date) => new Date(`${date}T12:00:00`);
/** "January 8 to April 1, 2027", with the first year only when it is a different one. */
const span = (from, to) => {
    const sameYear = noon(from).getFullYear() === noon(to).getFullYear();
    const start = noon(from).toLocaleDateString(undefined, sameYear ? { month: 'long', day: 'numeric' } : FULL_DAY);
    return `${start} to ${noon(to).toLocaleDateString(undefined, FULL_DAY)}`;
};
/** The server sends UTC without saying so. */
const savedAt = (stamp) => {
    const at = new Date(/Z|[+-]\d\d:\d\d$/.test(stamp) ? stamp : `${stamp}Z`);
    const time = at.toLocaleTimeString(undefined, { timeStyle: 'short' });
    return `${at.toDateString() === new Date().toDateString() ? 'today' : at.toLocaleDateString(undefined, FULL_DAY)} at ${time}`;
};

/** The server refuses with one of these when the draft was finished, discarded or started somewhere else. */
const changedElsewhere = (err) => err.status === 409 || err.status === 404;

/**
 * Walks a commissioner from nothing to a board that is ready to draft on.
 *
 * Nothing is saved until there is a registration file. From then on the draft exists on the
 * server and every answer is saved as it is given, so setup can be left and picked up again.
 * onBoard receives the finished draft and its league. The server decides who may be here at all.
 */
export default function DraftSetupWizard({ onBoard }) {
    const [step, setStep] = useState('season');
    const [reached, setReached] = useState(0);
    const [setup, setSetup] = useState(null);
    const [draftId, setDraftId] = useState(null);
    const [saveError, setSaveError] = useState(null);
    const [problem, setProblem] = useState(null);         // {err, again}: something other than a save that failed
    const [busy, setBusy] = useState('');                 // what is going on, in words
    const [seasonHint, setSeasonHint] = useState('');
    const [discarding, setDiscarding] = useState(null);   // {id, seasonName}
    const [round, setRound] = useState(0);                // a discard starts step 1 over, so it looks again
    const reloading = useRef(false);

    const update = useCallback((patch) => setSetup(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })), []);

    const autoSave = useAutoSave({
        doc: setup || NOTHING_TO_SAVE,
        enabled: !!draftId && !!setup && !busy,
        draftId,
        onDraftId: setDraftId,
        onError: setSaveError,
        toPayload: payloadOf
    });

    // Leaving the page before the last edit was saved still saves it.
    const leavingRef = useRef(null);
    useEffect(() => { leavingRef.current = autoSave.isDirty && !busy ? autoSave.saveNow : null; });
    useEffect(() => () => { leavingRef.current?.(); }, []);

    useEffect(() => { window.scrollTo(0, 0); }, [step]);
    useEffect(() => {
        if (!autoSave.isDirty) return undefined;
        const warn = (e) => { if (reloading.current) return; e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [autoSave.isDirty]);

    const people = setup?.people || NOBODY_YET;
    const buddyAnswers = setup?.buddyAnswers || NO_ANSWERS;
    const requests = useMemo(() => buddyRequests({ people, buddyAnswers }), [people, buddyAnswers]);
    const stands = useMemo(
        () => Object.fromEntries((setup ? STEPS : STEPS.slice(0, 1)).map(s => [s.id, standing(setup, s.id, requests)])),
        [setup, requests]
    );

    const index = indexOf(step);
    const firstStuck = STEPS.findIndex(s => !stands[s.id]?.ok);
    // A step opens once it has been reached and everything before it is settled.
    const canOpen = (i) => i === index || (i <= reached && (firstStuck === -1 || i <= firstStuck));

    const goTo = (id) => {
        setProblem(null);
        setStep(id);
        setReached(r => Math.max(r, indexOf(id)));
    };

    const next = async () => {
        setProblem(null);
        if (step === 'registration' && !draftId) {
            // From here on the draft exists. The server refuses if somebody else got there first.
            setBusy('Saving…');
            const id = await autoSave.createNow();
            setBusy('');
            if (!id) return;
        }
        goTo(STEPS[index + 1].id);
    };

    const createBoard = async () => {
        const blocked = firstBlocked(setup);
        if (blocked) { goTo(blocked.id); return; }
        setBusy('Creating the board…');
        setProblem(null);
        const board = toBoard(setup);
        try {
            await leagueDraftApi.update(draftId, board);
            onBoard(draftId, board, setup.league.id);
        } catch (err) {
            setProblem({ err, again: 'board' });
            setBusy('');
        }
    };

    const openDraft = async (id, leagueId) => {
        setBusy('Opening the draft…');
        setProblem(null);
        try {
            const saved = JSON.parse((await leagueDraftApi.getById(id)).draftData);
            if (saved.isLive || !saved.setup) { onBoard(id, saved, leagueId); return; }
            setSetup(saved.setup);
            setDraftId(id);
            autoSave.markClean(saved.setup);
            goTo((firstBlocked(saved.setup) || STEPS.at(-1)).id);
        } catch (err) {
            setProblem({ err });
        }
        setBusy('');
    };

    const discard = async () => {
        const { id } = discarding;
        setDiscarding(null);
        setBusy('Discarding the draft…');
        setProblem(null);
        try {
            await leagueDraftApi.discard(id);
            autoSave.reset();
            setDraftId(null);
            setSetup(null);
            setReached(0);
            setStep('season');
            setRound(r => r + 1);
        } catch (err) {
            setProblem({ err });
        }
        setBusy('');
    };

    const act = (what) => {
        if (what === 'next') next();
        else if (what === 'board') createBoard();
        else if (what === 'save') autoSave.saveNow();
        else { reloading.current = true; window.location.reload(); }
    };

    // ---------------------------------------- the one bar at the bottom: what it says and what its button does
    const unsaved = autoSave.status === SAVE_STATES.ERROR && saveError;
    const failed = problem?.err || unsaved;
    const last = step === 'finish';
    const here = stands[step];
    let bar;
    if (busy) {
        bar = { kind: 'busy', icon: 'dot', say: busy, button: last ? 'Create the board' : 'Next' };
    } else if (failed && changedElsewhere(failed)) {
        bar = { kind: 'bad', icon: 'warn', say: draftId ? 'This draft was changed on another screen' : 'This draft can’t be started', why: failed.message, button: 'Reload it', act: 'reload' };
    } else if (problem) {
        bar = {
            kind: 'bad', icon: 'warn', say: problem.again ? 'That didn’t work. Your answers are safe' : 'That didn’t work', why: failed.status ? failed.message : 'Check your connection.',
            button: problem.again ? 'Try again' : 'Reload it', act: problem.again || 'reload'
        };
    } else if (unsaved) {
        bar = {
            kind: 'bad', icon: 'warn', say: failed.status ? 'Your last change wasn’t saved' : 'Not saved. Check your connection', why: failed.status ? failed.message : '',
            button: 'Try again', act: draftId ? 'save' : 'next'
        };
    } else if (setup || seasonHint) {
        bar = {
            kind: here.ok ? 'ready' : 'stuck', icon: here.ok ? 'check' : 'warn', say: here.ok || step !== 'season' ? here.say : seasonHint,
            button: last ? 'Create the board' : `Next: ${STEPS[index + 1].label}`, act: !here.ok ? null : last ? 'board' : 'next'
        };
    }

    const stateOf = (i) => (i === index ? 'here' : i > reached ? 'later' : stands[STEPS[i].id]?.ok ? 'done' : 'stuck');

    return (
        <>
            <div className="obi-setup">
                <div className="obi-setup-band">
                    <strong>{setup ? draftTitle(setup) : 'New draft'}</strong>
                    <span>Draft setup</span>
                    <span className="obi-setup-saved" role="status">{draftId ? saveStatusLabel(autoSave.status, autoSave.lastSavedAt) : ''}</span>
                </div>

                <div className="obi-setup-split">
                    <nav className="obi-setup-rail" aria-label="Setup steps">
                        <ol>
                            {STEPS.map((s, i) => {
                                const state = stateOf(i);
                                const mark = { done: 'check', stuck: 'warn' }[state];
                                return (
                                    <li key={s.id}>
                                        <button
                                            type="button"
                                            className={`obi-setup-step is-${state} ${state === 'here' && !here?.ok ? 'is-waiting' : ''}`}
                                            disabled={!canOpen(i) || !!busy}
                                            aria-current={i === index ? 'step' : undefined}
                                            onClick={() => goTo(s.id)}
                                        >
                                            <span className="obi-setup-step-mark" aria-hidden="true">{mark ? <Icon name={mark} size={16} weight={3.2} /> : i + 1}</span>
                                            <span>
                                                <span className="obi-setup-step-name">{s.label}</span>
                                                {state !== 'later' && stands[s.id]?.note && <span className="obi-setup-step-note">{stands[s.id].note}</span>}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    </nav>

                    <div className="obi-setup-progress">
                        <strong>{STEPS[index].label}</strong>
                        <span>Step {index + 1} of {STEPS.length}</span>
                        <div aria-hidden="true">{STEPS.map((s, i) => <i key={s.id} className={`is-${stateOf(i)}`} />)}</div>
                    </div>

                    <div className="obi-setup-main">
                        <div className="obi-setup-page">
                            {step === 'season' && (
                                <SeasonStep
                                    key={round}
                                    setup={setup}
                                    locked={!!draftId}
                                    busy={!!busy}
                                    draftId={draftId}
                                    onPick={(picked) => { setSetup(picked ? newSetup(picked) : null); setProblem(null); }}
                                    onOpen={openDraft}
                                    onDiscard={setDiscarding}
                                    onHint={setSeasonHint}
                                />
                            )}
                            {step === 'teams' && <TeamsStep setup={setup} update={update} />}
                            {step === 'registration' && <RegistrationStep setup={setup} update={update} />}
                            {step === 'review' && <ReviewStep setup={setup} update={update} />}
                            {step === 'gms' && <GmsStep setup={setup} update={update} />}
                            {step === 'buddies' && <BuddiesStep setup={setup} update={update} requests={requests} />}
                            {step === 'finish' && <FinishStep setup={setup} requests={requests} goTo={goTo} />}
                        </div>

                        {(bar || index > 0) && (
                            <div className="obi-setup-bar">
                                {index > 0 && (
                                    <button type="button" className="obi-setup-btn is-back" onClick={() => goTo(STEPS[index - 1].id)} disabled={!!busy}>Back</button>
                                )}
                                {bar && (
                                    <>
                                        <div className={`obi-setup-say is-${bar.kind}`} role={bar.kind === 'bad' ? 'alert' : 'status'}>
                                            <Icon name={bar.icon} size={22} />
                                            <span><strong>{bar.say}</strong>{bar.why && <span>{bar.why}</span>}</span>
                                        </div>
                                        <button type="button" className="obi-setup-btn is-next" onClick={() => act(bar.act)} disabled={!bar.act}>{bar.button}</button>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Outside .obi-setup: a container query makes that box the frame for anything position: fixed. */}
            {discarding && (
                <DraftModal
                    title={`Discard the ${discarding.seasonName} draft?`}
                    destructive
                    onClose={() => setDiscarding(null)}
                    footer={<>
                        <button type="button" className="obi-setup-btn" onClick={() => setDiscarding(null)}>Keep it</button>
                        <button type="button" className="obi-setup-btn is-danger" onClick={discard}>Discard the draft</button>
                    </>}
                >
                    <p className="obi-setup-modal-text">
                        Its players, answers and teams are thrown away, and you can’t get them back. The season itself stays, so you can start over.
                    </p>
                </DraftModal>
            )}
        </>
    );
}

// ---------------------------------------------------------------- 1. league and season

const SEASON_TAG = { open: 'Ready to draft', drafted: 'Already drafted', has_teams: 'Already has teams' };

function SeasonStep({ setup, locked, busy, onPick, onOpen, onDiscard, onHint, draftId }) {
    const [leagues, setLeagues] = useState(null);
    const [league, setLeague] = useState(setup?.league || null);
    const [status, setStatus] = useState(null);
    const [error, setError] = useState('');
    const [adding, setAdding] = useState(false);

    // With one league there is nothing to pick, so it is picked already.
    useEffect(() => {
        if (locked) return;
        leagueDraftApi.leagues()
            .then(found => { setLeagues(found); if (found.length === 1) setLeague(had => had || found[0]); })
            .catch(err => setError(err.message));
    }, [locked]);

    useEffect(() => {
        if (!league || locked) return undefined;
        let current = true;
        leagueDraftApi.status(league.id)
            .then(found => { if (current) setStatus(found); })
            .catch(err => { if (current) setError(err.message); });
        return () => { current = false; };
    }, [league, locked]);

    const open = status?.openDraft;
    const canDraft = status?.seasons.some(s => s.state === 'open');
    const hint = !leagues?.length || error ? ''
        : !league ? 'Pick a league'
            : !status ? ''
                : open ? 'Carry on with that draft, or discard it'
                    : adding ? 'Finish adding the season'
                        : canDraft ? 'Pick a season' : 'Add a season';
    useEffect(() => { onHint(hint); }, [hint, onHint]);

    if (locked) {
        return (
            <>
                <h2>Which season are you drafting?</h2>
                <div className="obi-setup-choice is-static" aria-current="true">
                    <span className="obi-setup-ring"><Icon name="check" size={15} weight={3.2} /></span>
                    <span className="obi-setup-choice-text"><span className="obi-setup-choice-name">{setup.season.name}</span></span>
                    <span className="obi-setup-tag">Drafting this one</span>
                </div>
                <div className="obi-setup-card obi-setup-inform">
                    <Icon name="lock" size={24} weight={2} />
                    <div>
                        <strong>The league and season are set</strong>
                        <p>A registration file has been added for them. To draft a different season, discard this draft and start again.</p>
                    </div>
                    <button type="button" className="obi-setup-btn" disabled={busy} onClick={() => onDiscard({ id: draftId, seasonName: setup.season.name })}>Discard this draft…</button>
                </div>
            </>
        );
    }

    if (error && !leagues) return <Notice kind="stop" flag="That didn’t load" title="Your leagues could not be loaded">{error}</Notice>;
    if (!leagues) return <p>Loading your leagues…</p>;
    if (leagues.length === 0) {
        return (
            <>
                <h2>Only a league’s commissioner can run its draft</h2>
                <p>You aren’t set as the commissioner of any league. Being a site admin isn’t enough.</p>
                <p>
                    An admin can change that in <strong>Users &amp; Roles</strong>: edit the person and tick <strong>League admin (commissioner)</strong>.
                </p>
            </>
        );
    }

    const pick = (s) => onPick({
        league, season: { id: s.id, name: s.name }, teamCount: Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, status.lastTeamCount || 8))
    });

    return (
        <>
            {leagues.length > 1 && (
                <div className="obi-setup-group">
                    <h2>Which league are you drafting?</h2>
                    <div className="obi-setup-leagues" role="group" aria-label="League">
                        {leagues.map(l => (
                            <button
                                key={l.id}
                                type="button"
                                className="obi-setup-btn"
                                aria-pressed={league?.id === l.id}
                                disabled={busy}
                                onClick={() => {
                                    if (league?.id === l.id) return;
                                    onPick(null);
                                    setAdding(false);
                                    setStatus(null);
                                    setError('');
                                    setLeague(l);
                                }}
                            >
                                {l.name}
                            </button>
                        ))}
                    </div>
                    <p>Only leagues where you’re the commissioner are listed.</p>
                </div>
            )}

            {league && error && <Notice kind="stop">{error}</Notice>}
            {league && !status && !error && <p>Checking the {league.name}…</p>}

            {open && (
                <Notice
                    kind="warn"
                    flag="Already in progress"
                    title={open.onBoard ? `The ${open.seasonName} draft already has its board` : `The ${open.seasonName} draft is still being set up`}
                    actions={<>
                        <button type="button" className="obi-setup-btn is-main" disabled={busy} onClick={() => onOpen(open.id, league.id)}>
                            {open.onBoard ? 'Open the board' : 'Carry on with setup'}
                        </button>
                        <button type="button" className="obi-setup-btn" disabled={busy} onClick={() => onDiscard(open)}>Discard it…</button>
                    </>}
                >
                    Last saved {savedAt(open.updatedAt)}. A league can only have one draft going at a time.
                </Notice>
            )}

            {status && !open && (
                <>
                    {adding ? (
                        <NewSeason
                            league={league}
                            sessions={status.sessions}
                            onCancel={() => setAdding(false)}
                            onCreated={async (created) => {
                                setStatus(await leagueDraftApi.status(league.id));
                                setAdding(false);
                                pick(created);
                            }}
                        />
                    ) : (
                        <>
                            {leagues.length > 1 ? <h3>Which season?</h3> : (
                                <div className="obi-setup-group">
                                    <h2>Which season are you drafting?</h2>
                                    <p>You’re the {league.name}’s commissioner, so this draft is for the {league.name}.</p>
                                </div>
                            )}
                            {status.seasons.length > 0 && (
                                <div className="obi-setup-choices" role="group" aria-label="Season">
                                    {status.seasons.map(s => {
                                        const on = setup?.season.id === s.id;
                                        const off = s.state !== 'open';
                                        return (
                                            <button key={s.id} type="button" className="obi-setup-choice" aria-pressed={on} disabled={off} onClick={() => { if (!on) pick(s); }}>
                                                <span className="obi-setup-ring">{off ? <Icon name="lock" size={16} /> : on && <Icon name="check" size={15} weight={3.2} />}</span>
                                                <span className="obi-setup-choice-text">
                                                    <span className="obi-setup-choice-name">{s.name}</span>
                                                    <span className="obi-setup-meta">{span(s.startDate, s.endDate)}</span>
                                                </span>
                                                <span className="obi-setup-tag">{on ? 'Drafting this one' : SEASON_TAG[s.state]}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            {!canDraft && (
                                <p>
                                    {status.seasons.length ? 'A finished draft can’t be done again.' : `The ${league.name} has no season to draft yet.`}
                                    {' '}Add the season you’re drafting now.
                                </p>
                            )}
                            <div>
                                <button type="button" className={`obi-setup-btn ${canDraft ? '' : 'is-main'}`} onClick={() => setAdding(true)}><Icon name="plus" size={17} />Add a season</button>
                            </div>
                        </>
                    )}
                </>
            )}
        </>
    );
}

function NewSeason({ league, sessions, onCreated, onCancel }) {
    const free = sessions.filter(s => !s.taken);
    const [form, setForm] = useState({ sessionId: '', sessionName: '', name: '', startDate: '', endDate: '' });
    const [named, setNamed] = useState(false);   // once they type their own name, stop suggesting one
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);

    const set = (patch) => {
        setError('');
        setForm(f => {
            const all = { ...f, ...patch };
            const chosen = free.find(s => String(s.id) === String(all.sessionId));
            const when = chosen ? chosen.name : all.sessionName.trim();
            return named || 'name' in patch ? all : { ...all, name: when ? `${when} ${league.name}` : '' };
        });
    };

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const created = await leagueDraftApi.createSeason({
                leagueDefinitionId: league.id,
                name: form.name,
                startDate: form.startDate,
                endDate: form.endDate,
                ...(form.sessionId ? { sessionId: Number(form.sessionId) } : { sessionName: form.sessionName })
            });
            await onCreated(created);
        } catch (err) {
            setError(err.message);
            setSaving(false);
        }
    };

    return (
        <form className="obi-setup-card obi-setup-form" onSubmit={submit}>
            <h2>Add a season</h2>
            <div className="obi-setup-fields">
                {free.length > 0 && (
                    <label>
                        Time of year
                        <select
                            className="obi-setup-field"
                            value={form.sessionId}
                            onChange={(e) => {
                                const s = free.find(x => String(x.id) === e.target.value);
                                set({ sessionId: e.target.value, ...(s ? { startDate: s.startDate, endDate: s.endDate } : {}) });
                            }}
                        >
                            <option value="">A new one…</option>
                            {free.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                )}
                {!form.sessionId && (
                    <label>
                        {free.length > 0 ? 'What to call it' : 'Time of year'}
                        <input className="obi-setup-field" required maxLength={80} placeholder="Winter 2027" value={form.sessionName}
                            onChange={(e) => set({ sessionName: e.target.value })} />
                    </label>
                )}
                <label>
                    Season name
                    <input className="obi-setup-field" required maxLength={100} value={form.name}
                        onChange={(e) => { setNamed(true); set({ name: e.target.value }); }} />
                </label>
            </div>
            <div className="obi-setup-fields">
                <label>
                    First day
                    <input className="obi-setup-field" type="date" required value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
                </label>
                <label>
                    Last day
                    <input className="obi-setup-field" type="date" required min={form.startDate} value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} />
                </label>
            </div>
            {error && <div className="obi-setup-error" role="alert"><Icon name="warn" size={20} />{error}</div>}
            <div className="obi-setup-actions">
                <button type="submit" className="obi-setup-btn is-main" disabled={saving}>{saving ? 'Adding it…' : 'Add it'}</button>
                <button type="button" className="obi-setup-btn" onClick={onCancel} disabled={saving}>Cancel</button>
            </div>
        </form>
    );
}

// ---------------------------------------------------------------- 2. teams

function TeamsStep({ setup, update }) {
    const n = setup.teams.length;
    const change = (id, patch) => update(s => ({ teams: s.teams.map(t => (t.id === id ? { ...t, ...patch } : t)) }));
    return (
        <>
            <h2>How many teams?</h2>
            <div className="obi-setup-howmany">
                <div className="obi-setup-stepper" role="group" aria-label="Number of teams">
                    <button type="button" aria-label="One fewer team" disabled={n <= MIN_TEAMS} onClick={() => update(s => withTeamCount(s, n - 1))}><Icon name="minus" size={24} /></button>
                    <strong aria-live="polite">{n}</strong>
                    <button type="button" aria-label="One more team" disabled={n >= MAX_TEAMS} onClick={() => update(s => withTeamCount(s, n + 1))}><Icon name="plus" size={24} /></button>
                </div>
                <p>Each one needs a GM, so you’ll choose {n} of those in step {indexOf('gms') + 1}.</p>
            </div>
            <div className="obi-setup-group">
                <h3>Names and jerseys</h3>
                <p>These are only to get you started. You can change them on the board, and GMs can rename their own team later.</p>
            </div>
            <div className="obi-setup-teams">
                {setup.teams.map(t => (
                    <div key={t.id} className="obi-setup-team">
                        <Jersey color={TEAM_COLORS[t.color]} size={34} />
                        <input className="obi-setup-field" maxLength={60} value={t.name} aria-label={`Name of team ${t.id}`} onChange={(e) => change(t.id, { name: e.target.value })} />
                        <select className="obi-setup-field" value={t.color} aria-label={`Jersey color of team ${t.id}`} onChange={(e) => change(t.id, { color: e.target.value })}>
                            {TEAM_COLOR_NAMES.map(c => <option key={c}>{c}</option>)}
                        </select>
                    </div>
                ))}
            </div>
        </>
    );
}

// ---------------------------------------------------------------- 3. registration

const TEMPLATE = [
    'First Name,Last Name,Email,Preferred Position,New to the league?,Skill Rating,Buddy Pick,Ref,GM',
    'John,Smith,john.smith@example.com,Forward,No,7,,n,n',
    'Jane,Doe,jane.doe@example.com,Defense,Yes,5,John Smith,n,y'
].join('\r\n');

function RegistrationStep({ setup, update }) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [over, setOver] = useState(false);
    const [change, setChange] = useState(null);   // what a newer file added, right after it was read
    const inputRef = useRef(null);
    const { people } = setup;
    const read = signedUp(people);
    const goalies = people.filter(p => p.goalie);
    const allGoalies = goalies.length > 0 && goalies.length === people.length;

    const add = async (file) => {
        if (!file) return;
        setLoading(true);
        setError('');
        try {
            const rows = await DraftService.importRegistration(file, setup.league.id);
            if (rows.length === 0) throw new Error('No players were found in it.');
            setChange(read.length ? fileChange(people, withFile(setup, rows, file.name).people) : null);
            update(s => withFile(s, rows, file.name));
        } catch (err) {
            setError(err.message);
        }
        setLoading(false);
    };
    const choose = () => inputRef.current.click();

    return (
        <>
            <h2>Add the registration file</h2>
            <p>
                Use the DaySmart download exactly as it comes. Ratings are filled in from each player’s last season, and referees from
                their role on this site.
            </p>
            <input ref={inputRef} type="file" accept=".csv,.xlsx" hidden onChange={(e) => { add(e.target.files[0]); e.target.value = ''; }} />

            {error && (
                <Notice kind="stop" flag="That file didn’t work" title={error}
                    actions={<button type="button" className="obi-setup-btn is-main" disabled={loading} onClick={choose}>Choose another file</button>}>
                    Choose the registration report from DaySmart, saved as CSV or Excel. Nothing was changed.
                </Notice>
            )}
            {loading && (
                <div className="obi-setup-card obi-setup-inform" role="status">
                    <Icon name="file" size={30} weight={1.8} />
                    <div><strong>Reading the file…</strong><p>Looking up each player’s last rating and who referees.</p></div>
                </div>
            )}

            {!loading && read.length === 0 && (
                <>
                    {!error && (
                        <div
                            className={`obi-setup-drop ${over ? 'is-over' : ''}`}
                            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
                            onDragLeave={() => setOver(false)}
                            onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files[0]); }}
                        >
                            <Icon name="file" size={40} weight={1.6} />
                            <button type="button" className="obi-setup-btn is-main is-big" onClick={choose}>Choose the file</button>
                            <span>or drop it here</span>
                        </div>
                    )}
                    <div>
                        <a className="obi-setup-link" download="OBHL_Registration_Template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}>
                            Not using DaySmart? Get a blank template
                        </a>
                    </div>
                </>
            )}

            {!loading && read.length > 0 && (
                <>
                    {change && !error && (
                        <Notice kind="good" title={change.gone ? `${change.added} new, and ${change.gone} no longer in the file` : change.added ? `${count(change.added, 'more player')} than last time` : 'Nobody new since last time'}>
                            {count(read.length, 'player')} signed up now. The answers you already gave are kept, and anything new to check is in step {indexOf('review') + 1}.
                        </Notice>
                    )}
                    {allGoalies ? (
                        <Notice kind="warn" flag="Goalies aren’t drafted" title="This looks like the goalie registration"
                            actions={<button type="button" className="obi-setup-btn is-main" onClick={choose}>Choose another file</button>}>
                            Goalies are assigned game by game. Use the skater registration instead.
                        </Notice>
                    ) : goalies.length > 0 && !setup.keepGoalies && (
                        <Notice kind="warn" flag="Goalies aren’t drafted" title={`${count(goalies.length, 'goalie is', 'goalies are')} in this file`}
                            actions={<>
                                <button type="button" className="obi-setup-btn is-main" onClick={() => update(s => withPeople(s, s.people.filter(p => !p.goalie)))}>Take the {count(goalies.length, 'goalie')} out</button>
                                <button type="button" className="obi-setup-btn" onClick={() => update({ keepGoalies: true })}>Leave them in</button>
                            </>}>
                            Goalies are assigned game by game, so they don’t belong in the draft pool.
                        </Notice>
                    )}
                    <div className="obi-setup-card">
                        <div className="obi-setup-file">
                            <Icon name="file" size={26} weight={1.9} />
                            <span className="obi-setup-name">{setup.fileName}</span>
                            <button type="button" className="obi-setup-btn" onClick={choose}>Use a newer file</button>
                        </div>
                        <div className="obi-setup-total"><strong>{read.length}</strong>{' '}<span>{read.length === 1 ? 'player' : 'players'} signed up</span></div>
                        <ul className="obi-setup-receipt">{fileSummary(people).map(line => <li key={line}><Icon name="check" />{line}</li>)}</ul>
                    </div>
                    <p>Does that look like the right file? If more people sign up, add a newer download. Your answers so far are kept.</p>
                </>
            )}
        </>
    );
}

// ---------------------------------------------------------------- 7. finish

function FinishStep({ setup, requests, goTo }) {
    const { people, teams, gms } = setup;
    const { unrated } = findProblems(people);
    const names = openBuddies(requests).text;
    const gmCount = Object.keys(gms).length;
    const each = people.length / teams.length;
    const gmOf = (id) => people.find(p => gms[p.key] === id);
    const open = [
        unrated.length > 0 && ['review', `${count(unrated.length, 'player')} without a rating`, 'They count as 0 in the team averages until you rate them on the board.'],
        names && ['buddies', `Buddy names: ${names}`, 'Nobody is linked until you answer. What the player typed stays on their card.'],
        !people.some(p => p.isRef) && ['review', 'No referees marked', 'Nobody here has the referee role in this league, so auto-draft can’t spread them out.']
    ].filter(Boolean);

    return (
        <>
            <h2>{open.length ? 'Ready when you are' : 'Everything is settled'}</h2>
            <p>The {gmCount} GMs go on their teams and the other {people.length - gmCount} players go in the draft pool. Nothing is announced to anyone.</p>
            {open.length > 0 && (
                <section className="obi-setup-card obi-setup-later" aria-label="Still open">
                    <h3>Fine to leave for later</h3>
                    {open.map(([id, what, means]) => (
                        <div key={what} className="obi-setup-row">
                            <div className="obi-setup-who"><div className="obi-setup-name">{what}</div><div>{means}</div></div>
                            <button type="button" className="obi-setup-btn" aria-label={`Do it now: ${what}`} onClick={() => goTo(id)}>Do it now</button>
                        </div>
                    ))}
                </section>
            )}
            <section className="obi-setup-group" aria-label="Teams">
                <h3>{teams.length} teams of {Number.isInteger(each) ? each : `${Math.floor(each)} or ${Math.ceil(each)}`} players</h3>
                <ul className="obi-setup-final">
                    {teams.map(t => {
                        const gm = gmOf(t.id);
                        return (
                            <li key={t.id}>
                                <Jersey color={TEAM_COLORS[t.color]} />
                                <div>
                                    <div className="obi-setup-name">{t.name}</div>
                                    <div className="obi-setup-meta">{gm ? <PersonName person={gm} /> : 'GM by random draw'}</div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </section>
        </>
    );
}
