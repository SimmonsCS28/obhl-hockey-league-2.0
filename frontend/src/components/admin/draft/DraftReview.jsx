import DraftModal from './DraftModal';
import { TOP_RATING } from './autoDraft';
import { boardEvenness, boardProblems, buddyRequests } from './boardReview';
import { POSITION_DEFENSE } from './draftSelectors';

const fullName = (p) => `${p.firstName} ${p.lastName}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const position = (p) => (p.position === POSITION_DEFENSE ? 'D' : 'F');
const placement = (p, team) => `${team ? team.name : 'Pool'} · ${position(p)}:${p.skillRating || '?'}`;

const span = ({ min, max }, digits = 0) => {
    const low = min.toFixed(digits);
    const high = max.toFixed(digits);
    return low === high ? low : `${low} to ${high}`;
};

function Measure({ label, value }) {
    return (
        <div className="obi-draft-review-measure">
            <span className="obi-draft-review-value">{value}</span>
            <span className="obi-draft-review-label">{label}</span>
        </div>
    );
}

/**
 * The strip above the board after an auto-draft. Not a dialog, because the first thing to do
 * with a new set of teams is look at them, and picking "another mix" means nothing if the
 * current one is hidden. It goes away with the first change made by hand.
 */
export function AutoDraftBar({ playerPool, teams, buddyPickMap, onRetry, onReview, onDismiss }) {
    const { mutual, oneSided, unmatched } = buddyRequests(playerPool, teams, buddyPickMap);
    const problems = boardProblems(playerPool, teams);
    const count = (list, one, many) => (list.length > 0 ? [plural(list.length, one, many)] : []);
    const toCheck = [
        ...count(problems.teamsWithoutGm, 'team without a GM', 'teams without a GM'),
        ...count(problems.unrated, 'unrated player'),
        ...count(mutual.filter(m => !m.together), 'pair split up', 'pairs split up'),
        ...count(oneSided.filter(r => !r.together), 'one-sided request'),
        ...count(unmatched, 'buddy name that matches nobody', 'buddy names that match nobody')
    ];

    return (
        <div className="obi-draft-selbar is-auto" role="status" aria-live="polite">
            <span className="obi-draft-selbar-tag">Auto-draft</span>
            <span className="obi-draft-autobar-text">
                Every team is filled. Undo takes it all back.
                {toCheck.length > 0 && ` To review: ${toCheck.join(', ')}.`}
            </span>
            <button type="button" className="obi-draft-btn" onClick={onRetry}>Try another mix</button>
            <button type="button" className="obi-draft-btn is-primary" onClick={onReview}>Team review</button>
            <button type="button" className="obi-draft-msg-x" onClick={onDismiss} aria-label="Dismiss">✕</button>
        </div>
    );
}

/**
 * How the teams stand, and what is left to decide by hand. Always a reading of the board as it
 * is now, so it can be opened again after moving people to see where that left things.
 *
 * One-sided requests get their own list because the rule leaves them out of the draft, but
 * the league will still allow one when it turns out to work.
 */
export default function DraftReview({ playerPool, teams, buddyPickMap, onClose, onFind }) {
    const even = boardEvenness(teams);
    const { mutual, oneSided, unmatched } = buddyRequests(playerPool, teams, buddyPickMap);
    const problems = boardProblems(playerPool, teams);

    const placed = teams.reduce((sum, t) => sum + t.players.length, 0);
    const split = mutual.filter(m => !m.together);
    const open = oneSided.filter(r => !r.together);
    const names = (players) => players.map(fullName).join(', ');

    const name = (player) => (
        <button
            type="button"
            className="obi-draft-review-name"
            title={`Show ${fullName(player)} on the board`}
            onClick={() => onFind(player)}
        >
            {fullName(player)}
        </button>
    );

    const requestRow = (r, verb) => (
        <div key={r.key} className="obi-draft-row obi-draft-review-request">
            <span>{name(r.from)} <span className="obi-draft-row-meta">{placement(r.from, r.fromTeam)}</span></span>
            <span className="obi-draft-review-verb">{verb}</span>
            <span>{name(r.to)} <span className="obi-draft-row-meta">{placement(r.to, r.toTeam)}</span></span>
        </div>
    );

    return (
        <DraftModal
            title="Team review"
            step={`${plural(placed, 'player')} on ${plural(teams.length, 'team')}`}
            wide
            onClose={onClose}
            footer={
                <button type="button" className="obi-draft-btn is-primary" data-autofocus onClick={onClose}>
                    Back to the board
                </button>
            }
        >
            {even && (
                <section className="obi-draft-review-section">
                    <h3 className="obi-draft-review-head">Lowest to highest team</h3>
                    <div className="obi-draft-review-measures">
                        <Measure label="Players" value={span(even.size)} />
                        <Measure label="Average rating" value={span(even.average, 1)} />
                        <Measure label="Defence" value={span(even.defence)} />
                        <Measure label={`Rated ${TOP_RATING} or 10`} value={span(even.topRated)} />
                        <Measure label="Rookies" value={span(even.rookies)} />
                        <Measure label="Referees" value={even.refereeTotal > 0 ? span(even.referees) : 'None marked'} />
                    </div>
                </section>
            )}

            {problems.teamsWithoutGm.length > 0 && (
                <div className="obi-draft-form-warn">
                    No GM on {problems.teamsWithoutGm.map(t => t.name).join(', ')}. Every team needs
                    one before the draft can be finalized.
                </div>
            )}
            {problems.unrated.length > 0 && (
                <div className="obi-draft-form-warn">
                    {plural(problems.unrated.length, 'player has', 'players have')} no rating and
                    counted as average here. The team headers count them as 0.
                    Rate them for a true balance: {names(problems.unrated)}.
                </div>
            )}
            {problems.noPosition.length > 0 && (
                <div className="obi-draft-form-warn">
                    No position set, so counted as forwards: {names(problems.noPosition)}.
                </div>
            )}
            {problems.goaliesInPool.length > 0 && (
                <div className="obi-draft-form-warn">
                    Goalies are not drafted, so {plural(problems.goaliesInPool.length, 'goalie')} stayed in the pool.
                </div>
            )}

            <section className="obi-draft-review-section">
                <h3 className="obi-draft-review-head">Both players asked</h3>
                <p className="obi-draft-review-note">
                    {mutual.length === 0
                        ? 'No two players asked for each other.'
                        : `${mutual.length - split.length} of ${plural(mutual.length, 'pair')} on the same team.`}
                </p>
                {split.map(r => requestRow(r, 'apart from'))}
            </section>

            {oneSided.length > 0 && (
                <section className="obi-draft-review-section">
                    <h3 className="obi-draft-review-head">Only one player asked</h3>
                    <p className="obi-draft-review-note">
                        {oneSided.length - open.length} of {plural(oneSided.length, 'request')} on the same team.
                        {open.length > 0 && ' Auto-draft leaves these out. If one works, move the player yourself.'}
                    </p>
                    {open.map(r => requestRow(r, 'asked for'))}
                </section>
            )}

            {unmatched.length > 0 && (
                <section className="obi-draft-review-section">
                    <h3 className="obi-draft-review-head">Names that match nobody</h3>
                    <p className="obi-draft-review-note">
                        Often a nickname or a misspelling, which can hide a pair who both asked. To
                        count one, undo the auto-draft, correct the name on the player’s card
                        (Detailed view), then auto-draft again.
                    </p>
                    {unmatched.map(u => (
                        <div key={u.key} className="obi-draft-row obi-draft-review-request">
                            <span>{name(u.from)}</span>
                            <span className="obi-draft-review-verb">typed</span>
                            <span>“{u.name}”</span>
                        </div>
                    ))}
                </section>
            )}
        </DraftModal>
    );
}
