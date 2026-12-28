import { useMemo, useState } from 'react';
import DraftModal from './DraftModal';
import { isHandPlaced, movesOf, planFixes } from './autoFix';
import { boardEvenness } from './boardReview';
import { POSITION_DEFENSE } from './draftSelectors';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const span = (range) => (range ? `${range.min.toFixed(1)} to ${range.max.toFixed(1)}` : '–');
const rating = (p) => `${p.position === POSITION_DEFENSE ? 'D' : 'F'}${p.skillRating > 0 ? p.skillRating : ' unrated'}`;

const headline = (item) => {
    if (item.section === 'pairs') return `${item.title} both asked, but are apart`;
    if (item.section === 'again') return `${item.title} are together again`;
    return item.title;
};

function Mover({ player, from, to, handPlaced }) {
    return (
        <li className="obi-draft-fix-move">
            <span className="obi-draft-fix-player">{player.firstName} {player.lastName}</span>
            <span className="obi-draft-fix-rating">{rating(player)}</span>
            <span>{from} → {to}</span>
            {handPlaced && <span className="obi-draft-concern-tag">Placed by hand</span>}
        </li>
    );
}

/**
 * What auto-fix wants to do, before it does it.
 *
 * `items` is every open line of the recap, or the one line whose Fix button was pressed. Two
 * things stay off until the operator says otherwise, because both undo a decision of theirs:
 * moving somebody they placed by hand, and acting on a request only one player made.
 */
export default function DraftFixPlan({ items, single, recap, playerPool, teams, buddyPickMap, onApply, onBack }) {
    const [movePlaced, setMovePlaced] = useState(false);
    const [withRequests, setWithRequests] = useState(false);

    const requests = single ? 0 : items.filter(c => c.section === 'requests').length;
    const wanted = useMemo(() => items.filter(c => c.fixable
        && (single || withRequests || c.section !== 'requests')), [items, single, withRequests]);
    const { fixes, left } = useMemo(
        () => planFixes({ teams, playerPool, buddyPickMap, recap, ids: wanted.map(c => c.id), movePlaced }),
        [teams, playerPool, buddyPickMap, recap, wanted, movePlaced]
    );

    const byId = new Map(items.map(c => [c.id, c]));
    const teamName = Object.fromEntries(teams.map(t => [t.id, t.name]));
    const moves = movesOf(fixes);
    const swaps = fixes.flatMap(f => f.swaps);
    const kind = swaps.every(s => s.back) ? 'swap' : 'move';
    const count = plural(swaps.length, kind);
    const needsPlaced = left.filter(l => l.needsPlaced).length;
    const byHand = single ? 0 : items.filter(c => !c.fixable).length;

    const to = Object.fromEntries(moves.map(m => [m.email, m.to]));
    const everyone = teams.flatMap(t => t.players);
    const now = boardEvenness(teams);
    const then = boardEvenness(teams.map(t => ({
        ...t,
        players: everyone.filter(p => (to[p.email] ?? null) === t.id || (!(p.email in to) && t.players.includes(p)))
    })));

    return (
        <DraftModal
            title={single ? 'Fix this' : 'Auto-fix'}
            step={swaps.length > 0 ? count : undefined}
            wide
            onClose={onBack}
            footer={<>
                <button type="button" className="obi-draft-btn" data-autofocus onClick={onBack}>Back to the recap</button>
                {swaps.length > 0 && (
                    <button type="button" className="obi-draft-btn is-primary" onClick={() => onApply(moves, count)}>
                        {swaps.length === 1 ? `Make this ${kind}` : `Make these ${count}`}
                    </button>
                )}
            </>}
        >
            <div aria-live="polite">
                {swaps.length > 0 && (
                    <p className="obi-draft-recap-note">
                        Nothing has moved yet. This keeps players with anyone they asked for, unless those two have been together too long, and causes no new problems.
                        {!movePlaced && ' Players you placed by hand stay where they are.'}
                    </p>
                )}
                {wanted.length === 0 && (
                    <p className="obi-draft-recap-note">No team problems, no split pairs and no long streaks, so there is nothing to fix.</p>
                )}

                {fixes.length > 0 && (
                    <section className="obi-draft-recap-section">
                        <h3 className="obi-draft-recap-head">Fixes {fixes.length} of {wanted.length}</h3>
                        <ul className="obi-draft-concerns">
                            {fixes.map(f => (
                                <li key={f.id} className="obi-draft-concern is-plan">
                                    <span className="obi-draft-concern-title">{headline(byId.get(f.id))}</span>
                                    {f.swaps.length === 0
                                        ? <span className="obi-draft-concern-detail">Settled by a change above.</span>
                                        : f.swaps.map(s => (
                                            <ul key={s.player.email} className="obi-draft-fix-moves">
                                                {[[s.player, s.from, s.to], ...(s.back ? [[s.back, s.to, s.from]] : [])].map(([p, a, b]) => (
                                                    <Mover key={p.email} player={p} from={teamName[a]} to={teamName[b]} handPlaced={isHandPlaced(p, a, recap)} />
                                                ))}
                                            </ul>
                                        ))}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {left.length > 0 && (
                    <section className="obi-draft-recap-section">
                        <h3 className="obi-draft-recap-head">Could not fix {left.length}</h3>
                        <ul className="obi-draft-concerns">
                            {left.map(l => (
                                <li key={l.id} className="obi-draft-concern is-plan">
                                    <span className="obi-draft-concern-title">{headline(byId.get(l.id))}</span>
                                    <span className="obi-draft-concern-detail">
                                        {l.streak && `They have been teammates ${l.streak} seasons in a row. If you want them together again, move one of them yourself.`}
                                        {l.needsPlaced && 'Only by moving somebody you placed by hand.'}
                                        {!l.streak && !l.needsPlaced && 'No swap fixes this without causing another problem.'}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>

            {(movePlaced || needsPlaced > 0 || requests > 0) && (
                <section className="obi-draft-recap-section obi-draft-fix-options">
                    {(movePlaced || needsPlaced > 0) && (
                        <label>
                            <input type="checkbox" checked={movePlaced} onChange={e => setMovePlaced(e.target.checked)} />
                            Move players I placed by hand when nothing else works
                        </label>
                    )}
                    {requests > 0 && (
                        <label>
                            <input type="checkbox" checked={withRequests} onChange={e => setWithRequests(e.target.checked)} />
                            Also try the {plural(requests, 'request')} only one player made
                        </label>
                    )}
                </section>
            )}

            {swaps.length > 0 && (
                <section className="obi-draft-recap-section">
                    <h3 className="obi-draft-recap-head">Lowest to highest team</h3>
                    <table className="obi-draft-recap-table">
                        <thead>
                            <tr><th scope="col">Rating</th><th scope="col">Now</th><th scope="col">After</th></tr>
                        </thead>
                        <tbody>
                            {[['Defense', 'defenceAverage'], ['Forwards', 'forwardAverage'], ['Whole team', 'average']].map(([label, key]) => (
                                <tr key={key}><th scope="row">{label}</th><td>{span(now[key])}</td><td>{span(then[key])}</td></tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}

            {byHand > 0 && (
                <p className="obi-draft-recap-note">
                    {byHand === 1 ? 'The other item needs' : `The other ${byHand} items need`} you. A swap cannot fix those.
                </p>
            )}
        </DraftModal>
    );
}
