import { defaultSeason as websiteDefault } from '../../frontend/src/utils/leagueSelection.js';
import { parseGameDate } from '../../frontend/src/utils/gameTime.js';
import { demo } from './demo.mjs';
import { byDate, competition, request } from './hockey.mjs';

// The phone and the website open on the same league: saved choice, then membership, then C.
export function defaultSeason(seasons, member) {
  return websiteDefault(seasons, member?.memberships, member?.preferred);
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
    const homeTeam = membership.teamIds?.includes(game.homeTeamId);
    const awayTeam = membership.teamIds?.includes(game.awayTeamId);
    let outcome;
    if (status === 'completed' && homeTeam !== awayTeam && homeScore != null && awayScore != null) {
      const margin = homeTeam ? homeScore - awayScore : awayScore - homeScore;
      outcome = margin > 0 ? 'Win' : margin < 0 ? 'Loss' : 'Tie';
    }
    return [
      {
        outcome,
        id,
        seasonId,
        away,
        home,
        awayTeamColor: game.awayTeamColor,
        homeTeamColor: game.homeTeamColor,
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

function demoMemberships(userId, duty) {
  return demo.seasons
    .filter((season) => season.status === 'active')
    .map(({ id: seasonId, sessionId, sessionName, leagueCode, status }) => {
      const teamIds = demo.players
        .filter((p) => p.userId === userId && p.seasonId === seasonId)
        .map((p) => p.teamId);
      const roles = teamIds.length ? ['PLAYER'] : [];
      if (seasonId === 12) roles.push(duty);
      return { seasonId, sessionId, sessionName, leagueCode, status, teamIds, roles };
    });
}

// The gateway names account-wide roles only in the sign-in token; /auth/profile omits them.
// This decides what to show. The gateway still checks every request.
function isAdmin(token) {
  try {
    const claims = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(claims)).roles.includes('ADMIN');
  } catch {
    return false;
  }
}

// Admin tools stay on the website, which checks access again after its own sign-in.
export function adminUrl(base, member) {
  const allowed =
    member?.admin || member?.memberships.some((m) => m.roles.includes('LEAGUE_ADMIN')) || false;
  return base && allowed ? base.replace(/\/api\/v1$/, '') + '/admin' : null;
}

// Both stores require a privacy policy link inside the app.
export const privacyUrl = (base) =>
  (base ? base.replace(/\/api\/v1$/, '') : 'https://oldbuzzardhockey.com') + '/privacy';

export async function loadMember(base, session, signal) {
  const read = (path) => request(base, path, { token: session.token, signal });
  // A denied staff action should never end a valid account session.
  const scoring = !base && session.id === 101;
  const duty = scoring ? 'SCOREKEEPER' : 'GOALIE';
  let rows;
  try {
    rows = base ? await read('/me/memberships') : demoMemberships(session.id, duty);
  } catch (error) {
    // /auth/profile answers 400 for an expired token, so this read decides whether to sign in again.
    error.expired = error.status === 401;
    throw error;
  }
  const [profile, preference, shifts] = base
    ? await Promise.all([
        read('/auth/profile'),
        read('/me/league-preference'),
        read('/shifts/my-assignments').catch(() => null),
      ])
    : [
        { username: scoring ? 'Jamie Ellis' : 'Alex Morgan' },
        { leagueCode: session.preferred },
        [{ gameId: 2, seasonId: 12, role: duty, status: 'CONFIRMED' }],
      ];
  const memberships = rows.filter((m) => m.status === 'active');
  const results = await Promise.allSettled(
    memberships.map(async (m) => {
      const { games, teams } = await competition(base, m.seasonId, signal);
      // Imported registrations can predate an explicit membership-to-team link.
      let teamIds = m.teamIds;
      if (base && !teamIds?.length && m.roles.includes('PLAYER')) {
        const dashboard = await read('/user/dashboard?seasonId=' + m.seasonId);
        if (dashboard.team) teamIds = [dashboard.team.id];
      }
      return {
        games: personalGames(games, { ...m, teamIds }, shifts || [], session.id),
        teams: teams.flatMap((team, index) =>
          teamIds?.includes(team.id)
            ? [
                {
                  id: team.id,
                  name: team.name,
                  teamColor: team.teamColor,
                  seasonId: m.seasonId,
                  leagueCode: m.leagueCode,
                  rank: index + 1,
                  points: team.points,
                  wins: team.wins,
                  losses: team.losses,
                  overtimeWins: team.overtimeWins,
                  overtimeLosses: team.overtimeLosses,
                  ties: team.ties,
                },
              ]
            : [],
        ),
      };
    }),
  );
  const missing = memberships
    .filter((_, i) => results[i].status === 'rejected')
    .map((m) => m.leagueCode);
  if (!shifts) missing.push('staff assignments');
  return {
    username: profile.username,
    admin: isAdmin(session.token),
    memberships,
    preferred: preference.leagueCode,
    games: results.flatMap((r) => r.value?.games || []).sort(byDate),
    teams: results.flatMap((r) => r.value?.teams || []),
    missing,
    updated: Date.now(),
  };
}
