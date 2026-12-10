import React, { useCallback, useContext, useEffect, useState } from 'react';
import {
  AppState,
  Image,
  Platform,
  Pressable,
  StatusBar,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { Saira_400Regular } from '@expo-google-fonts/saira/400Regular';
import { Saira_700Bold } from '@expo-google-fonts/saira/700Bold';
import { SairaCondensed_700Bold } from '@expo-google-fonts/saira-condensed/700Bold';
import { SairaCondensed_900Black } from '@expo-google-fonts/saira-condensed/900Black';
import { catalog, competition, noticesFor, request } from './hockey.mjs';
import { defaultSeason, loadMember } from './member.mjs';
import { base, restore, saveSession, readWeek, saveWeek, clearWeek } from './session';
import { color as palette, font } from './theme.mjs';
import { Icon, s } from './ui';
import { Practice, Scorebook } from './Practice';
import { Account } from './Account';
import { Home, Games, Standings, Member, Week, Game, Team } from './screens';
import { LeagueContext, useFeed } from './state';

// Hold the launch image until the saved login and fonts are ready.
SplashScreen.preventAutoHideAsync().catch(() => {});

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();
const icons = { Home: 'home', Games: 'calendar', Standings: 'podium', 'My OBHL': 'person' };
const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: palette.bg,
    card: palette.elevated,
    text: palette.text,
    primary: palette.accent,
    border: palette.headerBorder,
  },
  fonts: {
    regular: { fontFamily: font.body },
    medium: { fontFamily: font.strong },
    bold: { fontFamily: font.strong },
    heavy: { fontFamily: font.display },
  },
};
const linking = {
  prefixes: [Linking.createURL('/'), 'obhl://'],
  config: {
    initialRouteName: 'League',
    screens: {
      League: {
        path: '',
        screens: { Home: '', Games: 'games', Standings: 'standings', 'My OBHL': 'me' },
      },
      ...(!base && { Practice: 'practice', Scorebook: 'practice/:scenario' }),
      GamePractice: 'game/:id/practice',
      Week: 'week',
      Game: { path: 'game/:id', alias: ['game/:id/preview', 'game/:id/live', 'game/:id/recap'] },
      Team: 'team/:seasonId/:id',
      Account: 'account',
    },
  },
};
function Header({ navigation }) {
  const { session } = useContext(LeagueContext);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: palette.bg }}>
      <View style={[s.row, { paddingHorizontal: 18, paddingVertical: 6 }]}>
        <Image
          source={require('../../frontend/src/assets/images/obi-logo-small.png')}
          style={{ width: 38, height: 46 }}
          resizeMode="contain"
        />
        <Text style={[s.title, { fontSize: 28, lineHeight: 34, letterSpacing: 2 }]}>OBHL</Text>
        <Text style={[s.label, { flex: 1 }]}>{!base ? 'Demo' : ''}</Text>
        <Pressable
          accessibilityRole="button"
          style={[s.row, { minHeight: 48, minWidth: 48 }]}
          onPress={() => navigation.navigate('Account')}
        >
          <Icon name="person-circle-outline" color={palette.accent} size={24} />
          <Text style={s.body}>{session ? 'Account' : 'Sign in'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
function League() {
  const { session } = useContext(LeagueContext);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  return (
    <Tabs.Navigator
      initialRouteName={session ? 'My OBHL' : 'Home'}
      backBehavior="history"
      screenOptions={({ route }) => ({
        header: (props) => <Header {...props} />,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.secondary,
        tabBarStyle: {
          height: insets.bottom + 62 + Math.max(0, fontScale - 1) * 16,
          paddingBottom: insets.bottom + 6,
        },
        tabBarAccessibilityLabel: route.name,
        tabBarLabel: ({ color }) => (
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
            style={{ color, fontSize: 13, fontFamily: font.label, includeFontPadding: false }}
          >
            {route.name}
          </Text>
        ),
        tabBarIcon: ({ color, size, focused }) => (
          <Icon name={icons[route.name] + (focused ? '' : '-outline')} color={color} size={size} />
        ),
      })}
    >
      <Tabs.Screen name="Home" component={Home} />
      <Tabs.Screen name="Games" component={Games} />
      <Tabs.Screen name="Standings" component={Standings} />
      <Tabs.Screen name="My OBHL" component={Member} />
    </Tabs.Navigator>
  );
}

const directory = (url, _id, signal) => catalog(url, signal);
function useLeague() {
  const [session, setSession] = useState(null);
  const [member, setMember] = useState(null);
  const [selection, select] = useState(null);
  const [browse, setBrowse] = useState(false);
  const [revision, setRevision] = useState(0);
  const [warning, warn] = useState('');
  const [ready, setReady] = useState(false);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const index = useFeed(directory, 'catalog', revision);
  useEffect(() => {
    restore()
      .then(setSession)
      .catch(() => warn('Please sign in again.'))
      .finally(() => setReady(true));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, []);
  async function login(value) {
    await saveSession(value);
    setMember(null);
    select(null);
    setBrowse(false);
    warn('');
    setSession(value);
  }
  async function logout() {
    await saveSession(null);
    setSession(null);
    setMember(null);
    select(null);
    setBrowse(false);
    warn('');
    if (session) {
      await clearWeek(session);
      if (base) request(base, '/auth/logout', { method: 'POST', token: session.token }).catch(() => {});
    }
  }
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function update() {
      const cached = await readWeek(session).catch(() => null);
      if (signal.aborted) return;
      if (cached) setMember((previous) => previous || { ...cached, stale: true });
      try {
        const data = await loadMember(base, session, signal);
        if (signal.aborted) return;
        setMember(data);
        warn('');
        if (!data.missing.length)
          await saveWeek(session, data).catch(() => warn('Could not save the schedule on this phone.'));
      } catch (error) {
        if (signal.aborted) return;
        if (error.expired) {
          await logout();
          warn('Session expired. Sign in again.');
          return;
        }
        setMember((previous) => previous && { ...previous, stale: true });
        warn('Could not refresh My Week. Pull down to retry.');
      }
    }
    update();
    return () => controller.abort();
  }, [session, revision]);
  async function prefer(code) {
    if (base)
      await request(base, '/me/league-preference', {
        method: 'PUT',
        token: session.token,
        body: { leagueCode: code },
      });
    const updated = { ...session, preferred: code };
    await saveSession(updated);
    setMember((previous) => ({ ...previous, preferred: code }));
    setSession(updated);
    select(null);
  }
  const data = index.data;
  const initial = defaultSeason(data?.seasons || [], member);
  const league =
    data?.leagues.find((l) => l.code === (selection?.code ?? initial?.leagueCode)) || data?.leagues[0];
  const choices = data?.seasons.filter((item) => item.leagueCode === league?.code) || [];
  const season = choices.find((item) => item.id === selection?.id) || defaultSeason(choices, member);
  const [tick, setTick] = useState(0);
  const board = useFeed(competition, season?.id, revision + tick);
  const news = useFeed(noticesFor, league?.id, revision, league != null);
  useEffect(() => {
    if (!board.data?.games.some((g) => g.status === 'in_progress')) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setTick((n) => n + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, [board.data]);
  return {
    ready,
    session,
    member,
    login,
    logout,
    prefer,
    warning,
    revision,
    refresh,
    index,
    data,
    league,
    season,
    choices,
    select,
    browse,
    setBrowse,
    board,
    news,
  };
}

export default function App() {
  const state = useLeague();
  const [loaded, failed] = useFonts({
    Saira_400Regular,
    Saira_700Bold,
    SairaCondensed_700Bold,
    SairaCondensed_900Black,
  });
  // A font problem should never keep anyone from their schedule.
  const ready = state.ready && (loaded || Boolean(failed));
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <LeagueContext.Provider value={state}>
        {ready && (
          <NavigationContainer linking={linking} theme={theme}>
            <Stack.Navigator
              screenOptions={{
                headerTintColor: palette.accent,
                headerTitleStyle: { color: palette.text, fontFamily: font.strong, fontSize: 18 },
                headerTitleAlign: 'center',
                headerBackButtonDisplayMode: 'minimal',
                // iPhone already slides. Android's default varies by version.
                ...(Platform.OS === 'android' && { animation: 'slide_from_right' }),
              }}
            >
              <Stack.Screen name="League" component={League} options={{ headerShown: false }} />
              <Stack.Screen name="Week" component={Week} options={{ title: 'My Week' }} />
              {!base && (
                <Stack.Group>
                  <Stack.Screen
                    name="Practice"
                    component={Practice}
                    options={{ title: 'Scorekeeping demos' }}
                  />
                  <Stack.Screen
                    name="Scorebook"
                    component={Scorebook}
                    options={{ title: 'Practice game' }}
                  />
                </Stack.Group>
              )}
              <Stack.Screen
                name="GamePractice"
                component={Scorebook}
                options={{ title: 'Practice game' }}
              />
              <Stack.Screen name="Game" component={Game} options={{ title: 'Game details' }} />
              <Stack.Screen name="Team" component={Team} options={{ title: 'Team schedule' }} />
              <Stack.Screen name="Account" component={Account} />
            </Stack.Navigator>
          </NavigationContainer>
        )}
      </LeagueContext.Provider>
    </SafeAreaProvider>
  );
}
