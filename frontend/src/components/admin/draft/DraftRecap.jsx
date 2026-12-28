import { useLayoutEffect, useRef, useState } from 'react';
import DraftFixPlan from './DraftFixPlan';
import DraftModal from './DraftModal';
import { TOP_RATING } from './autoDraft';
import { CONCERN_SECTIONS, boardEvenness, recapItems, repeatTeammates, teamNumbers } from './boardReview';
import { bothAsked } from './pastTeams';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const span = (range, digits = 0) => {
    if (!range) return '–';
    const low = range.min.toFixed(digits);
    const high = range.max.toFixed(digits);
    return low === high ? low : `${low} to ${high}`;
};

const average = (value) => (value === null ? '–' : value.toFixed(1));

function Measure({ label, value }) {
    return (
        <div className="obi-draft-recap-measure">
            <span className="obi-draft-recap-value">{value}</span>
            <span className="obi-draft-recap-label">{label}</span>
        </div>
    );
}

/** The strip above the board while an auto-draft is the last thing that happened to it. */
export function AutoDraftBar({ open, onRetry, onRecap, onDismiss }) {
    return (
        <div className="obi-draft-selbar is-auto" role="status" aria-live="polite">
            <span className="obi-draft-selbar-tag">Auto-draft</span>
            <span className="obi-draft-autobar-text">
                Every team is filled. {open === 0 ? 'Nothing is left to check.' : `The recap has ${plural(open, 'thing')} to check.`}
                {' '}Undo takes it all back.
            </span>
            <button type="button" className="obi-draft-btn" onClick={onRetry}>Try another mix</button>
            <button type="button" className="obi-draft-btn is-primary" onClick={onRecap}>Auto-draft recap</button>
            <button type="button" className="obi-draft-msg-x" onClick={onDismiss} aria-label="Dismiss">✕</button>
        </div>
    );
}

function Concern({ item, onMark, onShow, onFix }) {
    const canFix = item.fixable && !item.done && !item.ignored;
    const state = item.ignored ? 'is-ignored' : item.done ? 'is-done' : '';
    return (
        <li className={`obi-draft-concern ${state}`}>
            <label className="obi-draft-concern-label">
                <input
                    type="checkbox"
                    checked={item.done}
                    disabled={item.fixed || item.ignored}
                    onChange={(e) => onMark([item.id], e.target.checked ? 'done' : null)}
                />
                <span className="obi-draft-concern-text">
                    <span className="obi-draft-concern-title">
                        {item.title}
                        {item.fixed && !item.ignored && <span className="obi-draft-concern-tag is-fixed">Fixed on the board</span>}
                        {item.isNew && !item.done && !item.ignored && <span className="obi-draft-concern-tag">New since the auto-draft</span>}
                    </span>
                    {/* Once it is fixed the detail describes how things were, which reads as wrong. */}
                    {!item.fixed && <span className="obi-draft-concern-detail">{item.detail}</span>}
                </span>
            </label>
            {item.show && (
                <button type="button" className="obi-draft-btn is-quiet" onClick={() => onShow(item.show)} aria-label={`Show on the board: ${item.title}`}>
                    Show
                </button>
            )}
            {canFix && (
                <button type="button" className="obi-draft-btn is-quiet" onClick={() => onFix(item)} aria-label={`Fix: ${item.title}`}>
                    Fix
                </button>
            )}
            <button
                type="button"
                className="obi-draft-btn is-quiet"
                aria-pressed={item.ignored}
                aria-label={`${item.ignored ? 'Stop ignoring' : 'Ignore'}: ${item.title}`}
                onClick={() => onMark([item.id], item.ignored ? null : 'ignored')}
            >
                {item.ignored ? 'Ignored' : 'Ignore'}
            </button>
        </li>
    );
}

/**
 * What an auto-draft came to, and the list of what may still need a person.
 *
 * It opens by itself after every auto-draft and can be opened again for the rest of the draft.
 * The numbers and the wording follow the board as it is now, so moving somebody shows up here;
 * the list itself is the auto-draft's, so nothing disappears before it has been dealt with.
 *
 * Fixing swaps this window for the plan and back again, so the swaps are always seen first.
 */
export default function DraftRecap({
    recap, playerPool, teams, buddyPickMap, onMark, onShow, onFix, onRetry, onTakeBack, onClose
}) {
    const [fixing, setFixing] = useState(null);   // the one item being fixed, or 'all'
    const [fixed, setFixed] = useState(null);     // what the last fix did, in words
    const listRef = useRef(null);
    const scrolledTo = useRef(0);
    const { items, open } = recapItems(recap, playerPool, teams, buddyPickMap);

    // Coming back from the plan lands where the operator was in the list, not at the top.
    useLayoutEffect(() => {
        const body = listRef.current?.closest('.obi-draft-modal-body');
        if (!fixing && body) body.scrollTop = scrolledTo.current;
    }, [fixing]);

    const planFix = (what) => {
        scrolledTo.current = listRef.current.closest('.obi-draft-modal-body').scrollTop;
        setFixed(null);
        setFixing(what);
    };

    if (fixing) {
        return (
            <DraftFixPlan
                items={fixing === 'all' ? items.filter(c => !c.done && !c.ignored) : [fixing]}
                single={fixing !== 'all'}
                recap={recap}
                playerPool={playerPool}
                teams={teams}
                buddyPickMap={buddyPickMap}
                onApply={(moves, count) => {
                    onFix(moves);
                    setFixed(`Made ${count}. Undo on the board takes ${count.startsWith('1 ') ? 'it' : 'them'} back.`);
                    scrolledTo.current = 0;
                    setFixing(null);
                }}
                onBack={() => setFixing(null)}
            />
        );
    }

    const even = boardEvenness(teams);
    const rows = teamNumbers(teams).sort((a, b) => a.team.id - b.team.id);
    const repeats = recap.history && repeatTeammates(teams, recap.history).filter(r => !bothAsked(buddyPickMap, r.key)).length;
    const placed = rows.reduce((sum, r) => sum + r.size, 0);
    const flagged = (id, ...keys) => keys.some(key => items.some(
        c => c.id === `team:${id}:${key}` && !c.fixed && !c.done && !c.ignored
    ));
    const cell = (value, isFlagged) => <td className={isFlagged ? 'is-flagged' : undefined}>{value}</td>;

    const retry = (e) => {
        // The window stays open for the new mix, so it has to start from the top again.
        const body = e.currentTarget.closest('.obi-draft-modal').querySelector('.obi-draft-modal-body');
        onRetry();
        setFixed(null);
        body.scrollTop = 0;
    };

    return (
        <DraftModal
            title="Auto-draft recap"
            step={`${recap.mix > 1 ? `Mix ${recap.mix} · ` : ''}${plural(placed, 'player')} on ${plural(teams.length, 'team')}`}
            wide
            onClose={onClose}
            footer={<>
                <button type="button" className="obi-draft-btn is-quiet obi-draft-recap-undo" onClick={onTakeBack}>Undo the auto-draft</button>
                {onRetry && <button type="button" className="obi-draft-btn" onClick={retry}>Try another mix</button>}
                <button type="button" className="obi-draft-btn is-primary" data-autofocus onClick={onClose}>View the board</button>
            </>}
        >
            {fixed && <p className="obi-draft-recap-fixed" role="status">{fixed}</p>}
            {even && (
                <section className="obi-draft-recap-section" aria-live="polite">
                    <h3 className="obi-draft-recap-head">Lowest to highest team</h3>
                    <div className="obi-draft-recap-measures">
                        <Measure label="Defenders" value={span(even.defence)} />
                        <Measure label="Defense rating" value={span(even.defenceAverage, 1)} />
                        <Measure label="Forward rating" value={span(even.forwardAverage, 1)} />
                        <Measure label="Players" value={span(even.size)} />
                        <Measure label="Team rating" value={span(even.average, 1)} />
                        <Measure label="Referees" value={even.refereeTotal > 0 ? span(even.referees) : 'None marked'} />
                    </div>
                    <p className="obi-draft-recap-note obi-draft-recap-again">
                        {!recap.history && 'Past seasons could not be loaded, so repeat teammates were not checked. Undo the auto-draft, reload the page and run it again to include them.'}
                        {recap.history?.length === 0 && 'This league has no past teams on record, so there are no repeat teammates to check.'}
                        {recap.history?.length > 0 && (repeats === 0
                            ? `Nobody is with a teammate from ${recap.history[0].name}, apart from pairs who both asked.`
                            : `${plural(repeats, 'pair')} from ${recap.history[0].name} ${repeats === 1 ? 'is' : 'are'} teammates again, not counting pairs who both asked.`)}
                    </p>
                </section>
            )}

            <section className="obi-draft-recap-section" ref={listRef}>
                <h3 className="obi-draft-recap-head">
                    To check
                    {items.length > 0 && <span className="obi-draft-recap-count" role="status">{open === 0 ? 'All dealt with' : `${open} of ${items.length} left`}</span>}
                    {items.some(c => c.fixable && !c.done && !c.ignored) && (
                        <button type="button" className="obi-draft-btn obi-draft-recap-autofix" onClick={() => planFix('all')}>Auto-fix</button>
                    )}
                </h3>
                {!items.some(c => c.section === 'teams') && (
                    <p className="obi-draft-recap-note">No weak teams. Every team is close to the rest on defense, at forward and overall.</p>
                )}
                {CONCERN_SECTIONS.map(section => {
                    const list = items.filter(c => c.section === section.id);
                    const undecided = list.filter(c => !c.done && !c.ignored);
                    if (list.length === 0) return null;
                    return (
                        <div key={section.id} className="obi-draft-recap-group">
                            <h4 className="obi-draft-recap-subhead">
                                {section.label}
                                {list.length > 2 && undecided.length > 1 && (
                                    <button type="button" className="obi-draft-linkbtn" onClick={() => onMark(undecided.map(c => c.id), 'ignored')}>
                                        Ignore {undecided.length === list.length ? 'all' : 'the other'} {undecided.length}
                                    </button>
                                )}
                            </h4>
                            {section.id === 'requests' && (
                                <p className="obi-draft-recap-note">Auto-draft leaves these out. If you want one, press Fix to see what it would take.</p>
                            )}
                            <ul className="obi-draft-concerns">
                                {list.map(item => <Concern key={item.id} item={item} onMark={onMark} onShow={onShow} onFix={planFix} />)}
                            </ul>
                        </div>
                    );
                })}
            </section>

            <section className="obi-draft-recap-section">
                <h3 className="obi-draft-recap-head">Team by team</h3>
                <div className="obi-draft-recap-scroll">
                    <table className="obi-draft-recap-table">
                        <thead>
                            <tr>
                                <th scope="col">Team</th>
                                <th scope="col">Players</th>
                                <th scope="col">Defense</th>
                                <th scope="col">Rating</th>
                                <th scope="col">Forwards</th>
                                <th scope="col">Rating</th>
                                <th scope="col">Team rating</th>
                                <th scope="col">{TOP_RATING}s and 10s</th>
                                <th scope="col">Rookies</th>
                                <th scope="col">Refs</th>
                                <th scope="col">Unrated</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(r => (
                                <tr key={r.team.id}>
                                    <th scope="row">{r.team.name}</th>
                                    {cell(r.size, flagged(r.team.id, 'size'))}
                                    {cell(r.defence, flagged(r.team.id, 'few-defence', 'many-defence'))}
                                    {cell(average(r.defenceAverage), flagged(r.team.id, 'weak-defence', 'unrated-defence'))}
                                    {cell(r.forwards, flagged(r.team.id, 'few-forwards'))}
                                    {cell(average(r.forwardAverage), flagged(r.team.id, 'weak-forwards'))}
                                    {cell(average(r.average), flagged(r.team.id, 'weak', 'strong'))}
                                    {cell(r.topRated, flagged(r.team.id, 'top'))}
                                    {cell(r.rookies, flagged(r.team.id, 'rookies'))}
                                    {cell(r.referees, flagged(r.team.id, 'referee'))}
                                    {cell(r.unrated, flagged(r.team.id, 'unrated'))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="obi-draft-recap-note">A player without a rating counts as average here. The board shows them as 0.</p>
            </section>
        </DraftModal>
    );
}
