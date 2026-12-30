import { parseGameDate } from './gameTime.js';

/** `keep` holds games to go on listing after they start, because there is something to say about them. */
export function profileGames(entries, seasonId, now, keep = new Set()) {
    const games = entries.filter(entry => seasonId == null || entry.season.id === seasonId)
        .flatMap(({ season, dashboard }) => (dashboard?.schedule || []).map(game => ({
            ...game, league: season.leagueName, playerTeamId: dashboard.team?.id,
            time: parseGameDate(game.gameDate)?.getTime(),
        }))).filter(game => Number.isFinite(game.time))
        .sort((a, b) => a.time - b.time || a.id - b.id);
    const upcoming = games.filter(game => (game.time >= now || keep.has(game.id)) && ['scheduled','in_progress'].includes(game.status));
    const scores = games.filter(game => game.status === 'completed').reverse();
    return { upcoming, scores };
}

/** The same leagues with one team under its new name, so a rename shows everywhere without loading them again. */
export function withTeamName(entries, teamId, name) {
    const rename = team => (team?.id === teamId ? { ...team, name } : team);
    return entries.map(entry => ({
        ...entry,
        ...(entry.teams && { teams: entry.teams.map(rename) }),
        ...(entry.dashboard && { dashboard: { ...entry.dashboard, team: rename(entry.dashboard.team) } }),
    }));
}
