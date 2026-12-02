import { useSeason } from '../../contexts/SeasonContext';
import { preferredSeason, sessionGroups } from '../../utils/leagueSelection';
import './SeasonSelector.css';

function leagueKey(season) {
    return season.type === 'TOURNAMENT' ? 'tournament' : season.leagueCode || 'C';
}

export default function SeasonSelector({
    seasons = [], selectedSeasonId, onChange, caption, size = 'md', align = 'left',
    includeAll = false, allLeagues = false, onLeagueChange,
}) {
    const { memberships } = useSeason();
    if (!seasons.length) return null;
    const current = seasons.find(s => s.id === selectedSeasonId) || preferredSeason(seasons, memberships);
    const league = includeAll && allLeagues ? 'all' : leagueKey(current);
    const codes = [...new Set(seasons.map(leagueKey))].sort();
    const available = seasons.filter(s => league === 'all' || leagueKey(s) === league);
    const groups = sessionGroups([...available].sort((a,b) => String(b.startDate).localeCompare(String(a.startDate))));
    const currentGroup = groups.find(group => group.some(s => s.id === current.id)) || groups[0];
    function changeLeague(code) {
        if (code === 'all') { onLeagueChange?.(true); return; }
        const choices = seasons.filter(s => leagueKey(s) === code);
        const sameSession = current.sessionId && choices.find(s => s.sessionId === current.sessionId);
        onLeagueChange?.(false);
        onChange((sameSession || preferredSeason(choices, memberships)).id);
    }
    return <div className={`obi-scope-filters obi-scope-filters--${size} obi-scope-filters--${align}`}>
        <label><span>League</span>
            <select value={league} onChange={e => changeLeague(e.target.value)} disabled={codes.length === 1 && !includeAll}>
                {includeAll && <option value="all">All my leagues</option>}
                {codes.map(code => <option key={code} value={code}>
                    {code === 'tournament' ? 'Tournaments' : code + ' League'}
                </option>)}
            </select>
        </label>
        <label><span>Session</span><select value={currentGroup[0].id} onChange={e => {
            const group = groups.find(options => options[0].id === Number(e.target.value));
            onChange(preferredSeason(group, memberships).id);
        }}>
            {groups.map(([s]) => <option key={s.id} value={s.id}>{s.sessionName || s.name}</option>)}
        </select></label>
        {caption && <small>{caption}</small>}
    </div>;
}
