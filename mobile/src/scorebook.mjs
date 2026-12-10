import { gameById, request } from './hockey.mjs';
import { demo } from './demo.mjs';
import { leagueRules } from '../../frontend/src/components/livescore/gameRules.js';

export const periods = leagueRules.periods;
const opener = { kind: 'Goal', team: 0, period: '1', clock: '13:42', player: 12, assists: [7] };
const equalizer = { kind: 'Goal', team: 1, period: '2', clock: '8:07', player: 19, assists: [] };
const winner = { kind: 'Goal', team: 0, period: '3', clock: '1:16', player: 4, assists: [23] };

export const scenarios = [
  {
    id: 'start',
    title: 'Start a game',
    hint: 'Tap a goal or shot as it happens. Add jersey numbers when play stops.',
    initial: { period: '1', events: [], final: false },
  },
  {
    id: 'cover',
    title: 'Cover a shift',
    hint: 'Take over a 1–1 game in the second. Record a penalty, then add a goal and its assists.',
    initial: { period: '2', events: [opener, equalizer], final: false },
  },
  {
    id: 'correct',
    title: 'Correct a final score',
    hint: 'Reopen a 2–1 final. Tap the last goal to correct or remove it, then review the result.',
    initial: { period: '3', events: [opener, equalizer, winner], final: true },
  },
];

export function clockTime(input, period) {
  if (!input) return '';
  if (!/^\d{1,4}$/.test(input)) return null;
  const seconds = Number(input.slice(-2));
  const minutes = Number(input.slice(0, -2));
  if (seconds >= 60 || minutes * 60 + seconds > leagueRules.maxMinutes(period) * 60) return null;
  return minutes + ':' + String(seconds).padStart(2, '0');
}

export function totals(events, team) {
  const own = events.filter((event) => event.team === team);
  const goals = own.filter((event) => event.kind === 'Goal');
  return {
    goals: goals.length,
    shots: goals.length + own.filter((event) => event.kind === 'Shot').length,
    minutes: own.reduce((sum, event) => sum + (event.kind === 'Penalty' ? event.minutes : 0), 0),
    byPeriod: periods.map((period) => goals.filter((event) => event.period === period).length),
  };
}

// League game rules 2, 5 and 14b.
export const penaltyLengths = [
  { clock: 'Running time', names: { 3: 'Minor', 6: 'Major' } },
  { clock: 'Stop time', names: { 2: 'Minor', 4: 'Double minor', 5: 'Major' } },
  { clock: 'Any time', names: { 10: 'Misconduct' } },
];

// The clock stops in overtime, and in the last three minutes of the third unless a team leads by four.
export function minorLength(period, clock, events) {
  if (period === 'OT') return 2;
  if (period !== '3' || !clock) return 3;
  const [minutes, seconds] = clock.split(':').map(Number);
  const lead = Math.abs(totals(events, 0).goals - totals(events, 1).goals);
  return minutes * 60 + seconds <= 180 && lead < 4 ? 2 : 3;
}

// Derive the scoreboard from the event list so edits and undo always reconcile.
export function changeGame(game, action) {
  if (game.final) return action.type === 'reopen' ? { ...game, final: false } : game;
  switch (action.type) {
    case 'period':
      return { ...game, period: action.period };
    case 'add':
      return { ...game, events: [...game.events, action.event] };
    case 'edit':
      return { ...game, events: game.events.map((e, i) => (i === action.index ? action.event : e)) };
    case 'remove':
      return { ...game, events: game.events.filter((_, i) => i !== action.index) };
    case 'finish':
      return { ...game, final: true };
    default:
      return game;
  }
}

export function canPractice(member, seasonId) {
  return Boolean(
    member?.admin ||
      member?.memberships.some(
        (m) =>
          m.seasonId === seasonId &&
          m.status === 'active' &&
          m.roles.some((role) => role === 'SCOREKEEPER' || role === 'LEAGUE_ADMIN'),
      ),
  );
}

export async function practiceTeams(base, id, signal) {
  const game = await gameById(base, id, signal);
  const clubs = await Promise.all(
    ['away', 'home'].map(async (side) => {
      const teamId = game[side + 'TeamId'];
      if (teamId == null) throw new Error('Teams pending');
      const rows = base
        ? await request(base, '/players?teamId=' + teamId + '&seasonId=' + game.seasonId, { signal })
        : demo.players;
      const players = rows
        .filter((p) => p.teamId === teamId && p.seasonId === game.seasonId && p.isActive !== false)
        .map((p) => ({
          id: p.id,
          number: p.jerseyNumber,
          name: [p.firstName, p.lastName].filter(Boolean).join(' '),
        }))
        .sort(
          (a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.name.localeCompare(b.name),
        );
      return {
        name: game[side],
        side: side === 'away' ? 'Away' : 'Home',
        color: game[side + 'TeamColor'],
        players,
      };
    }),
  );
  return { clubs, seasonId: game.seasonId };
}
