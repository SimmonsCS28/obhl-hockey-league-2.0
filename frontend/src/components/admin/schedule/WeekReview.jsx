import { Fragment, useState } from 'react';
import { acceptWeek, joinWeeks, nightsOf, splitWeek, weeksOff } from './iceTimes';

const nightText = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
});
const games = (n) => `${n} game${n === 1 ? '' : 's'}`;
const list = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** One thing the dates couldn't settle, and the buttons that settle it. */
function WeekQuestion({ weeks, index, full, onChange }) {
    const week = weeks[index];
    const nights = nightsOf(week);
    const next = weeks[index + 1];
    const canJoin = week.question === 'short' && next && week.slots.length + next.slots.length <= full;

    const [title, detail] = {
        split: [
            'Is this one week?',
            `${list(nights.map(n => `${nightText(n.date)} has ${games(n.count)}`))}. Together that’s ${full}, which is one full week.`,
        ],
        short: [
            `Week ${index + 1} is short`,
            `${nightText(nights[0].date)} has ${games(week.slots.length)}. A full week is ${full}, so some teams won’t play.`,
        ],
        over: [
            `Week ${index + 1} has extra games`,
            `${nightText(nights[0].date)} has ${games(week.slots.length)}. A full week is ${full}, so some teams will play twice.`,
        ],
    }[week.question];

    return (
        <div className="sched-ask">
            <span className="sched-ask-title">{title}</span>
            <p className="sched-ask-text">{detail}</p>
            <div className="sched-ask-actions">
                <button type="button" className="sched-ask-btn is-main" onClick={() => onChange(acceptWeek(weeks, index))}>
                    {week.question === 'split' ? 'Yes, one week' : 'That’s right'}
                </button>
                {week.question === 'split' && (
                    <button type="button" className="sched-ask-btn" onClick={() => onChange(splitWeek(weeks, index))}>
                        No, {nights.length} weeks
                    </button>
                )}
                {canJoin && (
                    <button type="button" className="sched-ask-btn" onClick={() => onChange(joinWeeks(weeks, index))}>
                        Join with week {index + 2}
                    </button>
                )}
            </div>
        </div>
    );
}

/**
 * The weeks the site worked out from the rink's file. Anything unclear is asked about first; the
 * full list below is there to check, and "Change weeks" lets the commissioner fix any of it.
 */
export default function WeekReview({ weeks, full, playoffWeeks, onChange }) {
    const [changing, setChanging] = useState(false);
    const firstPlayoff = weeks.length - playoffWeeks;

    return (
        <>
            {weeks.map((week, i) => week.question && (
                <WeekQuestion key={week.slots[0].date} weeks={weeks} index={i} full={full} onChange={onChange} />
            ))}

            <div className="sched-wk-head">
                <span className="sched-wk-heading">Weeks</span>
                <button type="button" className="sched-wk-change" aria-pressed={changing} onClick={() => setChanging(c => !c)}>
                    {changing ? 'Done' : 'Change weeks'}
                </button>
            </div>
            <div className="sched-wk-list">
                {weeks.map((week, i) => {
                    const nights = nightsOf(week);
                    const off = weeksOff(weeks, i);
                    return (
                        <Fragment key={week.slots[0].date + i}>
                            {off > 0 && <div className="sched-wk-off">{off === 1 ? '1 week' : `${off} weeks`} off</div>}
                            <div className={`sched-wk-row${week.question ? ' is-open' : ''}`}>
                                <span className={`sched-wk-num${i >= firstPlayoff ? ' is-playoff' : ''}`}>Week {i + 1}</span>
                                <span className="sched-wk-nights">
                                    {nights.map(n => (
                                        <span key={n.date}>{nightText(n.date)}{nights.length > 1 && ` (${n.count})`}</span>
                                    ))}
                                </span>
                                {changing ? (
                                    <span className="sched-wk-actions">
                                        {nights.length > 1 && (
                                            <button type="button" className="sched-wk-btn" onClick={() => onChange(splitWeek(weeks, i))}>Split</button>
                                        )}
                                        {i < weeks.length - 1 && (
                                            <button type="button" className="sched-wk-btn" onClick={() => onChange(joinWeeks(weeks, i))}
                                                aria-label={`Join week ${i + 1} with week ${i + 2}`}>Join next</button>
                                        )}
                                    </span>
                                ) : (
                                    <span className="sched-wk-count">{games(week.slots.length)}</span>
                                )}
                            </div>
                        </Fragment>
                    );
                })}
            </div>
        </>
    );
}
