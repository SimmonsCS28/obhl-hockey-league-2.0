import { assignedLeagueCodes, preferredSeason } from '../../frontend/src/utils/leagueSelection.js';
import { parseGameDate } from '../../frontend/src/utils/gameTime.js';
import { byDate, competition, request } from './hockey.mjs';

export function defaultSeason(seasons, member) {
  const memberships = member?.memberships || [];
  const codes = assignedLeagueCodes(memberships);
  const eligible = seasons.filter((s) => !codes.length || codes.includes(s.leagueCode));
  return (
    preferredSeason(
      eligible.filter((s) => s.leagueCode === member?.preferred),
      memberships,
    ) || preferredSeason(eligible, memberships)
  );
}

export function sessionKey(season) {
  return season.sessionId
    ? 'session-' + season.sessionId
    : 'competition-' + (season.seasonId ?? season.id);
}

export function nextGame(games, now = Date.now()) {
  return (
    games.find((g) => g.status === 'in_progress') ||
    games.find((g) => g.status === 'scheduled' && parseGameDate(g.gameDate)?.getTime() >= now)
  );
}

export function simultaneousGames(games, first) {
  if (!first?.gameDate) return [];
  const start = parseGameDate(first.gameDate)?.getTime();
  return games.filter(
    (g) =>
      g.id !== first.id &&
      ['scheduled', 'in_progress'].includes(g.status) &&
      start != null &&
      parseGameDate(g.gameDate)?.getTime() === start,
  );
}

// A person can play and work the same game. Keep one destination with both duties.
export function personalGames(games, membership, shifts, userId) {
  const duties = new Map();
  for (const shift of shifts) {
    if (
      shift.seasonId !== membership.seasonId ||
      ['DECLINED', 'DROPPED', 'CANCELLED'].includes(shift.status)
    )
      continue;
    const labels = duties.get(shift.gameId) || [];
    labels.push(shift.role.toLowerCase() + (shift.status === 'PENDING' ? ' (pending)' : ''));
    duties.set(shift.gameId, labels);
  }
  return games.flatMap((game) => {
    if (game.seasonId !== membership.seasonId) return [];
    const roles = new Set(duties.get(game.id));
    if (membership.teamIds?.some((id) => id === game.homeTeamId || id === game.awayTeamId))
      roles.add('player');
    if (userId != null) {
      if (game.scorekeeperId === userId) roles.add('scorekeeper');
      if ([game.referee1Id, game.referee2Id].includes(userId)) roles.add('ref');
      if ([game.goalie1Id, game.goalie2Id].includes(userId)) roles.add('goalie');
    }
    if (!roles.size) return [];
    const { id, seasonId, away, home, venue, rink, gameDate, status, homeScore, awayScore } = game;
    return [
      {
        id,
        seasonId,
        away,
        home,
        venue,
        rink,
        gameDate,
        status,
        homeScore,
        awayScore,
        leagueCode: membership.leagueCode,
        duty: [...roles].join(' · '),
      },
    ];
  });
}

export async function loadMember(base, session, signal) {
  const read = (path) => request(base, path, { token: session.token, signal });
  // A denied staff action should never end a valid account session.
  let profile;
  try {
    profile = base ? await read('/auth/profile') : { username: 'Alex Morgan' };
  } catch (error) {
    error.expired = [401, 403].includes(error.status);
    throw error;
  }
  const [rows, preference, shifts] = base
    ? await Promise.all([
        read('/me/memberships'),
        read('/me/league-preference'),
        read('/shifts/my-assignments').catch(() => null),
      ])
    : [
        [
          {
            seasonId: 11,
            sessionId: 1,
            sessionName: 'Winter 2026–27',
            leagueCode: 'C',
            teamIds: [0],
            roles: ['PLAYER'],
            status: 'active',
          },
          {
            seasonId: 12,
            sessionId: 1,
            sessionName: 'Winter 2026–27',
            leagueCode: 'D',
            teamIds: [],
            roles: ['GOALIE'],
            status: 'active',
          },
        ],
        { leagueCode: session.preferred },
        [{ gameId: 2, seasonId: 12, role: 'GOALIE', status: 'CONFIRMED' }],
      ];
  const memberships = rows.filter((m) => m.status === 'active');
  const results = await Promise.allSettled(
    memberships.map(async (m) => {
      const { games } = await competition(base, m.seasonId, signal);
      // Imported registrations can predate an explicit membership-to-team link.
      let teamIds = m.teamIds;
      if (base && !teamIds?.length && m.roles.includes('PLAYER')) {
        const dashboard = await read('/user/dashboard?seasonId=' + m.seasonId);
        if (dashboard.team) teamIds = [dashboard.team.id];
      }
      return personalGames(games, { ...m, teamIds }, shifts || [], session.id);
    }),
  );
  const missing = memberships
    .filter((_, i) => results[i].status === 'rejected')
    .map((m) => m.leagueCode);
  if (!shifts) missing.push('staff assignments');
  return {
    username: profile.username,
    memberships,
    preferred: preference.leagueCode,
    games: results.flatMap((r) => r.value || []).sort(byDate),
    missing,
    updated: Date.now(),
  };
}
