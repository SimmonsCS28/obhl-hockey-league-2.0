import { DomUtils, parseDocument } from 'htmlparser2';
import { leaguePriority } from '../../frontend/src/utils/leagueSelection.js';
import { sortByStandings } from '../../frontend/src/utils/standings.js';
import { parseGameDate } from '../../frontend/src/utils/gameTime.js';
import { demo } from './demo.mjs';

export async function request(base, path, { signal, token, method, body } = {}) {
  const response = await fetch(base + path, {
    signal,
    method,
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    const error = new Error('Gateway returned ' + response.status);
    error.status = response.status;
    throw error;
  }
  const text = await response.text();
  if (!text) return null;
  return response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
}

const get = (base, path, signal) => request(base, path, { signal });

export async function catalog(base, signal) {
  const [{ leagues }, seasons] = base
    ? await Promise.all([get(base, '/session-catalog', signal), get(base, '/seasons?type=ALL', signal)])
    : [demo, demo.seasons];
  return {
    leagues: [...leagues].sort(
      (a, b) => leaguePriority.indexOf(a.code) - leaguePriority.indexOf(b.code),
    ),
    competitions: seasons,
    seasons: seasons
      .filter((s) => s.type !== 'TOURNAMENT')
      .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))),
  };
}

function announcementContent(html) {
  const spaced = (html || '').replace(/<br\s*\/?\s*>|<\/(p|li|div)>/gi, '\n');
  const nodes = parseDocument(spaced).children;
  const links = new Map();
  for (const anchor of DomUtils.getElementsByTagName('a', nodes)) {
    const url = anchor.attribs.href?.trim();
    if (url && /^https?:\/\//i.test(url)) links.set(url, DomUtils.innerText(anchor).trim() || url);
  }
  return {
    text: DomUtils.innerText(nodes)
      .replace(/\u00a0/g, ' ')
      .trim(),
    links: Array.from(links, ([url, label]) => ({ url, label })),
  };
}

export async function noticesFor(base, leagueId, signal) {
  const audience = leagueId == null ? '' : '&leagueDefinitionId=' + leagueId;
  const rows = base
    ? await get(base, '/announcements?activeOnly=true' + audience, signal)
    : demo.notices;
  return rows
    .filter((row) => row.leagueDefinitionId == null || row.leagueDefinitionId === leagueId)
    .map((row) => ({
      ...row,
      ...announcementContent(row.content),
    }));
}

// Each league response contains the same OBHL-wide posts.
export async function memberNotices(base, audience, signal) {
  const ids = audience ? audience.split(',').map(Number) : [null];
  const feeds = await Promise.allSettled(ids.map((id) => noticesFor(base, id, signal)));
  if (feeds.every((feed) => feed.status === 'rejected')) throw new Error('Announcements unavailable');
  const unique = new Map();
  for (const feed of feeds) {
    for (const notice of feed.value || []) unique.set(notice.id, notice);
  }
  return {
    rows: [...unique.values()].sort((a, b) =>
      String(b.startDate || b.createdAt || '').localeCompare(String(a.startDate || a.createdAt || '')),
    ),
    partial: feeds.some((feed) => feed.status === 'rejected'),
  };
}

function namedGame(game, names) {
  return {
    ...game,
    away: names.get(game.awayTeamId) || game.awayTeamName || 'To be decided',
    home: names.get(game.homeTeamId) || game.homeTeamName || 'To be decided',
  };
}

export async function competition(base, seasonId, signal) {
  if (seasonId == null) return { games: [], teams: [] };
  const [games, teams] = base
    ? await Promise.all([
        get(base, '/games?seasonId=' + seasonId, signal),
        get(base, '/teams?seasonId=' + seasonId, signal),
      ])
    : [demo.games, demo.teams.filter((t) => (seasonId === 12 ? t.id >= 2 : t.id < 2))];
  const names = new Map(teams.map((t) => [t.id, t.name]));
  return {
    teams: sortByStandings(teams),
    games: games
      .filter((g) => g.seasonId === seasonId)
      .map((g) => namedGame(g, names))
      .sort(byDate),
  };
}

export function byDate(a, b) {
  return parseGameDate(a.gameDate) - parseGameDate(b.gameDate) || a.id - b.id;
}

export async function gameById(base, id, signal) {
  if (!/^[1-9][0-9]*$/.test(String(id))) throw new Error('Invalid game');
  const game = base
    ? await get(base, '/games/' + id, signal)
    : demo.games.find((g) => g.id === Number(id));
  if (!game) throw new Error('Game unavailable');
  const teams = base ? await get(base, '/teams?seasonId=' + game.seasonId, signal) : demo.teams;
  return namedGame(game, new Map(teams.map((t) => [t.id, t.name])));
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
