// Fictional data so a phone can preview the app without reaching a development machine.
const leagues = ['B', 'C', 'D', 'D2'].map((code, id) => ({ id: id + 1, code }));
const seasons = [
  { id: 11, leagueCode: 'C', sessionId: 1, sessionName: 'Winter 2026–27', status: 'active' },
  { id: 12, leagueCode: 'D', sessionId: 1, sessionName: 'Winter 2026–27', status: 'active' },
  { id: 13, leagueCode: 'C', sessionId: 2, sessionName: 'Summer 2026', status: 'completed' },
];
const teams = ['North Stars', 'Ice Cats', 'Owls', 'Comets', 'Foxes'].map((name, id) => ({
  id,
  name,
  teamColor: ['Gold', 'Lt. Blu', '#a3dfc0', '#ff947b', 'Purple'][id],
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
    id: 5,
    seasonId: 12,
    awayTeamId: 4,
    homeTeamId: 2,
    gameDate: evening(6, 2),
    status: 'scheduled',
    rink: 'North rink',
  },
  {
    id: 6,
    seasonId: 12,
    awayTeamId: 3,
    homeTeamId: 4,
    gameDate: evening(-6, 3),
    status: 'completed',
    awayScore: 1,
    homeScore: 3,
    rink: 'South rink',
  },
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
// Keep the same player IDs when a jersey changes. These names are fictional.
const players = [
  [2, 4, 4, 'Sam', 'Reed'],
  [2, 7, 7, 'Jo', 'Lane'],
  [2, 12, 12, 'Ari', 'Bell'],
  [2, 18, 18, 'Drew', 'Park'],
  [2, 23, 23, 'Vic', 'Snow'],
  [2, 44, 44, 'Lee', 'West'],
  [3, 2, 2, 'Jay', 'Cole'],
  [3, 8, 8, 'Eli', 'Ford'],
  [3, 14, 14, 'Max', 'Gray'],
  [3, 19, 19, 'Cam', 'Lake'],
  [3, 25, 25, 'Kit', 'Dale'],
  [3, 33, 33, 'Ren', 'Hill'],
  [0, 101, 9, 'Alex', 'Morgan', 100],
  [0, 102, 22, 'Quinn', 'Stone'],
  [1, 103, 9, 'Casey', 'Fox'],
  [1, 104, 30, 'Jamie', 'Pine'],
  [1, 105, 16, 'Jamie', 'Ellis', 101],
  [4, 106, 31, 'Alex', 'Morgan', 100],
  [4, 107, 15, 'Jamie', 'Ellis', 101],
  [4, 108, 5, 'Robin', 'Wells'],
].map(([teamId, id, jerseyNumber, firstName, lastName, userId]) => ({
  userId,
  teamId,
  id,
  jerseyNumber,
  firstName,
  lastName,
  seasonId: teamId < 2 ? 11 : 12,
}));
export const demo = { leagues, seasons, teams, games, notices, players };
