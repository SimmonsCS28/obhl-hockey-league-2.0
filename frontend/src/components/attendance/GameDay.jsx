import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { fullName, gmNote, groupOf, groupSkaters, longNight, positionText, reasonText, refusal, shortNight, suspensionTag, toReach, WORD } from '../../utils/attendance';
import { fmtGameDate, fmtGameTime, parseGameDate } from '../../utils/gameTime';
import HowToLink from '../admin/howto/HowToLink';
import { AnswerButtons, Icon, Note } from './parts';
import useOnReturn from './useOnReturn';

const GROUPS = [
    { key: 'NONE', name: 'No reply', icon: 'empty', empty: 'Everyone has answered.' },
    { key: 'OUT', name: 'Out', icon: 'cross', empty: 'Nobody is out.' },
    { key: 'GOING', name: 'Going', icon: 'check', empty: 'Nobody has said Going yet.' },
    { key: 'SUSPENDED', name: 'Suspended', icon: 'barred' },
];
const VIA = { GM: 'by GM', EMAIL: 'by email' };
const dayOf = game => fmtGameDate(game.startsAt, { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * Who is playing in each of a team's games, for its GM: one list, answered from the player's row.
 * Not there at all while the league has attendance off. `playerAnswers` goes up when the GM answers
 * for themselves somewhere else on the page, and `onAnswered` tells that place about changes here.
 */
export default function GameDay({ teamId, myPlayerId, playerAnswers = 0, onAnswered, onShown }) {
    const [view, setView] = useState(null); // { on, games, game, day }
    const [picked, setPicked] = useState(null);
    const [failed, setFailed] = useState(false);
    const [version, setVersion] = useState(0);
    const [open, setOpen] = useState(null);
    const [saving, setSaving] = useState(null);
    const [moved, setMoved] = useState(null); // { skater, from }, the last answer given here
    const [result, setResult] = useState(null); // { playerId, kind, choice, gameNight }, when it was not saved
    const landing = useRef(null);

    const refresh = useCallback(() => setVersion(n => n + 1), []);
    useOnReturn(refresh);

    useEffect(() => {
        let current = true;
        (async () => {
            try {
                const team = await api.getTeamAttendance(teamId);
                const game = team.games.find(g => g.gameId === picked) || team.games[0];
                const day = game ? await api.getGameDay(game.gameId, teamId) : null;
                if (!current) return;
                setView({ ...team, game, day });
                setFailed(false);
            } catch {
                if (current) setFailed(true);
            }
        })();
        return () => { current = false; };
    }, [teamId, picked, version, playerAnswers]);

    const shown = !!view?.on;
    useEffect(() => { onShown?.(shown); }, [shown, onShown]);
    // The buttons they used are gone, so put the keyboard and the screen reader where the player went.
    useEffect(() => { if (moved) landing.current?.focus({ preventScroll: true }); }, [moved]);

    if (!shown) return null;
    const { games, game, day } = view;

    const pick = gameId => {
        if (saving) return;
        setPicked(gameId); setOpen(null); setMoved(null); setResult(null);
    };
    const toggle = playerId => {
        if (saving) return;
        setOpen(open === playerId ? null : playerId); setMoved(null); setResult(null);
    };
    const setDay = next => setView(v => ({ ...v, day: next }));

    async function save(skater, choice) {
        try {
            setDay(await api.savePlayerAttendance(game.gameId, teamId, skater.playerId, { reply: choice, gameNight: day.gameNight }));
            return null;
        } catch (error) {
            if (error.status === 409 && error.body?.gameNight) {
                const kind = refusal(error.body, day.gameNight);
                refresh();
                return { kind, gameNight: error.body.gameNight };
            }
            // It may have been saved before the connection dropped, so look before saying it was not.
            const now = await api.getGameDay(game.gameId, teamId).catch(() => null);
            if (now) setDay(now);
            return now?.skaters.find(s => s.playerId === skater.playerId)?.reply === choice ? null : { kind: 'failed', choice };
        }
    }

    async function answer(skater, choice) {
        if (saving || skater.reply === choice) return;
        setSaving({ playerId: skater.playerId, choice }); setResult(null);
        const problem = await save(skater, choice);
        setSaving(null);
        setResult(problem && { ...problem, playerId: skater.playerId });
        if (problem?.kind === 'failed') return;
        setOpen(null);
        if (problem) return;
        setMoved({ skater, choice, from: groupOf(skater) });
        onAnswered?.();
    }

    const waiting = picked != null && game?.gameId !== picked;
    const groups = day && groupSkaters(day.skaters);
    const about = result && day?.skaters.find(s => s.playerId === result.playerId);
    const started = game && parseGameDate(game.startsAt) <= new Date();

    return (
        <section id="game-day" className="attendance-day" aria-label="Game day">
            <div className="attendance-day-head">
                <h3 className="attendance-title">Game day</h3>
                <HowToLink topic="attendance" />
            </div>
            {!games.length && <p className="attendance-day-line">No upcoming games. The next one shows here once it is scheduled.</p>}
            {games.length > 0 && <div className="attendance-chips" role="group" aria-label="Choose a game">
                {games.map(g => (
                    <button key={g.gameId} type="button" className="attendance-button attendance-chip" aria-pressed={g.gameId === (picked ?? game.gameId)}
                        onClick={() => pick(g.gameId)}>
                        <strong>{dayOf(g)}</strong><span>{g.opponent ? `vs ${g.opponent}` : 'vs TBD'}</span>
                    </button>
                ))}
            </div>}
            {failed && <p className="attendance-day-line" role="status">Couldn’t load who’s playing. <button type="button" className="attendance-button attendance-retry" onClick={refresh}>Try again</button></p>}
            {day && !(failed && waiting) && <div className={waiting ? 'attendance-day-body attendance-day-body--waiting' : 'attendance-day-body'} aria-busy={waiting}>
                <Headcount game={game} day={day} />
                {!day.open && <p className="attendance-day-line attendance-day-line--closed">
                    {started ? `The game started at ${fmtGameTime(game.startsAt)}, so answers are closed.` : 'Answers are closed for this game.'}
                </p>}
                {about && result.kind !== 'failed' && <div className="attendance-day-line"><Note {...gmNote(about, result, game)} /></div>}
                <div className="attendance-groups">
                    {GROUPS.filter(({ key }) => key !== 'SUSPENDED' || groups.SUSPENDED.length).map(group => {
                        const people = groups[group.key];
                        const ghost = moved && moved.from === group.key && group.key !== 'SUSPENDED';
                        return (
                            <section key={group.key} className="attendance-group" aria-label={`${group.name}: ${people.length}`}>
                                <h4 className={`attendance-group-title attendance-group-title--${group.key.toLowerCase()}`}>
                                    <Icon name={group.icon} weight={2.6} />{group.name}<span>{people.length}</span>
                                </h4>
                                {ghost && <div className={`attendance-ghost attendance-ghost--${moved.choice.toLowerCase()}`} ref={landing} tabIndex={-1}>
                                    <Icon name={moved.choice === 'GOING' ? 'check' : 'cross'} weight={2.6} />{fullName(moved.skater)} moved to {WORD[moved.choice]}
                                </div>}
                                {!people.length && !ghost && <p className="attendance-group-empty">{group.empty}</p>}
                                {people.map(skater => (
                                    <Skater key={skater.playerId} skater={skater} me={skater.playerId === myPlayerId} locked={!day.open}
                                        emails={day.emails} night={day.gameNight} open={open === skater.playerId} justNow={moved?.skater.playerId === skater.playerId}
                                        landing={moved?.from === 'SUSPENDED' && moved.skater.playerId === skater.playerId ? landing : null}
                                        saving={saving?.playerId === skater.playerId ? saving.choice : null}
                                        result={result?.kind === 'failed' && result.playerId === skater.playerId ? result : null}
                                        game={game} onToggle={() => toggle(skater.playerId)} onAnswer={choice => answer(skater, choice)} />
                                ))}
                            </section>
                        );
                    })}
                </div>
            </div>}
        </section>
    );
}

function Headcount({ game, day }) {
    const { going, name } = day.team;
    return (
        <div className="attendance-headcount">
            <div className="attendance-ours">
                <div className="attendance-when">{[dayOf(game), fmtGameTime(game.startsAt), game.rink].filter(Boolean).join(' · ')}</div>
                <div className="attendance-ours-line">
                    <strong>{going}</strong><span className="attendance-ours-name">{name} going</span>
                    <span className="attendance-ours-left">{toReach(going, day.needed, day.open)}</span>
                </div>
                <div className="attendance-slots" aria-hidden="true">
                    {Array.from({ length: day.needed }, (_, i) => <span key={i} className={i < going ? 'attendance-slot attendance-slot--filled' : 'attendance-slot'} />)}
                </div>
            </div>
            <div className="attendance-theirs">
                <strong>{day.opponent ? day.opponent.going : '–'}</strong>{day.opponent ? `${day.opponent.name} going` : 'Opponent not set yet'}
            </div>
        </div>
    );
}

function Skater({ skater, me, locked, emails, night, open, justNow, landing, saving, result, game, onToggle, onAnswer }) {
    const { suspension, reply, answeredVia } = skater;
    const tag = justNow ? 'Just now' : suspension ? suspensionTag(suspension) : reply ? VIA[answeredVia] : locked ? '' : 'Answer';
    const position = positionText(skater.position);
    // No reminder goes to them, so asking is up to the GM.
    const unasked = emails && !locked && !reply && (!skater.hasEmail ? 'No email on file' : skater.remindersOff && 'Reminders turned off');
    const row = <>
        <span className="attendance-number">{skater.jerseyNumber ?? '–'}</span>
        <span className="attendance-who">
            <span className="attendance-name">{fullName(skater)}{me && ' (you)'}</span>
            <span className="attendance-detail">
                {suspension ? `${reasonText(suspension.reason)}, ${shortNight(suspension.night)}${reply === 'OUT' ? ' · Said Out' : ''}` : [position, unasked].filter(Boolean).join(' · ')}
            </span>
        </span>
        <span className="attendance-tag">{tag}</span>
    </>;
    if (locked) return <div className="attendance-skater attendance-skater-line">{row}</div>;
    return (
        <div className={`attendance-skater${open ? ' attendance-skater--open' : justNow ? ' attendance-skater--new' : ''}`}>
            <button type="button" className="attendance-button attendance-skater-line" aria-expanded={open} onClick={onToggle} ref={landing}>
                {row}<Icon name={open ? 'up' : 'down'} />
            </button>
            {open && <div className="attendance-skater-answer">
                <AnswerButtons label={`Answer for ${fullName(skater)}, ${longNight(night)}`} reply={reply} saving={saving} retry={result?.choice}
                    suspended={!!suspension} onAnswer={onAnswer} />
                {result && <Note {...gmNote(skater, result, game)} />}
                {suspension && <p className="attendance-detail">Going isn&apos;t available while a player is suspended.</p>}
            </div>}
        </div>
    );
}
