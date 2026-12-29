import { useEffect, useRef, useState } from 'react';

import draftSkateApi from '../../../services/draftSkateApi';
import leagueDraftApi from '../../../services/leagueDraftApi';
import { copyText } from '../../../utils/copyText';
import { TEAM_COLOR_NAMES } from './draftLayout';
import { count, fullName, listOf, REGISTRATION_FILE_TYPES } from './draftSetup';
import { ageOf, here, savedSay, sharedJerseys, whyNot, withPending } from './draftSkate';
import HowToLink from '../howto/HowToLink';
import DraftModal from './DraftModal';
import { CommissionersOnly, CountedHeading, DropBox, Icon, JerseyTile, LeaguePicker, Notice, PersonName } from './DraftSetupParts';
import { useLiveSheet } from './useLiveSheet';
import './DraftBoard.css';
import './DraftSetup.css';
import './DraftSkate.css';

const linkTo = (query) => `${window.location.origin}/draft/skate?${query}`;

/**
 * The commissioner's side of the draft skate: who is new, what they wear, who is not there, and how
 * far each GM is. The GMs rate on a page of their own, behind a link.
 */
export default function DraftSkatePage() {
    const [leagues, setLeagues] = useState(null);
    const [league, setLeague] = useState(null);
    const [error, setError] = useState('');
    const [asking, setAsking] = useState(null);   // {title, text, yes, no, onYes}

    useEffect(() => {
        leagueDraftApi.leagues()
            .then(found => { setLeagues(found); if (found.length === 1) setLeague(found[0]); })
            .catch(err => setError(err.message));
    }, []);

    return (
        <div className="obi-draft-root is-setup">
            <div className="obi-setup obi-skate">
                {!league && (
                    <div className="obi-setup-page">
                        {error && <Notice kind="stop" flag="That didn’t load" title="Your leagues could not be loaded">{error}</Notice>}
                        {!error && !leagues && <p>Loading your leagues…</p>}
                        {leagues?.length === 0 && <CommissionersOnly title="Only a league’s commissioner can run its draft skate" />}
                        {leagues?.length > 1 && (
                            <div className="obi-setup-group">
                                <h2>Which league is skating?</h2>
                                <LeaguePicker leagues={leagues} league={null} onPick={setLeague} />
                            </div>
                        )}
                    </div>
                )}
                {league && <LeagueSkate key={league.id} league={league} ask={setAsking} onOther={leagues.length > 1 ? () => setLeague(null) : null} />}
            </div>

            {/* Outside .obi-setup: a container query makes that box the frame for anything position: fixed. */}
            {asking && (
                <DraftModal
                    title={asking.title}
                    destructive
                    onClose={() => setAsking(null)}
                    footer={<>
                        <button type="button" className="obi-setup-btn" data-autofocus onClick={() => setAsking(null)}>{asking.no}</button>
                        <button type="button" className="obi-setup-btn is-danger" onClick={() => { setAsking(null); asking.onYes(); }}>{asking.yes}</button>
                    </>}
                >
                    <p className="obi-setup-modal-text">{asking.text}</p>
                </DraftModal>
            )}
        </div>
    );
}

function LeagueSkate({ league, ask, onOther }) {
    const { doc: skate, pending, error, change, run } = useLiveSheet({
        load: () => draftSkateApi.current(league.id).then(r => r.skate),
        save: (edits, doc) => draftSkateApi.editRookies(doc.id, edits)
    });
    const [reading, setReading] = useState(false);
    const [added, setAdded] = useState(null);   // what a newer file changed, right after it was read
    const inputRef = useRef(null);
    const choose = () => inputRef.current.click();

    const addFile = async (file) => {
        if (!file) return;
        const first = !skate;
        setReading(true);
        setAdded(null);
        await run(async () => {
            const read = await draftSkateApi.addFile(league.id, file);
            if (!first) setAdded(read);
            return read.skate;
        });
        setReading(false);
    };

    return (
        <>
            <div className="obi-setup-band">
                <strong>{league.name} draft skate</strong>
                {onOther && <button type="button" className="obi-setup-link" onClick={onOther}>Another league</button>}
                <HowToLink topic="draft-skate" />
                <span className="obi-setup-saved" role="status">{skate ? savedSay(pending, error) : ''}</span>
            </div>
            <div className="obi-setup-page">
                <input ref={inputRef} type="file" accept={REGISTRATION_FILE_TYPES} hidden onChange={(e) => { addFile(e.target.files[0]); e.target.value = ''; }} />
                {error && <Notice kind="stop" flag={error.stays || skate ? 'That didn’t work' : 'That didn’t load'}>{whyNot(error)}</Notice>}
                {skate === undefined && !error && <p>Looking for a draft skate…</p>}
                {skate === null && (
                    <>
                        <h2>Start a draft skate</h2>
                        <p>
                            Add the DaySmart registration file. Only the players who answered <strong>Yes</strong> to “New to the league?” are
                            put on the sheet. After that you hand out jerseys and send the GMs a link.
                        </p>
                        {reading ? <p role="status">Reading the file…</p> : <DropBox onChoose={choose} onFile={addFile} />}
                    </>
                )}
                {skate && (
                    <>
                        {added && (
                            <Notice kind="good" title={added.added ? `${count(added.added, 'new player')} added` : 'Nobody new in this file'}>
                                Jerseys and ratings are kept.
                                {added.missing > 0 && ` ${count(added.missing, 'player')} on the sheet ${added.missing === 1 ? 'isn’t' : 'aren’t'} in this file. Take them out below if they aren’t coming.`}
                            </Notice>
                        )}
                        <GmPages skate={skate} ask={ask} run={run} />
                        <Rookies skate={skate} pending={pending} change={change} ask={ask} run={run} />
                        <div className="obi-setup-card obi-setup-file obi-skate-file">
                            <Icon name="file" size={26} weight={1.9} />
                            <span className="obi-setup-name">{skate.fileName}</span>
                            <button type="button" className="obi-setup-btn" disabled={reading} onClick={choose}>{reading ? 'Reading the file…' : 'Use a newer file'}</button>
                        </div>
                        <p>
                            When you set up the {league.name} draft, its <strong>Registration</strong> step offers these ratings. Jerseys don’t go
                            to the draft. This page starts over once that draft is finalized.
                        </p>
                        <div>
                            <button type="button" className="obi-setup-btn is-danger" onClick={() => ask({
                                title: `Discard the ${league.name} draft skate?`,
                                text: 'The players, the jerseys and every GM’s ratings are thrown away, and the links stop working. You can’t get them back.',
                                no: 'Keep it',
                                yes: 'Discard the draft skate',
                                onYes: () => { setAdded(null); run(() => draftSkateApi.discard(skate.id).then(() => null)); }
                            })}>
                                Discard this draft skate
                            </button>
                        </div>
                    </>
                )}
            </div>
        </>
    );
}

function CopyButton({ text, children, ...rest }) {
    const [said, setSaid] = useState('');
    useEffect(() => {
        if (!said) return undefined;
        const timer = setTimeout(() => setSaid(''), 2500);
        return () => clearTimeout(timer);
    }, [said]);
    return (
        <button type="button" className="obi-setup-btn" {...rest} onClick={async () => setSaid(await copyText(text) ? 'Copied' : 'Copying is blocked')}>
            {said || children}
        </button>
    );
}

/** The link for the GMs, and how far everybody who opened it is. */
function GmPages({ skate, ask, run }) {
    const { gms } = skate;
    const toRate = here(skate.rookies).length;
    const link = linkTo(`join=${skate.joinToken}`);
    return (
        <section className="obi-setup-group" aria-label="GMs">
            <h2>Send this to the GMs</h2>
            <p>Every GM opens the same link and types their name. Each gets a page of their own, so nobody can change another GM’s ratings. No sign-in is needed.</p>
            <div className="obi-skate-link">
                <input className="obi-setup-field" readOnly value={link} aria-label="Link for the GMs" onFocus={(e) => e.target.select()} />
                <CopyButton text={link}>Copy the link</CopyButton>
                <a className="obi-setup-link" href={link} target="_blank" rel="noreferrer">Open it</a>
                <button type="button" className="obi-setup-link" onClick={() => ask({
                    title: 'Replace the link?',
                    text: 'The link you sent before stops working for anybody new. GMs who already have a page keep it.',
                    no: 'Keep the link',
                    yes: 'Replace it',
                    onYes: () => run(() => draftSkateApi.replaceLink(skate.id))
                })}>
                    Replace it
                </button>
            </div>
            {gms.length > 0 && (
                <>
                    <CountedHeading title={count(gms.length, 'GM page')} left={gms.filter(g => !g.finalizedAt).length} word="not finalized" />
                    <ul className="obi-setup-card obi-skate-list">
                        {gms.map(gm => (
                            <li key={gm.id} className="obi-setup-row">
                                <div className="obi-setup-who">
                                    <div className="obi-setup-name">{gm.name}</div>
                                    <div className={`obi-setup-meta ${gm.finalizedAt ? 'is-final' : ''}`}>{gm.finalizedAt && 'Finalized · '}{gm.rated} of {toRate} rated</div>
                                </div>
                                {gm.finalizedAt && <button type="button" className="obi-setup-btn is-plain" aria-label={`Reopen ${gm.name}’s page`} onClick={() => run(() => draftSkateApi.reopenGm(skate.id, gm.id))}>Reopen</button>}
                                <CopyButton text={linkTo(`page=${gm.token}`)} aria-label={`Copy ${gm.name}’s own link`} title="For a GM who lost their page">Copy their link</CopyButton>
                                <button type="button" className="obi-setup-x" aria-label={`Remove ${gm.name}’s page`} onClick={() => ask({
                                    title: `Remove ${gm.name}’s page?`,
                                    text: `Their page stops working and their ${count(gm.rated, 'rating')} no longer ${gm.rated === 1 ? 'counts' : 'count'}. You can’t get them back.`,
                                    no: 'Keep it',
                                    yes: 'Remove the page',
                                    onYes: () => run(() => draftSkateApi.removeGm(skate.id, gm.id))
                                })}>
                                    <Icon name="x" />
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}

function Rookies({ skate, pending, change, ask, run }) {
    const rookies = withPending(skate.rookies, pending);
    const shared = sharedJerseys(rookies);
    const unfinished = here(rookies).filter(r => !r.jerseyColor || !r.jerseyNumber);
    const bare = unfinished.length;
    const alike = Object.keys(shared).length;
    const absent = rookies.length - here(rookies).length;
    // Says which half of the jersey is missing, so picking colors visibly counts for something.
    const missing = unfinished.every(r => r.jerseyColor) ? 'without a number'
        : unfinished.every(r => r.jerseyNumber) ? 'without a color'
            : 'without a full jersey';
    return (
        <section className="obi-setup-group" aria-label="New players">
            <CountedHeading title={`${count(rookies.length, 'new player')}${absent ? `, ${absent} absent` : ''}`} left={bare || alike} word={bare ? missing : 'in the same jersey'} />
            <p>Give everybody a jersey before the skate. It shows on the GMs’ pages within a few seconds. Tick <strong>Absent</strong> for whoever isn’t there.</p>
            <ul className="obi-setup-card obi-skate-list">
                {rookies.map(r => (
                    <li key={r.id} className={`obi-setup-row obi-skate-rookie ${r.absent ? 'is-absent' : ''}`}>
                        <JerseyTile rookie={r} />
                        <div className="obi-setup-who">
                            <div className="obi-setup-name"><PersonName person={r} /></div>
                            <div className="obi-setup-meta">{[r.position, ageOf(r), r.addedBy && `added at the skate by ${r.addedBy}`, r.average && !r.absent && `average ${r.average} from ${count(r.ratings, 'GM')}`].filter(Boolean).join(' · ')}</div>
                            {shared[r.id] && <div className="obi-setup-ask">Same jersey as {listOf(shared[r.id].map(fullName))}</div>}
                        </div>
                        <div className="obi-skate-jersey">
                            <select className={`obi-setup-field ${r.jerseyColor ? '' : 'is-empty'}`} aria-label={`Jersey color for ${fullName(r)}`} value={r.jerseyColor}
                                onChange={(e) => change(r.id, { jerseyColor: e.target.value })}>
                                <option value="">Color</option>
                                {TEAM_COLOR_NAMES.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <input className={`obi-setup-field ${r.jerseyNumber ? '' : 'is-empty'}`} inputMode="numeric" autoComplete="off" placeholder="Number" maxLength={3}
                                aria-label={`Jersey number for ${fullName(r)}`} value={r.jerseyNumber}
                                onChange={(e) => change(r.id, { jerseyNumber: e.target.value.replace(/\D/g, '') })} />
                            <label className="obi-setup-tick">
                                <input type="checkbox" checked={r.absent} aria-label={`${fullName(r)} is absent`} onChange={(e) => change(r.id, { absent: e.target.checked })} />
                                Absent
                            </label>
                            <button type="button" className="obi-setup-x" aria-label={`Take ${fullName(r)} off the sheet`} onClick={() => ask({
                                title: `Take ${fullName(r)} off the sheet?`,
                                text: `${r.ratings ? 'Their ratings go too. ' : ''}If they just aren’t at the skate, tick Absent instead.`,
                                no: 'Keep them',
                                yes: 'Take them off',
                                onYes: () => run(() => draftSkateApi.removeRookie(skate.id, r.id))
                            })}>
                                <Icon name="x" />
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
