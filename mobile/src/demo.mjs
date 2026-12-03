// Fictional data so a phone can preview the app without reaching a development machine.
const leagues = ['B', 'C', 'D', 'D2'].map((code, id) => ({ id: id + 1, code }));
const seasons = [
  { id: 11, leagueCode: 'C', sessionId: 1, sessionName: 'Winter 2026–27', status: 'active' },
  { id: 12, leagueCode: 'D', sessionId: 1, sessionName: 'Winter 2026–27', status: 'active' },
  { id: 13, leagueCode: 'C', sessionId: 2, sessionName: 'Summer 2026', status: 'completed' },
];
const teams = ['North Stars', 'Ice Cats', 'Owls', 'Comets'].map((name, id) => ({
  id,
  name,
  wins: 6 - id,
  losses: 1 + id,
  points: 12 - 2 * id,
}));
function evening(days, hour, minute = 0) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString();
}
const games = [
  {
    id: 1,
    seasonId: 11,
    awayTeamId: 0,
    homeTeamId: 1,
    gameDate: evening(4, 2),
    status: 'scheduled',
    venue: 'Sun Prairie Ice Arena',
    rink: 'North rink',
  },
  {
    id: 2,
    seasonId: 12,
    awayTeamId: 2,
    homeTeamId: 3,
    gameDate: evening(2, 3, 15),
    status: 'scheduled',
    venue: 'Sun Prairie Ice Arena',
    rink: 'South rink',
  },
  {
    id: 3,
    seasonId: 13,
    awayTeamId: 1,
    homeTeamId: 0,
    gameDate: '2026-08-09T01:00:00',
    status: 'completed',
    awayScore: 3,
    homeScore: 4,
  },
  {
    id: 4,
    seasonId: 11,
    awayTeamId: 1,
    homeTeamId: 0,
    gameDate: evening(-4, 2),
    status: 'completed',
    awayScore: 2,
    homeScore: 1,
  },
];
const notices = [
  { id: 1, title: 'Use the west entrance', content: 'The main lobby is closed this weekend.' },
  {
    id: 2,
    leagueDefinitionId: 2,
    title: 'Captain check-in',
    content: 'Pick up your team packet before warmups.',
  },
  {
    id: 3,
    leagueDefinitionId: 3,
    title: 'Jersey pickup',
    content: 'Meet your captain by the south rink.',
  },
];
export const demo = { leagues, seasons, teams, games, notices };
