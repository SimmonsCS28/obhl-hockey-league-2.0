import { DomUtils, parseDocument } from 'htmlparser2';
import { leaguePriority } from '../frontend/src/utils/leagueSelection.js';
import { parseGameDate } from '../frontend/src/utils/gameTime.js';
import { demo } from './demo.mjs';

async function get(base, path, signal) {
  const response = await fetch(base + path, { signal });
  if (!response.ok) throw new Error('Gateway returned ' + response.status);
  return response.json();
}

export async function catalog(base, signal) {
  const [{ leagues }, seasons] = base
    ? await Promise.all([get(base, '/session-catalog', signal), get(base, '/seasons?type=ALL', signal)])
    : [demo, demo.seasons];
  return {
    leagues: [...leagues].sort(
      (a, b) => leaguePriority.indexOf(a.code) - leaguePriority.indexOf(b.code),
    ),
    seasons: seasons
      .filter((s) => s.type !== 'TOURNAMENT')
      .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))),
  };
}

function announcementText(html) {
  const spaced = (html || '').replace(/<br\s*\/?\s*>|<\/(p|li|div)>/gi, '\n');
  return DomUtils.innerText(parseDocument(spaced).children)
    .replace(/\u00a0/g, ' ')
    .trim();
}

export async function noticesFor(base, leagueId, signal) {
  const rows = base
    ? await get(base, '/announcements?activeOnly=true&leagueDefinitionId=' + leagueId, signal)
    : demo.notices;
  return rows
    .filter((row) => row.leagueDefinitionId == null || row.leagueDefinitionId === leagueId)
    .map((row) => ({
      ...row,
      text: announcementText(row.content),
    }));
}

export async function gamesFor(base, seasonId, signal) {
  if (seasonId == null) return [];
  const [games, teams] = base
    ? await Promise.all([
        get(base, '/games?seasonId=' + seasonId, signal),
        get(base, '/teams?seasonId=' + seasonId, signal),
      ])
    : [demo.games, demo.teams];
  const names = new Map(teams.map((t) => [t.id, t.name]));
  return games
    .filter((g) => g.seasonId === seasonId)
    .map((g) => ({
      ...g,
      away: names.get(g.awayTeamId) || g.awayTeamName || 'To be decided',
      home: names.get(g.homeTeamId) || g.homeTeamName || 'To be decided',
    }))
    .sort((a, b) => parseGameDate(a.gameDate) - parseGameDate(b.gameDate));
}

export function sections(games) {
  return [
    { title: 'Live', data: games.filter((g) => g.status === 'in_progress') },
    { title: 'Upcoming', data: games.filter((g) => g.status === 'scheduled') },
    { title: 'Final scores', data: games.filter((g) => g.status === 'completed').reverse() },
    {
      title: 'Schedule updates',
      data: games.filter((g) => !['in_progress', 'scheduled', 'completed'].includes(g.status)),
    },
  ].filter((section) => section.data.length);
}
