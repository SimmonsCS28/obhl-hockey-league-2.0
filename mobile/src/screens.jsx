import React, { useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Share,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { assignedLeagueCodes, seasonForLeague } from '../../frontend/src/utils/leagueSelection';
import {
  arenaAddress,
  directions,
  rinkLabel,
  competition,
  gameById,
  memberNotices,
  sections,
} from './hockey.mjs';
import { nextGame, sessionKey, simultaneousGames } from './member.mjs';
import { base } from './session';
import { LeagueContext, useFeed } from './state';
import { canPractice } from './scorebook.mjs';
import { color } from './theme.mjs';
import { Jersey, Button, GameCard, Icon, Picker, s, usePageStyle, when } from './ui';

function Page({ children, refreshing = false }) {
  const { refresh, warning } = useContext(LeagueContext);
  const page = usePageStyle();
  return (
    <ScrollView
      contentContainerStyle={page}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          tintColor={color.accent}
          colors={[color.accent]}
          progressBackgroundColor={color.raised}
        />
      }
    >
      {!!warning && <Text style={s.detail}>{warning}</Text>}
      {children}
    </ScrollView>
  );
}
function Status({ feed, label }) {
  const { refresh } = useContext(LeagueContext);
  if (feed.error)
    return (
      <Button
        secondary
        title={
          (feed.data
            ? label + ' saved at ' + new Date(feed.updated).toLocaleTimeString()
            : label + ' unavailable') + ' · Retry'
        }
        onPress={refresh}
      />
    );
  if (!feed.data && feed.refreshing)
    return <ActivityIndicator accessibilityLabel={'Loading ' + label} color={color.accent} />;
  return null;
}
function Filters() {
  const { index, data, league, season, choices, select, member, browse, setBrowse } =
    useContext(LeagueContext);
  const codes = assignedLeagueCodes(member?.memberships || []);
  const restricted = codes.length > 0 && codes.length < data?.leagues.length;
  if (!league) return <Status feed={index} label="League directory" />;
  const items = data.leagues
    .filter((l) => !restricted || browse || codes.includes(l.code))
    .map((l) => ({ id: l.code, name: l.code }));
  const toggle = browse ? 'My leagues' : 'Browse all leagues';
  if (restricted) items.push({ id: 'toggle', name: toggle, keepOpen: true });
  return (
    <>
      <Status feed={index} label="League directory" />
      <View style={[s.row, { alignItems: 'stretch', flexWrap: 'wrap' }]}>
        <Picker
          label="League"
          value={league.code}
          items={items}
          choose={(item) => {
            if (item.id === 'toggle') {
              setBrowse(!browse);
              if (browse && !codes.includes(league.code)) select(null);
              return;
            }
            select({
              code: item.id,
              id: seasonForLeague(data.seasons, item.id, season, member?.memberships || [])?.id,
            });
          }}
        />
        <Picker
          label="Session"
          value={season?.sessionName || season?.name || 'No sessions'}
          items={choices.map((c) => ({ id: c.id, name: c.sessionName || c.name }))}
          choose={(item) => select({ code: league.code, id: item.id })}
        />
      </View>
    </>
  );
}
function Groups({ games, empty }) {
  const groups = sections(games);
  return groups.length ? (
    groups.map((group) => (
      <React.Fragment key={group.title}>
        <Text style={s.heading}>{group.title}</Text>
        {group.data.map((game) => (
          <GameCard key={game.id} game={game} />
        ))}
      </React.Fragment>
    ))
  ) : (
    <Text style={s.detail}>{empty}</Text>
  );
}
function MemberStatus() {
  const { member, session } = useContext(LeagueContext);
  if (!member) return session ? <Text style={s.detail}>Waiting for your schedule…</Text> : null;
  return (
    <>
      {member.stale && (
        <Text style={s.detail}>Saved schedule · {new Date(member.updated).toLocaleString()}</Text>
      )}
      {member.missing.length > 0 && (
        <Text style={s.detail}>Partial schedule. Missing {member.missing.join(', ')}.</Text>
      )}
    </>
  );
}
function Announcements({ news, rows }) {
  const { data } = useContext(LeagueContext);
  const leagues = data?.leagues || [];
  return (
    <>
      <Text style={s.heading}>Announcements</Text>
      <Status feed={news} label="Announcements" />
      {rows?.length === 0 && <Text style={s.detail}>No current announcements.</Text>}
      {rows?.map((n) => (
        <View key={n.id} style={s.card}>
          <Text style={s.label}>
            {n.leagueDefinitionId == null
              ? 'OBHL-wide'
              : leagues.find((l) => l.id === n.leagueDefinitionId)?.code + ' League'}
          </Text>
          <Text style={s.heading}>{n.title}</Text>
          <Text style={s.body}>{n.text}</Text>
          {n.links.map((link) => (
            <Pressable
              key={link.url}
              accessibilityRole="link"
              style={{ minHeight: 48, justifyContent: 'center' }}
              onPress={() => Linking.openURL(link.url).catch(() => alert('Unable to open this link.'))}
            >
              <Text style={[s.body, { color: color.accent, textDecorationLine: 'underline' }]}>
                {link.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ))}
    </>
  );
}

export function Home() {
  const { league, season, board, news } = useContext(LeagueContext);
  const games = board.data?.games || [];
  const next = nextGame(games);
  const live = games.filter((g) => g.status === 'in_progress' && g.id !== next?.id);
  const last = games.filter((g) => g.status === 'completed').at(-1);
  return (
    <Page refreshing={board.refreshing || news.refreshing}>
      <Text style={s.title}>Around the league</Text>
      <Filters />
      <Status feed={board} label="Games" />
      {next && <GameCard game={{ ...next, leagueCode: league?.code }} featured />}
      {live.map((game) => (
        <GameCard key={game.id} game={{ ...game, leagueCode: league.code }} />
      ))}
      {league && !season && <Text style={s.detail}>No sessions for {league.code} League yet.</Text>}
      {season && board.data && !next && !last && <Text style={s.detail}>No upcoming games.</Text>}
      <Announcements news={news} rows={news.data} />
      {last && (
        <>
          <Text style={s.heading}>Latest result</Text>
          <GameCard game={{ ...last, leagueCode: league?.code }} />
        </>
      )}
    </Page>
  );
}

function PersonalOverview({ games, scoped, selected, code }) {
  const navigation = useNavigation();
  const { member, data, revision } = useContext(LeagueContext);
  const codes = assignedLeagueCodes(scoped);
  const audience = (data?.leagues || [])
    .filter((l) => codes.includes(l.code))
    .map((l) => l.id)
    .join(',');
  const news = useFeed(memberNotices, audience, revision, Boolean(data));
  const personal = nextGame(games);
  const simultaneous = simultaneousGames(games, personal);
  const last = games.filter((g) => g.status === 'completed').at(-1);
  const teams = (member.teams || []).filter((team) => scoped.some((m) => m.seasonId === team.seasonId));
  return (
    <>
      {personal ? (
        <>
          <Text style={s.heading}>
            {personal.status === 'in_progress' ? 'Your live game' : 'Your next game'}
          </Text>
          <GameCard game={personal} featured />
          {canPractice(member, personal.seasonId) && <ScoreButton game={personal} />}
          {simultaneous.map((other) => (
            <Pressable
              key={other.id}
              accessibilityRole="button"
              style={[s.card, s.row]}
              onPress={() => navigation.navigate('Game', { id: String(other.id) })}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[s.label, { color: color.warning }]}>
                  Same start time · {other.leagueCode} League
                </Text>
                <Text style={s.body}>
                  {other.away} at {other.home}
                </Text>
                <Text style={s.detail}>{rinkLabel(other.rink)}</Text>
              </View>
              <Icon name="chevron-forward" size={20} color={color.accent} />
            </Pressable>
          ))}
        </>
      ) : (
        <Text style={s.detail}>
          {scoped.length ? 'No upcoming games or shifts.' : 'No active league assignments.'}
        </Text>
      )}
      <Button
        title="My Week · Full schedule"
        secondary
        onPress={() => navigation.navigate('Week', { selected, code })}
      />
      {teams.length > 0 && (
        <Text style={s.heading}>{teams.length === 1 ? 'Your team' : 'Your teams'}</Text>
      )}
      {teams.map((team) => (
        <TeamRow key={team.id} team={team} rank={team.rank} seasonId={team.seasonId} />
      ))}
      {last && (
        <>
          <Text style={s.heading}>
            {last.outcome ? 'Latest result · ' + last.outcome : 'Latest result'}
          </Text>
          <GameCard game={last} />
        </>
      )}
      <Announcements news={news} rows={news.data?.rows} />
      {news.data?.partial && <Text style={s.detail}>Some league announcements could not refresh.</Text>}
    </>
  );
}
export function Games({ navigation }) {
  const { board, season, member } = useContext(LeagueContext);
  return (
    <Page refreshing={board.refreshing}>
      <Text style={s.title}>Games</Text>
      {!base && season?.id === 12 && canPractice(member, 12) && (
        <Button title="Try scorekeeping" secondary onPress={() => navigation.navigate('Practice')} />
      )}
      <Filters />
      <Status feed={board} label="Games" />
      {board.data && (
        <Groups
          games={board.data.games.map((game) => ({ ...game, leagueCode: season?.leagueCode }))}
          empty={season ? 'No games scheduled.' : 'No sessions yet.'}
        />
      )}
    </Page>
  );
}
function TeamRow({ team, rank, seasonId }) {
  const navigation = useNavigation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Open team schedule"
      style={[s.card, s.row]}
      onPress={() => navigation.navigate('Team', { seasonId: String(seasonId), id: String(team.id) })}
    >
      <Text style={s.label}>#{rank}</Text>
      <Jersey color={team.teamColor} />
      <View style={{ flex: 1 }}>
        {team.leagueCode && <Text style={s.label}>{team.leagueCode} League</Text>}
        <Text style={[s.body, s.strong]}>{team.name}</Text>
        <Text style={s.detail}>
          {(team.wins || 0) + (team.overtimeWins || 0)} W ·{' '}
          {(team.losses || 0) + (team.overtimeLosses || 0)} L · {team.ties || 0} T
        </Text>
      </View>
      <Text style={s.body}>{team.points || 0} pts</Text>
      <Icon name="chevron-forward" color={color.accent} size={18} />
    </Pressable>
  );
}
export function Standings() {
  const { board, season } = useContext(LeagueContext);
  return (
    <Page refreshing={board.refreshing}>
      <Text style={s.title}>Standings</Text>
      <Filters />
      <Status feed={board} label="Standings" />
      {board.data?.teams.length === 0 && <Text style={s.detail}>No teams in this selection.</Text>}
      {board.data?.teams.map((team, i) => (
        <TeamRow key={team.id} team={team} rank={i + 1} seasonId={season.id} />
      ))}
    </Page>
  );
}
export function Member() {
  const { session } = useContext(LeagueContext);
  return <MemberSchedule key={session?.id ?? 'guest'} overview />;
}

export function Week({ route }) {
  const { session } = useContext(LeagueContext);
  return <MemberSchedule key={session?.id ?? 'guest'} initialFilter={route.params} />;
}

function MemberSchedule({ overview = false, initialFilter }) {
  const navigation = useNavigation();
  const { session, member, data } = useContext(LeagueContext);
  const [selected, setSelected] = useState(initialFilter?.selected ?? null);
  const [code, setCode] = useState(initialFilter?.code ?? 'All');
  if (!session)
    return (
      <Page>
        <Text style={s.title}>My OBHL</Text>
        <Text style={s.body}>See your teams, scores and shifts across leagues.</Text>
        <Button title="Sign in" onPress={() => navigation.navigate('Account')} />
      </Page>
    );
  const memberships = member?.memberships || [];
  const sessions = Array.from(
    new Map(
      memberships.map((m) => [
        sessionKey(m),
        { id: sessionKey(m), name: m.sessionName || m.leagueCode + ' League' },
      ]),
    ).values(),
  );
  const upcoming = nextGame(member?.games || []);
  const initial =
    memberships.find((m) => m.seasonId === upcoming?.seasonId) ||
    memberships.find((m) => data?.seasons.some((c) => c.id === m.seasonId && c.status === 'active')) ||
    memberships[0];
  const current =
    sessions.find((item) => item.id === selected) ||
    (initial && sessions.find((item) => item.id === sessionKey(initial)));
  const scoped = memberships.filter((m) => sessionKey(m) === current?.id);
  const codes = assignedLeagueCodes(scoped);
  const active = codes.includes(code) ? code : 'All';
  const games =
    member?.games.filter(
      (g) =>
        scoped.some((m) => m.seasonId === g.seasonId) && (active === 'All' || g.leagueCode === active),
    ) || [];
  return (
    <Page>
      {overview && (
        <>
          <Text style={s.label}>My OBHL</Text>
          <Text style={s.title}>{member?.username}</Text>
        </>
      )}
      <MemberStatus />
      {current && (
        <View style={[s.row, { flexWrap: 'wrap', alignItems: 'stretch' }]}>
          <Picker
            label="League"
            value={active}
            items={['All', ...codes].map((name) => ({ id: name, name }))}
            choose={(item) => setCode(item.id)}
          />
          <Picker
            label="Session"
            value={current.name}
            items={sessions}
            choose={(item) => {
              setSelected(item.id);
              setCode('All');
            }}
          />
        </View>
      )}
      {member &&
        (overview ? (
          <PersonalOverview
            games={games}
            scoped={scoped.filter((m) => active === 'All' || m.leagueCode === active)}
            selected={current?.id}
            code={active}
          />
        ) : (
          <Groups
            games={games}
            empty={
              memberships.length
                ? 'No games or shifts in this selection.'
                : 'No active league assignments.'
            }
          />
        ))}
    </Page>
  );
}
function ScoreButton({ game }) {
  const navigation = useNavigation();
  return (
    <Button
      title="Practice scorekeeping"
      onPress={() =>
        !base && game.id === 2
          ? navigation.navigate('Practice')
          : navigation.navigate('GamePractice', { id: String(game.id) })
      }
    />
  );
}
export function Game({ route, navigation }) {
  const { data, revision, member } = useContext(LeagueContext);
  const [tick, setTick] = useState(0);
  const feed = useFeed(gameById, route.params.id, revision + tick);
  const game = feed.data || member?.games.find((g) => String(g.id) === route.params.id);
  const season = data?.competitions.find((c) => c.id === game?.seasonId);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || game?.status !== 'in_progress') return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setTick((n) => n + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, [focused, game?.status]);
  const [mapError, setMapError] = useState(false);
  const [shareText, setShareText] = useState('');
  async function share() {
    const url = Platform.OS === 'web' ? window.location.href : 'obhl://game/' + game.id;
    const message =
      game.away + ' at ' + game.home + ' · ' + when(game) + ' · ' + rinkLabel(game.rink) + '\n' + url;
    try {
      await Share.share({ message });
    } catch {
      setShareText(message);
    }
  }
  return (
    <Page refreshing={feed.refreshing}>
      <Status feed={feed} label="Game" />
      {game && (
        <>
          <Text style={s.title}>{season?.sessionName || season?.name || 'Game'}</Text>
          <GameCard
            detail
            featured
            game={{ ...game, leagueCode: season?.leagueCode || game.leagueCode }}
          />
          <Button
            title="Directions to Sun Prairie Ice Arena"
            onPress={() => Linking.openURL(directions(Platform.OS)).catch(() => setMapError(true))}
          />
          {mapError && (
            <Text selectable style={s.detail}>
              Search Maps for {arenaAddress}.
            </Text>
          )}
          {canPractice(member, game.seasonId) && <ScoreButton game={game} />}
          <Button title="Share game" secondary onPress={share} />
          {!!shareText && (
            <Text selectable style={s.body}>
              {shareText}
            </Text>
          )}
          <Text style={s.heading}>Team schedules</Text>
          {['away', 'home'].map(
            (side) =>
              game[side + 'TeamId'] != null && (
                <Button
                  key={side}
                  secondary
                  title={game[side]}
                  onPress={() =>
                    navigation.navigate('Team', {
                      seasonId: String(game.seasonId),
                      id: String(game[side + 'TeamId']),
                    })
                  }
                />
              ),
          )}
        </>
      )}
    </Page>
  );
}
export function Team({ route }) {
  const { revision, data } = useContext(LeagueContext);
  const seasonId = Number(route.params.seasonId),
    id = Number(route.params.id);
  const feed = useFeed(competition, seasonId, revision, Number.isSafeInteger(seasonId) && seasonId > 0);
  const team = feed.data?.teams.find((t) => t.id === id);
  const season = data?.competitions.find((c) => c.id === seasonId);
  return (
    <Page refreshing={feed.refreshing}>
      <Status feed={feed} label="Team" />
      {team ? (
        <>
          <Text style={s.label}>
            {season?.leagueCode} League · {season?.sessionName || season?.name}
          </Text>
          <View style={s.row}>
            <Jersey color={team.teamColor} />
            <Text style={[s.title, { flex: 1 }]}>{team.name}</Text>
          </View>
          <Groups
            games={feed.data.games.filter((g) => [g.homeTeamId, g.awayTeamId].includes(id))}
            empty="No games scheduled."
          />
        </>
      ) : (
        !feed.refreshing && <Text style={s.detail}>Team unavailable.</Text>
      )}
    </Page>
  );
}
