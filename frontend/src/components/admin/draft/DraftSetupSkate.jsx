import { ageOf, changeSkateRating, finalizeSkate, jerseyName, reviewSkate, skateRows, skipSkate } from './draftSkate';
import { count, fullName, listOf } from './draftSetup';
import { Icon, JerseyTile, Notice, RatingStrip } from './DraftSetupParts';

/** The part of the registration step about the draft skate. Nothing at all when there was none. */
export function SkateRatings({ setup, update, skate }) {
    const { found, error, retry } = skate;
    const answer = setup.skate?.answer;
    const review = () => update(s => reviewSkate(s, found));
    const skip = () => update(skipSkate);

    if (error) {
        return (
            <Notice kind="warn" flag="That didn’t load" title="The draft skate could not be looked up"
                actions={<>
                    <button type="button" className="obi-setup-btn is-main" onClick={retry}>Try again</button>
                    {setup.skate && answer !== 'final' && answer !== 'skip' && <button type="button" className="obi-setup-btn" onClick={skip}>Go on without the ratings</button>}
                </>}>
                {error} If the GMs rated players at a skate, try again before you go on.
            </Notice>
        );
    }
    if (!setup.skate || (!found && answer !== 'final')) return null;

    if (answer === 'final') {
        const used = setup.people.filter(p => p.beforeSkate).length;
        return (
            <Notice kind="good" title={`${count(used, 'draft skate rating is', 'draft skate ratings are')} in`}
                actions={found && <>
                    <button type="button" className="obi-setup-btn" onClick={review}>Change them</button>
                    <button type="button" className="obi-setup-btn is-plain" onClick={skip}>Take them out again</button>
                </>}>
                These players go into the draft with their rating from the skate. Jerseys stay behind.
            </Notice>
        );
    }
    if (answer === 'skip') {
        return (
            <div className="obi-setup-card obi-setup-inform">
                <Icon name="minus" size={26} weight={2.2} />
                <div><strong>The draft skate ratings aren’t used</strong><p>New players start without a rating.</p></div>
                <button type="button" className="obi-setup-btn" onClick={review}>Import them after all</button>
            </div>
        );
    }
    if (answer === 'review') return <SkateReview setup={setup} update={update} skate={found} onSkip={skip} />;

    const rated = found.rookies.filter(r => r.average).length;
    const open = found.gms.filter(g => !g.finalizedAt && g.rated > 0);
    return (
        <Notice kind="warn" flag="Needs an answer before you go on" title="Import the ratings from the draft skate?"
            actions={<>
                <button type="button" className="obi-setup-btn is-main" onClick={review}>Import the ratings</button>
                <button type="button" className="obi-setup-btn" onClick={skip}>Skip them</button>
            </>}>
            <p>
                {count(found.gms.filter(g => g.rated > 0).length, 'GM')} rated {count(rated, 'new player')}. You see every average first, and can change any of them.
            </p>
            {open.length > 0 && (
                <p>{listOf(open.map(g => g.name))} {open.length === 1 ? 'hasn’t' : 'haven’t'} finalized yet. What they saved so far counts.</p>
            )}
        </Notice>
    );
}

const howRated = ({ rookie, rating }) => {
    if (rookie.absent) return 'Absent';
    if (!rookie.average) return 'Nobody rated them';
    return `Average ${rookie.average} from ${count(rookie.ratings, 'GM')}${rating === rookie.average ? '' : ', changed'}`;
};

/** The rating they had on file, which the skate rating replaces. */
const ratingBefore = (person) => (person.beforeSkate ? person.beforeSkate.rating : person.rating);

/** Who added them at the rink, if a GM did, and the rating this one replaces. */
function whereFrom({ rookie, person }) {
    const before = ratingBefore(person) > 0 ? ratingBefore(person) : null;
    if (rookie.addedBy) return `Added at the skate by ${rookie.addedBy}${before ? `, had ${before} before` : ''}`;
    return before ? `Had ${before} before` : '';
}

/** Everybody from the skate with the average, for the commissioner to have the last word on. */
function SkateReview({ setup, update, skate, onSkip }) {
    const rows = skateRows(skate, setup);
    const inDraft = rows.filter(r => r.person);
    const missing = rows.filter(r => !r.person && r.rating);
    const without = inDraft.filter(r => !r.rating).length;

    return (
        <section className="obi-setup-group" aria-label="Draft skate ratings">
            <h3>Draft skate ratings</h3>
            <p>Each rating is the average of the GMs, rounded to a whole number. Change any you don’t agree with, then finalize them. The jerseys only show here and don’t go to the draft.</p>
            <div className="obi-setup-card">
                {inDraft.map(row => {
                    const { rookie, rating } = row;
                    return (
                        <div key={rookie.id} className={`obi-setup-row obi-setup-rate ${rating ? 'is-rated' : ''}`}>
                            <JerseyTile rookie={rookie} />
                            <div className="obi-setup-who">
                                <div className="obi-setup-name">{fullName(rookie)}</div>
                                <div className="obi-setup-meta">{[jerseyName(rookie), rookie.position, ageOf({ age: rookie.age ?? row.person.age })].filter(Boolean).join(' · ')}</div>
                                <div className="obi-setup-meta">{howRated(row)}</div>
                                {whereFrom(row) && <div className="obi-setup-meta">{whereFrom(row)}</div>}
                            </div>
                            <RatingStrip person={{ ...rookie, key: `skate-${rookie.id}`, rating }} onChange={(n) => update(s => changeSkateRating(s, rookie.id, n))} />
                        </div>
                    );
                })}
                {inDraft.length === 0 && <div className="obi-setup-row">Nobody from the draft skate is in this registration file.</div>}
            </div>
            {missing.length > 0 && (
                <Notice kind="warn">
                    {listOf(missing.map(r => fullName(r.rookie)))} {missing.length === 1 ? 'was' : 'were'} rated at the skate but {missing.length === 1 ? 'isn’t' : 'aren’t'} in
                    this registration file, so {missing.length === 1 ? 'that rating is' : 'those ratings are'} not used.
                </Notice>
            )}
            {without > 0 && <p>{count(without, 'player has', 'players have')} no rating here. You can rate them in the next step or on the board.</p>}
            <div className="obi-setup-actions">
                <button type="button" className="obi-setup-btn is-main is-big" onClick={() => update(s => finalizeSkate(s, skate))}>Finalize ratings</button>
                <button type="button" className="obi-setup-btn is-plain" onClick={onSkip}>Skip them</button>
            </div>
        </section>
    );
}
