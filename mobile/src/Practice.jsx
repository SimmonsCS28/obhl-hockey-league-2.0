import React, { useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { textOn } from '../../frontend/src/constants/teamColors.js';
import { LeagueContext, useFeed } from './state';
import { base } from './session';
import { color, font } from './theme.mjs';
import { Jersey, Button, Icon, Picker, s, usePageStyle } from './ui';
import {
  changeGame,
  clockTime,
  canPractice,
  minorLength,
  penaltyLengths,
  practiceTeams,
  periods,
  scenarios,
  totals,
} from './scorebook.mjs';

export function Practice({ navigation }) {
  const page = usePageStyle();
  return (
    <ScrollView contentContainerStyle={page}>
      <Text style={s.title}>Try a game night</Text>
      <Text style={s.detail}>
        Practice with the Owls and Comets. Each game stays on this device and you can start over
        anytime.
      </Text>
      {scenarios.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          style={[s.card, s.row]}
          onPress={() => navigation.navigate('Scorebook', { scenario: item.id })}
        >
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={s.heading}>{item.title}</Text>
            <Text style={s.body}>{item.hint}</Text>
          </View>
          <Icon name="chevron-forward" color={color.accent} size={22} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

function playerLabel(player) {
  return (
    [player.number != null ? '#' + player.number : '', player.name].filter(Boolean).join(' ') ||
    'Player ' + player.id
  );
}
function Options({ values, selected, choose, label, club, names }) {
  return (
    <View style={styles.options}>
      {values.map((value) => {
        const player = club?.players.find((p) => p.id === value);
        const fill = club?.color || color.accent;
        const active = Array.isArray(selected) ? selected.includes(value) : selected === value;
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={[label, player ? playerLabel(player) : value, names?.[value]]
              .filter(Boolean)
              .join(' ')}
            accessibilityState={{ selected: active }}
            onPress={() => choose(value)}
            style={[
              styles.option,
              player
                ? { flexBasis: '45%', borderBottomColor: fill, borderBottomWidth: 3 }
                : values.length > 4 && { flexBasis: '28%' },
              active && { backgroundColor: fill },
            ]}
          >
            <Text style={[styles.bold, active && { color: textOn(fill) }]}>
              {player ? (player.number == null ? '–' : '#' + player.number) : value}
            </Text>
            {(player || names) && (
              <Text style={[s.detail, { textAlign: 'center' }, active && { color: textOn(fill) }]}>
                {player ? player.name : names[value]}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

function EventForm({ clubs, events, initial, editing, save, remove, cancel }) {
  const [event, setEvent] = useState(initial);
  const [digits, setDigits] = useState((initial.clock || '').replace(':', ''));
  const clock = clockTime(digits, event.period);
  const club = clubs[event.team];
  const ids = club.players.map((p) => p.id);
  const update = (patch) => setEvent((previous) => ({ ...previous, ...patch }));
  const goal = event.kind === 'Goal';
  // Suggest the right minor for the clock until the scorer picks a length.
  const minutes = event.minutes ?? minorLength(event.period, clock, events);
  const assists = event.assists || [];
  function assist(playerId) {
    if (assists.includes(playerId)) update({ assists: assists.filter((n) => n !== playerId) });
    else if (assists.length < 2) update({ assists: [...assists, playerId] });
  }
  const headerHeight = useHeaderHeight();
  const page = usePageStyle();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={page}>
        <View style={s.row}>
          <Jersey color={club.color} />
          <Text style={s.label}>{club.name} · Practice</Text>
        </View>
        <Text style={s.title}>{event.kind} details</Text>
        <Text style={s.body}>Period</Text>
        <Options
          label="Period"
          values={periods}
          selected={event.period}
          choose={(period) => update({ period })}
        />
        <Text style={s.body}>Time remaining {clock ? '· ' + clock : '(optional)'}</Text>
        <TextInput
          accessibilityLabel="Time remaining"
          style={s.field}
          placeholder="Enter 845 for 8:45"
          placeholderTextColor={color.secondary}
          selectionColor={color.accent}
          cursorColor={color.accent}
          keyboardType="number-pad"
          maxLength={4}
          value={digits}
          onChangeText={setDigits}
        />
        {clock === null && (
          <Text accessibilityRole="alert" style={s.body}>
            Enter minutes and seconds within this period.
          </Text>
        )}
        {event.kind !== 'Shot' && (
          <>
            <Text style={s.body}>{goal ? 'Scorer' : 'Player'} · Team roster</Text>
            {!ids.length && (
              <Text style={s.detail}>No players listed. You can still record the play.</Text>
            )}
            <Options
              label={goal ? 'Scorer' : 'Player'}
              club={club}
              values={ids}
              selected={event.player}
              choose={(playerId) =>
                update({
                  player: event.player === playerId ? null : playerId,
                  assists: assists.filter((n) => n !== playerId),
                })
              }
            />
            {goal ? (
              <>
                <Text style={s.body}>Assists · {assists.length} of 2</Text>
                <Options
                  label="Assist"
                  club={club}
                  values={ids.filter((n) => n !== event.player)}
                  selected={assists}
                  choose={assist}
                />
              </>
            ) : (
              <>
                <Picker
                  label="Penalty"
                  value={event.reason}
                  items={[
                    'Tripping',
                    'Hooking',
                    'Holding',
                    'Interference',
                    'Roughing',
                    'Slashing',
                    'High-sticking',
                    'Other',
                  ].map((name) => ({ name, id: name }))}
                  choose={(item) => update({ reason: item.name })}
                />
                {penaltyLengths.map(({ clock: when, names }) => (
                  <View key={when} style={{ gap: 8 }}>
                    <Text style={s.body}>{when} · Minutes</Text>
                    {when === 'Stop time' && (
                      <Text style={s.detail}>
                        Overtime, and the last 3 minutes of the third unless a team leads by 4.
                      </Text>
                    )}
                    <Options
                      label={when}
                      names={names}
                      values={Object.keys(names).map(Number)}
                      selected={minutes}
                      choose={(length) => update({ minutes: length })}
                    />
                  </View>
                ))}
              </>
            )}
          </>
        )}
        <Button
          title="Save play"
          disabled={clock === null}
          onPress={() => save({ ...event, clock, ...(event.kind === 'Penalty' && { minutes }) })}
        />
        {editing && <Button secondary title="Remove play" onPress={remove} />}
        <Button secondary title="Cancel" onPress={cancel} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function description(event, playing, club) {
  const label = (id) => {
    const player = club.players.find((p) => p.id === id);
    return player ? playerLabel(player) : 'Former roster player';
  };
  const details = [event.kind, event.player != null && label(event.player)];
  if (event.assists?.length) details.push('Assists ' + event.assists.map(label).join(', '));
  if (event.kind === 'Penalty') details.push(event.reason, event.minutes + ' min');
  if (playing && event.kind === 'Goal' && event.player == null) details.push('Tap to add scorer');
  return details.filter(Boolean).join(' · ');
}

function Summary({ scores, clubs }) {
  const labels = [...periods, 'Shots', 'Penalty min'];
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={[s.label, { flex: 1 }]}>Game sheet</Text>
        {clubs.map((club) => (
          <Text key={club.name} style={styles.column}>
            {club.name}
          </Text>
        ))}
      </View>
      {labels.map((label, i) => (
        <View key={label} style={s.row}>
          <Text style={[s.body, { flex: 1 }]}>{i < 3 ? 'Period ' + label : label}</Text>
          {scores.map((score, team) => (
            <Text key={team} style={styles.column}>
              {[...score.byPeriod, score.shots, score.minutes][i]}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

export function Scorebook({ route, navigation }) {
  const { member, session, revision, refresh, data } = useContext(LeagueContext);
  const assigned = route.name === 'GamePractice';
  const id = assigned ? route.params.id : '2';
  const scenario = scenarios.find((item) => item.id === (assigned ? 'start' : route.params.scenario));
  const feed = useFeed(practiceTeams, id, revision, !assigned || Boolean(member));
  if (assigned && !member)
    return <Button title="Open account" onPress={() => navigation.navigate('Account')} />;
  if (!scenario)
    return <Button title="Choose a practice game" onPress={() => navigation.replace('Practice')} />;
  if (feed.error) return <Button title="Could not load rosters · Retry" onPress={refresh} />;
  if (!feed.data) return <ActivityIndicator color={color.accent} />;
  const { clubs, seasonId } = feed.data;
  if (assigned && !canPractice(member, seasonId))
    return (
      <Text style={[s.body, s.page]}>
        Scorekeeping practice is available to this league’s scorekeepers and admins.
      </Text>
    );
  const league = data?.competitions.find((c) => c.id === seasonId)?.leagueCode;
  const key = assigned
    ? ['obhl.practice', base || 'demo', session.id, seasonId, id].join('.')
    : 'obhl.practice.' + scenario.id;
  return <PracticeGame key={key} storageKey={key} scenario={scenario} clubs={clubs} league={league} />;
}

function PracticeGame({ scenario, clubs, league, storageKey: key }) {
  const [history, setHistory] = useState([]);
  const game = history.at(-1);
  const setGame = (value) => setHistory([value]);
  const [editor, edit] = useState(null);
  const [review, setReview] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    let current = true;
    AsyncStorage.getItem(key)
      .then((value) => {
        if (current) setGame(value ? JSON.parse(value) : scenario.initial);
      })
      .catch(() => {
        if (current) {
          setStorageError(true);
          setGame(scenario.initial);
        }
      });
    return () => {
      current = false;
    };
  }, [key, scenario]);
  useEffect(() => {
    if (game) AsyncStorage.setItem(key, JSON.stringify(game)).catch(() => setStorageError(true));
  }, [game, key]);
  usePreventRemove(Boolean(editor || review), () => {
    edit(null);
    setReview(false);
  });
  if (!game) return <ActivityIndicator color={color.accent} />;
  function apply(action) {
    setHistory((current) => [...current.slice(-10), changeGame(current.at(-1), action)]);
    edit(null);
    setReview(false);
  }
  function add(kind, team) {
    const event = { kind, team, period: game.period };
    if (kind === 'Penalty') edit({ event: { ...event, reason: 'Tripping' } });
    else apply({ type: 'add', event });
  }
  if (editor)
    return (
      <EventForm
        clubs={clubs}
        events={game.events}
        initial={editor.event}
        editing={editor.index != null}
        cancel={() => edit(null)}
        save={(event) =>
          apply({ type: editor.index == null ? 'add' : 'edit', index: editor.index, event })
        }
        remove={() => apply({ type: 'remove', index: editor.index })}
      />
    );
  const scores = clubs.map((_, i) => totals(game.events, i));
  const playing = !game.final && !review;
  const latest = game.events.at(-1);
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1 }}>
      <ScrollView
        key={review ? 'review' : game.final ? 'final' : 'play'}
        contentContainerStyle={s.page}
      >
        <View style={s.row}>
          <Text style={[s.label, { flex: 1 }]}>{league ? league + ' League · ' : ''}Practice only</Text>
          <Text accessibilityLiveRegion="polite" style={styles.bold}>
            {game.final
              ? 'Final'
              : review
              ? 'Review'
              : game.period === 'OT'
              ? 'Overtime'
              : 'Period ' + game.period}
          </Text>
        </View>
        {storageError && (
          <Text style={s.detail}>
            Device storage unavailable. Changes may disappear when you leave.
          </Text>
        )}
        <View style={[s.row, { alignItems: 'stretch' }]}>
          {clubs.map((club, i) => (
            <View key={club.name} style={[styles.club, { borderTopColor: club.color }]}>
              <View style={s.row}>
                <Jersey color={club.color} />
                <Text style={s.detail}>{club.side}</Text>
              </View>
              <Text style={styles.bold}>{club.name}</Text>
              <Text
                accessibilityLiveRegion="polite"
                accessibilityLabel={club.name + ' ' + scores[i].goals + ' goals'}
                style={styles.score}
              >
                {scores[i].goals}
              </Text>
              <Text style={s.detail}>
                {scores[i].shots} {scores[i].shots === 1 ? 'shot' : 'shots'}
              </Text>
              {playing &&
                ['Goal', 'Shot', 'Penalty'].map((kind) => (
                  <Pressable
                    key={kind}
                    accessibilityRole="button"
                    accessibilityLabel={club.name + ' ' + kind}
                    onPress={() => add(kind, i)}
                    style={({ pressed }) => [
                      styles.action,
                      kind === 'Goal' && { backgroundColor: club.color, minHeight: 66 },
                      pressed && { opacity: 0.65 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.bold,
                        kind === 'Goal' && { color: textOn(club.color), fontSize: 20 },
                      ]}
                    >
                      + {kind}
                    </Text>
                  </Pressable>
                ))}
            </View>
          ))}
        </View>
        {playing ? (
          <>
            {latest?.kind === 'Goal' && latest.player == null && (
              <Button
                secondary
                title={'Add scorer for ' + clubs[latest.team].name}
                onPress={() => edit({ event: latest, index: game.events.length - 1 })}
              />
            )}
            <Options
              label="Period"
              values={periods}
              selected={game.period}
              choose={(period) => {
                if (period !== game.period) apply({ type: 'period', period });
              }}
            />
            <Text style={s.detail}>
              A goal includes a shot. Tap a play below to change it or add jersey numbers.
            </Text>
          </>
        ) : (
          <Summary scores={scores} clubs={clubs} />
        )}
        {review && (
          <>
            <Button title="Confirm final score" onPress={() => apply({ type: 'finish' })} />
            <Button secondary title="Keep editing" onPress={() => setReview(false)} />
          </>
        )}
        {game.final && (
          <Button title="Reopen practice game" onPress={() => apply({ type: 'reopen' })} />
        )}
        <Text style={s.heading}>Recent plays</Text>
        {playing && !game.events.length && (
          <Text style={s.detail}>Tap a team’s goal or shot to start.</Text>
        )}
        {game.events
          .map((event, index) => (
            <Pressable
              key={index}
              disabled={!playing}
              accessibilityRole={playing ? 'button' : undefined}
              onPress={() => edit({ event, index })}
              style={[s.card, s.row]}
            >
              <Jersey color={clubs[event.team].color} />
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={s.label}>
                  {clubs[event.team].name} · {event.period === 'OT' ? 'OT' : 'P' + event.period}
                  {event.clock ? ' · ' + event.clock : ''}
                </Text>
                <Text style={s.body}>{description(event, playing, clubs[event.team])}</Text>
              </View>
              {playing && <Icon name="chevron-forward" color={color.accent} size={20} />}
            </Pressable>
          ))
          .reverse()}
        {resetting ? (
          <>
            <Text style={s.body}>Restore the starting score and plays for this demo?</Text>
            <Button
              title="Restart demo"
              onPress={() => {
                setGame(scenario.initial);
                setResetting(false);
                setReview(false);
              }}
            />
            <Button secondary title="Cancel" onPress={() => setResetting(false)} />
          </>
        ) : (
          <Button secondary title="Start over" onPress={() => setResetting(true)} />
        )}
      </ScrollView>
      {playing && (
        <View style={[s.row, { padding: 12, backgroundColor: color.elevated }]}>
          <View style={{ flex: 1 }}>
            <Button
              secondary
              title="Undo"
              disabled={history.length < 2}
              onPress={() =>
                setHistory((current) => (current.length > 1 ? current.slice(0, -1) : current))
              }
            />
          </View>
          <View style={{ flex: 2 }}>
            <Button title="Review score" onPress={() => setReview(true)} />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 50,
    minHeight: 50,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: color.outline,
    backgroundColor: color.raised,
  },
  bold: {
    color: color.text,
    fontFamily: font.strong,
    fontSize: 17,
    includeFontPadding: false,
  },
  club: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    borderTopWidth: 4,
    backgroundColor: color.card,
  },
  score: {
    color: color.text,
    fontFamily: font.display,
    fontSize: 64,
    lineHeight: 68,
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
  action: {
    width: '100%',
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.outline,
    backgroundColor: color.raised,
    borderRadius: 10,
  },
  column: {
    width: 74,
    textAlign: 'right',
    color: color.text,
    fontFamily: font.body,
    fontSize: 16,
    includeFontPadding: false,
  },
});
