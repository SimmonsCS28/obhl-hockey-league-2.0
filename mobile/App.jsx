import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { preferredSeason, seasonForLeague } from '../frontend/src/utils/leagueSelection';
import { fmtGameDateTime } from '../frontend/src/utils/gameTime';
import { catalog, gamesFor, noticesFor, sections } from './hockey.mjs';

const base = process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/+$/, '');
const mint = '#a3dfc0';
const ice = '#f8fafc';

function useFeed(load, id, revision) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const finish = (value) => {
      if (!controller.signal.aborted) setResult({ id, revision, ...value });
    };
    load(base, id, controller.signal).then(
      (data) => finish({ data }),
      () => finish({ error: true }),
    );
    return () => controller.abort();
  }, [load, id, revision]);
  // A slow response from C must never render under the D heading.
  return result && result.id === id
    ? { ...result, refreshing: result.revision !== revision }
    : { refreshing: true };
}

function Selector({ label, value, options, choose }) {
  const [open, show] = useState(false);
  return (
    <View style={{ flex: label === 'League' ? 1 : 2.3 }}>
      <Pressable
        style={s.selector}
        accessibilityRole="button"
        accessibilityLabel={label + ', ' + value}
        disabled={!options.length}
        onPress={() => show(true)}
      >
        <Text style={s.label}>{label}</Text>
        <Text style={s.choice}>
          {value}
          {options.length ? '  ▾' : ''}
        </Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => show(false)}>
        <View style={s.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Dismiss"
            onPress={() => show(false)}
          />
          <SafeAreaView edges={['bottom']} style={s.sheet}>
            <Text style={s.heading}>{label}</Text>
            <ScrollView>
              {options.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.name === value }}
                  style={s.option}
                  onPress={() => {
                    choose(item);
                    show(false);
                  }}
                >
                  <Text style={[s.body, item.name === value && { color: mint }]}>{item.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable accessibilityRole="button" style={s.option} onPress={() => show(false)}>
              <Text style={s.label}>Cancel</Text>
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

function Game({ game }) {
  const scored = ['completed', 'in_progress'].includes(game.status);
  const when = fmtGameDateTime(game.gameDate, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <View style={s.card}>
      <Text style={s.label}>{when ? when + ' CT' : 'Time pending'}</Text>
      {['away', 'home'].map((side) => (
        <View key={side} style={s.row}>
          <Text style={[s.team, { flex: 1 }]}>{game[side]}</Text>
          {scored && <Text style={s.team}>{game[side + 'Score'] ?? '–'}</Text>}
        </View>
      ))}
      <Text style={s.detail}>
        {[
          game.status === 'in_progress' ? 'Live' : game.status === 'completed' ? 'Final' : game.status,
          game.venue,
          game.rink,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </View>
  );
}

function Retry({ message, retry }) {
  return (
    <Pressable accessibilityRole="button" style={s.option} onPress={retry}>
      <Text style={s.body}>{message} Tap to retry.</Text>
    </Pressable>
  );
}

function Board({ data, revision, refresh, refreshing }) {
  const [selection, select] = useState(null);
  const [tab, setTab] = useState('Home');
  const initial = preferredSeason(data.seasons);
  const league =
    data.leagues.find((l) => l.code === (selection?.code ?? initial?.leagueCode)) ?? data.leagues[0];
  const choices = data.seasons.filter((s) => s.leagueCode === league.code);
  const season = choices.find((s) => s.id === selection?.id) ?? preferredSeason(choices);
  const games = useFeed(gamesFor, season?.id, revision);
  const news = useFeed(noticesFor, league.id, revision);
  const groups = sections(games.data || []);
  const home = tab === 'Home';
  const highlights = groups
    .filter((group) => group.title !== 'Schedule updates')
    .map((group) => ({ ...group, data: group.title === 'Live' ? group.data : group.data.slice(0, 1) }));
  return (
    <>
      <View style={s.header}>
        <Text style={s.brand}>OBHL{!base && '   /   DEMO'}</Text>
        <View style={s.row}>
          <Selector
            label="League"
            value={league.code}
            options={data.leagues.map((l) => ({ ...l, name: l.code }))}
            choose={(l) =>
              select({ code: l.code, id: seasonForLeague(data.seasons, l.code, season, [])?.id })
            }
          />
          <Selector
            label="Session"
            value={season?.sessionName || season?.name || 'No sessions'}
            options={choices.map((s) => ({ ...s, name: s.sessionName || s.name }))}
            choose={(item) => select({ code: league.code, id: item.id })}
          />
        </View>
      </View>
      <SectionList
        key={[tab, league.id, season?.id].join('/')}
        sections={home ? highlights : groups}
        contentContainerStyle={s.list}
        stickySectionHeadersEnabled={false}
        onRefresh={refresh}
        refreshing={refreshing || games.refreshing || (home && news.refreshing)}
        keyExtractor={(item) => String(item.id)}
        renderSectionHeader={({ section }) => <Text style={s.heading}>{section.title}</Text>}
        renderItem={({ item }) => <Game game={item} />}
        ListEmptyComponent={
          games.error ? (
            <Retry message="Games unavailable." retry={refresh} />
          ) : games.data ? (
            <Text style={s.body}>
              {season ? 'No games to show.' : 'No sessions for ' + league.code + ' League yet.'}
            </Text>
          ) : null
        }
        ListFooterComponent={
          home && (
            <View>
              <Text style={s.heading}>Announcements</Text>
              {news.error && <Retry message="Announcements unavailable." retry={refresh} />}
              {news.data?.length === 0 && <Text style={s.body}>No current announcements.</Text>}
              {news.data?.map((item) => (
                <View key={item.id} style={s.card}>
                  <Text style={s.label}>
                    {item.leagueDefinitionId == null ? 'OBHL-wide' : league.code + ' League'}
                  </Text>
                  <Text style={s.team}>{item.title}</Text>
                  <Text style={s.body}>{item.text}</Text>
                </View>
              ))}
            </View>
          )
        }
      />
      <View style={s.tabs}>
        {['Home', 'Games'].map((name) => (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === name }}
            style={[s.tab, tab === name && s.selected]}
            onPress={() => setTab(name)}
          >
            <Text style={[s.choice, tab === name && { color: mint }]}>{name}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

const loadCatalog = (url, _id, signal) => catalog(url, signal);

function Phone() {
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  const result = useFeed(loadCatalog, 'catalog', revision);
  if (result.data?.leagues.length)
    return (
      <Board data={result.data} revision={revision} refresh={refresh} refreshing={result.refreshing} />
    );
  return result.refreshing ? (
    <ActivityIndicator color={mint} />
  ) : (
    <Retry message="League directory unavailable." retry={refresh} />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.phone}>
        <StatusBar barStyle="light-content" />
        <Phone />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  phone: { flex: 1, backgroundColor: '#0d1014', justifyContent: 'center' },
  header: { padding: 18, gap: 14, borderBottomWidth: 1, borderBottomColor: '#30373e' },
  brand: { color: '#ff555c', fontSize: 18, fontWeight: '900', letterSpacing: 3 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  selector: { borderWidth: 1, borderColor: '#455059', borderRadius: 9, padding: 12, gap: 4 },
  choice: { color: ice, fontSize: 17, fontWeight: '700' },
  label: { color: mint, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  list: { paddingHorizontal: 18, paddingVertical: 12 },
  heading: { color: ice, fontWeight: '800', fontSize: 27, marginTop: 12, marginBottom: 14 },
  card: { backgroundColor: '#171d23', borderRadius: 14, padding: 18, marginBottom: 12, gap: 9 },
  team: { color: ice, fontWeight: '700', fontSize: 21, fontVariant: ['tabular-nums'] },
  body: { color: '#e0e6ea', fontSize: 17, lineHeight: 25 },
  detail: { color: '#b5c0ca', textTransform: 'capitalize', fontSize: 15 },
  tabs: { flexDirection: 'row', backgroundColor: '#171d23' },
  tab: { flex: 1, alignItems: 'center', padding: 16, borderTopWidth: 3, borderTopColor: 'transparent' },
  selected: { borderTopColor: '#ff555c' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0009' },
  sheet: { backgroundColor: '#171d23', padding: 20, maxHeight: '80%' },
  option: { padding: 16, minHeight: 48 },
});
