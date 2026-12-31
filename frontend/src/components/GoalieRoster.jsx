import { useEffect, useState } from 'react';
import { changeGoalie, getGoalieRoster } from '../services/api';

/** Full-time or sub. Used for the goalies already on the season and in the import's review window. */
export const GoalieRole = ({ name, fullTime, onChange, disabled, onlySub }) => (
    <span className="gen-role" role="group" aria-label={`${name}: full-time or sub`}>
        <button type="button" className="gen-role-btn" aria-pressed={fullTime} disabled={disabled || onlySub}
            onClick={() => fullTime || onChange(true)}>Full-time</button>
        <button type="button" className="gen-role-btn" aria-pressed={!fullTime} disabled={disabled}
            onClick={() => fullTime && onChange(false)}>Sub</button>
    </span>
);

const about = (g) => {
    if (g.skater) return `${g.team ? `Skates for ${g.team}` : 'Skates in this league'}, so only a sub`;
    return `${g.rating == null ? 'No rating' : `Rated ${g.rating}`}${g.signedUp ? '' : ' · Hasn’t signed up'}`;
};

/** The season's goalies. updates goes up when an import or a sync has changed them. */
const GoalieRoster = ({ seasonId, updates }) => {
    const [list, setList] = useState(null); // { seasonId, goalies }
    const [error, setError] = useState(null);
    const [saving, setSaving] = useState(null);

    useEffect(() => {
        let live = true;
        getGoalieRoster(seasonId)
            .then(goalies => { if (live) { setList({ seasonId, goalies }); setError(null); } })
            .catch(err => { if (live) setError(err.message || 'The goalies could not be loaded.'); });
        return () => { live = false; };
    }, [seasonId, updates]);

    const change = async (goalie, fullTime) => {
        setSaving(goalie.userId);
        setError(null);
        try {
            await changeGoalie(seasonId, goalie.userId, fullTime);
            setList(now => ({ ...now, goalies: now.goalies.map(g => (g.userId === goalie.userId ? { ...g, fullTime } : g)) }));
        } catch (err) {
            setError(`${goalie.name} was not changed. ${err.message || 'Try again.'}`);
        } finally {
            setSaving(null);
        }
    };

    const goalies = list?.seasonId === seasonId ? list.goalies : null;
    const fullTimers = goalies?.filter(g => g.fullTime).length;

    return (
        <>
            {error && <div className="gen-alert gen-alert--error" role="alert">{error}</div>}
            {!goalies && !error && <p className="gen-desc">Loading the goalies…</p>}
            {goalies?.length === 0 && <p className="gen-desc">No goalies on this season yet.</p>}
            {goalies?.length > 0 && (
                <>
                    <div className="gen-list-label">{fullTimers} full-time, {goalies.length - fullTimers} {goalies.length - fullTimers === 1 ? 'sub' : 'subs'}</div>
                    <div className="gen-result-list gen-roster">
                        {goalies.map(g => (
                            <div className="gen-result-row" key={g.userId}>
                                <span className="gen-result-name">{g.name}</span>
                                <span className="gen-result-email">{about(g)}</span>
                                <GoalieRole name={g.name} fullTime={g.fullTime} disabled={saving != null} onlySub={g.skater}
                                    onChange={fullTime => change(g, fullTime)} />
                            </div>
                        ))}
                    </div>
                </>
            )}
        </>
    );
};

export default GoalieRoster;
