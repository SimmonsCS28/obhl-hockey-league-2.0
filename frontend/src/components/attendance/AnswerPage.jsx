import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../services/api';
import { fullName, linkFoot, linkHeading, longNight, playerNote, refusal } from '../../utils/attendance';
import { fmtGameTime } from '../../utils/gameTime';
import { AnswerButtons, Club, Icon, Note } from './parts';
import useOnReturn from './useOnReturn';

/**
 * What a reminder email links to: one player's answer for one game, without signing in. Opening it
 * saves nothing, because some mail programs open links by themselves.
 */
export default function AnswerPage() {
    const [params] = useSearchParams();
    const link = useMemo(() => ({ game: params.get('game'), player: params.get('player'), code: params.get('code') }), [params]);
    const [view, setView] = useState(null); // { firstName, lastName, game }
    const [failed, setFailed] = useState(null); // 'broken', or 'offline' when it may still work
    const [saving, setSaving] = useState(null);
    const [result, setResult] = useState(null);
    const [justSaved, setJustSaved] = useState(false);

    const load = useCallback(() => api.getLinkedAttendance(link).then(next => {
        setView(next);
        setFailed(null);
        return next;
    }), [link]);
    const reload = useCallback(() => {
        load().then(() => { setResult(null); setJustSaved(false); }, error => setFailed(isBroken(error) ? 'broken' : 'offline'));
    }, [load]);
    useEffect(() => { reload(); }, [reload]);
    useOnReturn(reload);

    async function save(choice) {
        try {
            setView(await api.saveLinkedAttendance(link, { reply: choice, gameNight: view.game.gameNight }));
            return null;
        } catch (error) {
            if (error.status === 409 && error.body?.gameNight) {
                const kind = refusal(error.body, view.game.gameNight);
                const { reply, gameNight, open, suspension } = error.body;
                setView({ ...view, game: { ...view.game, reply, gameNight, open, suspension, movedFrom: null } });
                // The date, time or rink may be new too.
                await load().catch(() => {});
                return kind === 'suspended' ? null : { kind };
            }
            if (isBroken(error)) { setFailed('broken'); return null; }
            // It may have been saved before the connection dropped, so look before saying it was not.
            const now = await load().catch(() => null);
            return now?.game.reply === choice ? null : { kind: 'failed', choice };
        }
    }

    async function answer(choice) {
        if (saving || view.game.reply === choice) return;
        setSaving(choice); setJustSaved(false);
        const problem = await save(choice);
        setResult(problem); setSaving(null); setJustSaved(!problem);
    }

    if (failed === 'broken') {
        return (
            <Page>
                <h1>This link doesn&apos;t work anymore</h1>
                <p>It may be from an old email. Sign in to answer for your upcoming games.</p>
                <SignIn className="attendance-page-main" signedOut="Sign in" signedIn="Go to your dashboard" />
            </Page>
        );
    }
    if (!view) {
        return <Page>{failed ? <p role="status">Couldn’t load this game. <button type="button" className="attendance-button attendance-retry" onClick={reload}>Try again</button></p> : <p role="status">Loading…</p>}</Page>;
    }
    const { game, firstName } = view;
    const mine = game.home?.id === game.teamId ? game.home : game.away;
    const note = playerNote(game, result);
    const foot = result?.kind !== 'closed' && linkFoot(game, justSaved);
    return (
        <Page>
            <h1 aria-live="polite">{linkHeading(game, firstName)}</h1>
            <p className="attendance-page-who">Answering for {[fullName(view), mine?.name].filter(Boolean).join(', ')}</p>
            <div className="attendance-page-game">
                <div className="attendance-matchup"><Club club={game.home} link={false} /><span className="attendance-vs">vs</span><Club club={game.away} link={false} /></div>
                <div>{longNight(game.gameNight)} at {fmtGameTime(game.startsAt)}</div>
                {game.rink && <div className="attendance-page-who">{game.rink}</div>}
            </div>
            {note && <Note {...note} />}
            {game.open && <AnswerButtons size="page" label={`Your answer for ${longNight(game.gameNight)}`} reply={game.reply} saving={saving}
                retry={result?.choice} suspended={!!game.suspension} onAnswer={answer} />}
            {foot && <p className="attendance-page-foot">{foot}</p>}
            <SignIn className="attendance-page-more" signedOut="Sign in to see all your games" signedIn="See all your games" icon />
        </Page>
    );
}

/** The link itself is refused. Anything else, such as no connection, can pass. */
const isBroken = error => error.status >= 400 && error.status < 500 && error.status !== 409;

function Page({ children }) {
    return <div className="attendance-page"><section className="attendance-page-card">{children}</section></div>;
}

function SignIn({ className, signedOut, signedIn, icon }) {
    const { isAuthenticated } = useAuth();
    return (
        <Link className={className} to={isAuthenticated ? '/dashboard' : '/'} state={isAuthenticated ? undefined : { openLogin: true }}>
            {isAuthenticated ? signedIn : signedOut}{icon && <Icon name="next" />}
        </Link>
    );
}
