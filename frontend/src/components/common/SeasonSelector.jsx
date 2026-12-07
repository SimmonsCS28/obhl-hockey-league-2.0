import { useSeason } from '../../contexts/SeasonContext';
import { leaguePriority, preferredSeason, seasonForLeague, sessionGroups } from '../../utils/leagueSelection';
import './SeasonSelector.css';

export default function SeasonSelector({
    seasons = [], selectedSeasonId, onChange, caption, size = 'md', align = 'left',
    personal = false, management = false, onLeagueChange,
}) {
    const { memberships, assignedCodes, browseAll, setBrowseAll, publicLeague, selectPublicLeague } = useSeason();
    const publicView = !personal && !management;
    const restricted = assignedCodes.length > 0 && !management && (personal || !browseAll);
    const codes = restricted ? assignedCodes : leaguePriority;
    const current = seasons.find(s => s.id === selectedSeasonId);
    const tournaments = management ? seasons.filter(s => s.type === 'TOURNAMENT') : [];
    const isTournament = management && current?.type === 'TOURNAMENT';
    // Public pages start with no league until a signed-out visitor picks one.
    const league = publicView ? publicLeague : current?.leagueCode || codes[0];
    const available = league ? seasons.filter(s => s.type !== 'TOURNAMENT' && (s.leagueCode || 'C') === league) : [];
    const groups = sessionGroups([...available].sort((a,b) => String(b.startDate).localeCompare(String(a.startDate))));
    const selectedGroup = groups.find(group => group.some(s => s.id === selectedSeasonId));
    function changeLeague(code) {
        onLeagueChange?.();
        // A league pick follows that league's current season, now and on later visits.
        if (publicView) { selectPublicLeague(code); return; }
        const next = seasonForLeague(seasons, code, current, memberships);
        if (next) onChange(next.id);
    }
    function changeSession(id) {
        const group = groups.find(options => options[0].id === id);
        onChange(group ? preferredSeason(group, memberships).id : id);
    }
    function toggleBrowse() {
        // Leaving a league outside the member's own: back to their default league.
        if (browseAll && !assignedCodes.includes(league)) selectPublicLeague(null);
        setBrowseAll(!browseAll);
    }
    return <div className={`obi-scope-filters obi-scope-filters--${size} obi-scope-filters--${align}`}>
        <label><span>League</span>
            <select value={league || ''} onChange={e => changeLeague(e.target.value)}>
                {!league && <option value="" disabled>Choose a league</option>}
                {codes.map(code => <option key={code} value={code} disabled={!publicView && !seasons.some(s => s.leagueCode === code)}>{code}</option>)}
            </select>
        </label>
        <label><span>Session</span><select value={isTournament ? current.id : selectedGroup?.[0].id ?? ''}
            disabled={!groups.length && !tournaments.length} onChange={e => changeSession(Number(e.target.value))}>
            {!selectedGroup && !isTournament && <option value="">{league ? 'No sessions' : 'Choose a league first'}</option>}
            {groups.map(([s]) => <option key={s.id} value={s.id}>{s.sessionName || s.name}</option>)}
            {tournaments.length > 0 && <optgroup label="Tournaments">{tournaments.map(s =>
                <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
        </select></label>
        {publicView && assignedCodes.length > 0 && assignedCodes.length < leaguePriority.length &&
            <button type="button" className="obi-browse-leagues" onClick={toggleBrowse}>
                {browseAll ? 'My leagues' : 'Browse all leagues'}
            </button>}
        {caption && <small>{caption}</small>}
    </div>;
}
