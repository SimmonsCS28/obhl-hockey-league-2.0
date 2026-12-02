import { parseGameDate } from './gameTime.js';

export function profileGames(entries, seasonId, now) {
    const games = entries.filter(entry => seasonId == null || entry.season.id === seasonId)
        .flatMap(({ season, dashboard }) => (dashboard?.schedule || []).map(game => ({
            ...game, league: season.leagueName, playerTeamId: dashboard.team?.id,
            time: parseGameDate(game.gameDate)?.getTime(),
        }))).filter(game => Number.isFinite(game.time))
        .sort((a, b) => a.time - b.time || a.id - b.id);
    const upcoming = games.filter(game => game.time >= now && ['scheduled','in_progress'].includes(game.status));
    const scores = games.filter(game => game.status === 'completed').reverse();
    return { upcoming, scores };
}
