import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSeason } from '../../contexts/SeasonContext';
import api from '../../services/api';
import {
    countGames, dayText, decisionResult, fullName, needsDecision, reasonText, rulesResult, rulesText, shortNight, standing,
    standingDetail, stillText, suspensionGroups,
} from '../../utils/attendance';
import { DEFAULT_LEAGUE, seasonForLeague } from '../../utils/leagueSelection';
import { Icon, Note } from '../attendance/parts';
import useOnReturn from '../attendance/useOnReturn';
import './AttendanceAdmin.css';

const keyOf = s => `${s.gameId}-${s.playerId}`;

/** Admins turn attendance on for a league here, and see and change who is suspended in each one. */
export default function AttendanceAdmin() {
    const [leagues, setLeagues] = useState([]);
    const [failed, setFailed] = useState(false);

    const load = useCallback(() => api.getAttendanceLeagues().then(list => {
        setLeagues(list);
        setFailed(false);
        return list;
    }), []);
    const reload = useCallback(() => { load().catch(() => setFailed(true)); }, [load]);
    useEffect(() => { reload(); }, [reload]);
    useOnReturn(reload);

    if (!leagues.length) {
        return failed
            ? <p role="status">Couldn’t load attendance. <button type="button" onClick={reload}>Try again</button></p>
            : <p role="status">Loading…</p>;
    }
    return (
        <div className="attendance-admin">
            <Switches leagues={leagues} setLeagues={setLeagues} load={load} />
            <Suspensions leagues={leagues} />
        </div>
    );
}

// The two switches each league has. `key` is where its state is in what the API sends.
const SWITCHES = [
    {
        key: 'on', label: 'Attendance', save: api.setLeagueAttendance, state: on => on ? 'Players can answer' : 'Hidden from everyone',
        confirm: ({ name, on, emails }) => on
            ? [`${name} players and GMs stop seeing attendance right away.`, `Answers already saved are kept.${emails ? ' Emails turn off too.' : ''}`]
            : [`${name} players see Going and Out for their upcoming games right away, and GMs see who’s coming.`, 'No emails go out until you turn on Emails.'],
    },
    {
        key: 'emails', label: 'Emails', save: api.setLeagueAttendanceEmails, state: on => on ? 'Reminders and GM alerts go out' : 'No emails go out',
        confirm: ({ name, emails }) => emails
            ? [`${name} stops getting reminders and GM alerts right away.`, 'Players can still answer on the site.']
            : [`Real emails start going out: reminders to ${name} players who haven’t answered, and alerts to their GMs.`,
                'Reminders go out from 10 AM the day before a game. GMs hear when a player goes Out in the last 3 hours.'],
    },
];

function Switches({ leagues, setLeagues, load }) {
    const [asking, setAsking] = useState(null); // { league, kind }
    const [saving, setSaving] = useState(null); // league code and which switch
    const [problem, setProblem] = useState(null); // { id, text }

    async function turn({ league, kind: { key, label, save } }) {
        const { code, name, [key]: on } = league;
        const id = `${code}-${key}`;
        setAsking(null); setSaving(id); setProblem(null);
        try {
            setLeagues(await save(code, !on));
        } catch {
            // It may have been saved before the connection dropped, so look before saying it was not.
            const list = await load().catch(() => null);
            if (list?.find(l => l.code === code)?.[key] !== !on) {
                setProblem({ id, text: `Couldn't turn ${on ? 'off' : 'on'} ${label.toLowerCase()} for ${name}. ${list ? `${key === 'on' ? "It's" : "They're"} still ${on ? 'on' : 'off'}. Try again.` : 'Reload the page to see where it stands.'}` });
            }
        }
        setSaving(null);
    }

    return (
        <section className="attendance-panel" aria-label="Attendance switches">
            <div className="attendance-panel-head">
                <h2 className="attendance-panel-title">Turn attendance on or off</h2>
                <p>Players mark Going or Out for their games, and GMs see who’s coming. Each league has its own switches, and a change takes effect right away.</p>
            </div>
            {leagues.map(league => (
                <div key={league.code} className="attendance-league">
                    <h3 className="attendance-league-name">{league.name}</h3>
                    <div className="attendance-league-settings">
                        {SWITCHES.map(kind => {
                            const id = `${league.code}-${kind.key}`;
                            return <Switch key={id} league={league} kind={kind} busy={saving === id} problem={problem?.id === id && problem.text}
                                onAsk={() => { if (!saving) { setProblem(null); setAsking({ league, kind }); } }} />;
                        })}
                    </div>
                </div>
            ))}
            {asking && <Confirm {...asking} onYes={() => turn(asking)} onCancel={() => setAsking(null)} />}
        </section>
    );
}

function Switch({ league, kind: { key, label, state }, busy, problem, onAsk }) {
    const on = league[key];
    const blocked = key === 'emails' && !league.on;
    return (
        <div className="attendance-league-setting">
            <button type="button" role="switch" aria-checked={on} aria-label={`${label} for ${league.name}`} aria-busy={busy} disabled={blocked}
                className={`attendance-button attendance-switch${on ? ' attendance-switch--on' : ''}`} onClick={onAsk}>
                <span className="attendance-switch-track" aria-hidden="true">
                    <span className="attendance-switch-knob">{busy ? <Icon name="busy" size={15} weight={3.4} /> : on && <Icon name="check" size={15} weight={3.4} />}</span>
                </span>
                <span>
                    <span className="attendance-switch-word">{busy ? label : `${label}: ${on ? 'On' : 'Off'}`}</span>
                    <span className="attendance-muted">{busy ? `Turning ${on ? 'off' : 'on'}…` : blocked ? 'Turn on attendance first' : state(on)}</span>
                </span>
            </button>
            {problem && <Note tone="bad" text={problem} />}
        </div>
    );
}

function Confirm({ league, kind, onYes, onCancel }) {
    const on = league[kind.key];
    const [what, more] = kind.confirm(league);
    const dialog = useRef(null);
    // The browser keeps the keyboard inside, and puts it back on the switch if the box is closed before it is removed.
    useLayoutEffect(() => {
        const box = dialog.current;
        box.showModal();
        return () => box.close();
    }, []);
    return (
        <dialog ref={dialog} className="attendance-confirm" aria-labelledby="attendance-confirm-title" onCancel={e => { e.preventDefault(); onCancel(); }}>
            <h2 id="attendance-confirm-title">Turn {on ? 'off' : 'on'} {kind.label.toLowerCase()} for {league.name}?</h2>
            <p>{what}</p>
            <p className="attendance-confirm-more">{more}</p>
            <div className="attendance-actions">
                <button type="button" className="attendance-button attendance-main" onClick={onYes}>Turn {on ? 'off' : 'on'} for {league.name}</button>
                <button type="button" className="attendance-button attendance-cancel" onClick={onCancel}>Cancel</button>
            </div>
        </dialog>
    );
}

const GROUPS = [
    { key: 'decide', name: 'Needs a decision', icon: 'alert' },
    { key: 'serving', name: 'Serving', icon: 'barred' },
    { key: 'finished', name: 'Finished', icon: 'check' },
];

function Suspensions({ leagues }) {
    const { seasons, memberships, selectedSeason, setSelectedSeasonId } = useSeason();
    const [lists, setLists] = useState({}); // league code -> its suspensions, or null when they did not load
    const [open, setOpen] = useState(null);
    const [fresh, setFresh] = useState(null);
    const [focus, setFocus] = useState(null); // whose Change button gets the keyboard back
    const button = useRef(null);
    const code = selectedSeason?.leagueCode || DEFAULT_LEAGUE;
    const league = leagues.find(l => l.code === code);
    const codes = leagues.map(l => l.code).join();

    // Every league's list, because a tab says when someone in it is waiting for a decision.
    const load = useCallback(which => Promise.all(which.map(async c => {
        const list = await api.getSuspensions(c).catch(() => null);
        setLists(all => ({ ...all, [c]: list }));
        return list;
    })), []);
    const reload = useCallback(() => { load(codes.split(',')); }, [load, codes]);
    useEffect(() => { reload(); }, [reload]);
    useOnReturn(reload);
    useEffect(() => { if (focus) button.current?.focus(); }, [focus]);

    const show = c => {
        const season = seasonForLeague(seasons, c, selectedSeason, memberships);
        if (season) setSelectedSeasonId(season.id);
        setOpen(null); setFresh(null);
    };
    const close = s => { setOpen(null); setFocus({ key: keyOf(s) }); };

    /** Returns what to say when the decision was not saved, or null once it was. */
    async function decide(s, games) {
        try {
            await api.decideSuspension(s, games);
        } catch (error) {
            const [list] = await load([code]);
            const now = list?.find(x => keyOf(x) === keyOf(s)) || s;
            const reason = error.status >= 400 && error.status < 500 && error.body?.error;
            return `Couldn't save that. ${reason ? `${reason} ` : ''}${stillText(now)}${reason ? '' : ' Try again.'}`;
        }
        await load([code]);
        setFresh(keyOf(s));
        close(s);
        return null;
    }

    const list = lists[code];
    const groups = list && suspensionGroups(list);
    return (
        <section className="attendance-panel" aria-label="Suspensions">
            <div className="attendance-panel-head">
                <h2 className="attendance-panel-title">Suspensions</h2>
                <p>The site works these out from the penalties saved in live scoring. Change one when the league decides something different.</p>
                <div className="attendance-tabs" role="group" aria-label="League">
                    {leagues.map(l => {
                        const waiting = (lists[l.code] || []).filter(s => !s.over && needsDecision(s)).length;
                        return (
                            <button key={l.code} type="button" className="attendance-button attendance-tab" aria-pressed={l.code === code}
                                aria-label={waiting ? `${l.name}, ${waiting} to decide` : l.name}
                                disabled={!seasonForLeague(seasons, l.code, null, memberships)} onClick={() => show(l.code)}>
                                <span className="attendance-tab-long">{l.name}</span><span className="attendance-tab-short">{l.code}</span>
                                {waiting > 0 && <span className="attendance-badge">{waiting} to decide</span>}
                            </button>
                        );
                    })}
                </div>
            </div>
            {list === undefined && <p className="attendance-panel-line" role="status">Loading…</p>}
            {list === null && <p className="attendance-panel-line" role="status">Couldn’t load the suspensions. <button type="button" className="attendance-button attendance-retry" onClick={reload}>Try again</button></p>}
            {list?.length === 0 && <p className="attendance-panel-line">Nobody in {league?.name || 'this league'} is suspended.</p>}
            {groups && GROUPS.filter(g => groups[g.key].length).map(g => (
                <section key={g.key} aria-label={g.name}>
                    <h3 className={`attendance-list-title attendance-list-title--${g.key}`}><Icon name={g.icon} weight={2.6} />{g.name}<span>{groups[g.key].length}</span></h3>
                    {groups[g.key].map(s => {
                        const key = keyOf(s);
                        return <Row key={key} s={s} open={open === key} fresh={fresh === key} button={focus?.key === key ? button : null}
                            onOpen={() => { setOpen(key); setFresh(null); }} onClose={() => close(s)} onDecide={games => decide(s, games)} />;
                    })}
                </section>
            ))}
        </section>
    );
}

function Row({ s, open, fresh, button, onOpen, onClose, onDecide }) {
    const waiting = !s.over && needsDecision(s);
    const name = fullName(s);
    const standingId = `attendance-standing-${keyOf(s)}`;
    return (
        <div className={`attendance-suspension${open ? ' attendance-suspension--open' : fresh ? ' attendance-suspension--new' : ''}`}>
            <div className="attendance-suspension-line">
                <div className="attendance-suspension-who">
                    <div className="attendance-name">{name}</div>
                    <div className="attendance-muted">{s.team || 'No team'}</div>
                </div>
                <div className="attendance-suspension-why">
                    <div>{reasonText(s.reason)}</div>
                    <div className="attendance-muted">{dayText(s.night)}</div>
                </div>
                <div className="attendance-suspension-standing" id={standingId}>
                    {s.games > 0 && s.games <= 8 && <div className="attendance-served" aria-hidden="true">
                        {Array.from({ length: s.games }, (_, i) => <span key={i} className={i < s.served ? 'attendance-served-game attendance-served-game--done' : 'attendance-served-game'} />)}
                    </div>}
                    <strong>{standing(s)}</strong>
                    <div className="attendance-muted">{fresh && 'Changed just now. '}{standingDetail(s)}</div>
                </div>
                <button type="button" ref={button} className="attendance-button attendance-change" aria-expanded={open} aria-describedby={standingId}
                    aria-label={waiting ? `Decide how long ${name} is suspended` : `Change ${name}’s suspension`} onClick={onOpen}>
                    {waiting ? 'Decide' : 'Change'}
                </button>
            </div>
            {open && <Decision s={s} name={name} onDecide={onDecide} onClose={onClose} />}
        </div>
    );
}

const RULES = 'rules';

function Decision({ s, name, onDecide, onClose }) {
    const [pick, setPick] = useState(s.games); // a number of games, null when nothing is chosen yet, or RULES
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState(null);
    const panel = useRef(null);
    useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);

    const byRules = pick === RULES;
    const same = pick === s.games;
    const games = byRules ? s.ruleGames : pick;
    const choose = next => { if (!saving) { setPick(next); setProblem(null); } };
    const saveText = saving ? 'Saving…' : pick === null ? 'Choose a number' : same ? `No change for ${name}` : byRules ? `Use the rules for ${name}`
        : pick === 0 ? `Lift ${name}’s suspension` : `Suspend ${name} for ${countGames(pick)}`;

    async function save() {
        setSaving(true); setProblem(null);
        const failure = await onDecide(byRules ? null : pick);
        if (!failure) return; // saved, and this panel is gone
        setProblem(failure);
        setSaving(false);
    }

    return (
        <div className="attendance-decision" ref={panel} tabIndex={-1} role="group" aria-label={`How many games should ${name} miss?`}>
            <h4>How many games should {name} miss?</h4>
            <div className="attendance-stepper-line">
                <div className="attendance-stepper">
                    <button type="button" className="attendance-button" aria-label="One game fewer" disabled={pick === 0}
                        onClick={() => choose(Number.isInteger(pick) ? pick - 1 : 0)}><Icon name="minus" size={22} weight={2.6} /></button>
                    <strong aria-live="polite">{games ?? '–'}</strong>
                    <button type="button" className="attendance-button" aria-label="One game more" disabled={pick === 99}
                        onClick={() => choose(Number.isInteger(pick) ? pick + 1 : 1)}><Icon name="plus" size={22} weight={2.6} /></button>
                </div>
                <span>{games === 1 ? 'game' : 'games'} after {shortNight(s.night)}</span>
            </div>
            <p className="attendance-decision-result" role="status">{byRules ? rulesResult(s) : pick === null ? '' : decisionResult(s, pick)}</p>
            {problem && <Note tone="bad" text={problem} />}
            <div className="attendance-actions">
                <button type="button" className="attendance-button attendance-main" disabled={saving || same} onClick={save}>{saveText}</button>
                <button type="button" className="attendance-button attendance-cancel" disabled={saving} onClick={onClose}>Cancel</button>
            </div>
            {s.decidedByLeague && !byRules && <button type="button" className="attendance-button attendance-rules" onClick={() => choose(RULES)}>
                Go back to what the rules say: {rulesText(s)}
            </button>}
        </div>
    );
}
