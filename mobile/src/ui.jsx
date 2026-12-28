import React, { useContext, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { resolveTeamColor } from '../../frontend/src/constants/teamColors.js';
import { isUnscored, rinkLabel } from './hockey.mjs';
import { fmtGameDateTime } from '../../frontend/src/utils/gameTime';
import { color, font } from './theme.mjs';

// Android pads text boxes for the font's tallest glyphs. iPhone does not.
const text = { color: color.text, includeFontPadding: false };
export const s = StyleSheet.create({
  page: { padding: 18, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { ...text, fontFamily: font.display, fontSize: 38, lineHeight: 42 },
  heading: { ...text, fontFamily: font.display, fontSize: 25, lineHeight: 30, marginTop: 6 },
  body: { ...text, fontFamily: font.body, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: font.strong },
  detail: {
    ...text,
    fontFamily: font.body,
    fontSize: 14,
    lineHeight: 21,
    color: color.secondary,
  },
  label: {
    ...text,
    fontFamily: font.label,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: color.accent,
  },
  card: {
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 16,
    padding: 17,
    gap: 9,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: color.accent,
  },
  secondary: {
    borderWidth: 1,
    borderColor: color.outline,
    backgroundColor: color.raised,
  },
  field: {
    ...text,
    fontFamily: font.body,
    borderWidth: 1,
    borderColor: color.outline,
    borderRadius: 10,
    padding: 12,
    fontSize: 17,
    minHeight: 50,
  },
  choice: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 106,
    borderWidth: 1,
    borderColor: color.outline,
    borderRadius: 11,
    padding: 12,
    gap: 4,
  },
});
// Keeps the last button above the system bar. Tab screens end at the tab bar, which already does.
export function usePageStyle() {
  const { bottom } = useSafeAreaInsets();
  const inTabs = useContext(BottomTabBarHeightContext) !== undefined;
  return inTabs ? s.page : [s.page, { paddingBottom: s.page.paddingBottom + bottom }];
}

// Every icon sits beside a label. Hidden, so TalkBack and VoiceOver do not read its glyph.
export function Icon(props) {
  return <Ionicons aria-hidden {...props} />;
}

export function Button({ title, onPress, disabled, secondary = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && s.secondary,
        (pressed || disabled) && { opacity: 0.65 },
      ]}
    >
      <Text
        style={[
          s.body,
          s.strong,
          { textAlign: 'center', color: secondary ? color.text : color.bg },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function Picker({ label, value, items, choose }) {
  const [open, setOpen] = useState(false);
  const { fontScale } = useWindowDimensions();
  return (
    <View
      style={{
        flexGrow: label === 'Session' ? 2 : 1,
        flexBasis: fontScale > 1.25 ? '100%' : label === 'Session' ? 155 : 95,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ', ' + value}
        accessibilityState={{ expanded: open, disabled: !items.length }}
        disabled={!items.length}
        style={s.choice}
        onPress={() => setOpen(true)}
      >
        <Text style={s.label}>{label}</Text>
        <View style={s.row}>
          <Text style={[s.body, s.strong, { flex: 1 }]}>{value}</Text>
          {items.length > 0 && <Icon name="chevron-down" color={color.text} size={16} />}
        </View>
      </Pressable>
      <Modal
        visible={open}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#000a' }}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Dismiss"
            onPress={() => setOpen(false)}
          />
          <SafeAreaView
            accessibilityViewIsModal
            edges={['bottom']}
            style={{
              maxHeight: '80%',
              backgroundColor: color.raised,
              padding: 20,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
            }}
          >
            <Text style={s.heading}>{label}</Text>
            <ScrollView>
              {items.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.name === value }}
                  style={[s.row, { minHeight: 54, paddingVertical: 12 }]}
                  onPress={() => {
                    if (!item.keepOpen) setOpen(false);
                    choose(item);
                  }}
                >
                  <Text style={[s.body, { flex: 1 }]}>{item.name}</Text>
                  {item.name === value && <Icon name="checkmark" color={color.accent} size={22} />}
                </Pressable>
              ))}
            </ScrollView>
            <Button title="Cancel" secondary onPress={() => setOpen(false)} />
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

export function when(game) {
  const value = fmtGameDateTime(game.gameDate, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return value ? value + ' CT' : 'Time pending';
}
export function Jersey({ color: team }) {
  const fill = resolveTeamColor(team);
  return (
    <View
      accessible={false}
      style={{
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: color.text,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="shirt" size={24} color={fill} />
      <View style={{ position: 'absolute' }}>
        <Icon name="shirt-outline" size={24} color={color.bg} />
      </View>
    </View>
  );
}
export function GameCard({ game, featured = false, detail = false }) {
  const navigation = useNavigation();
  const live = game.status === 'in_progress',
    final = game.status === 'completed';
  const state = live
    ? 'Live'
    : final
      ? 'Final'
      : isUnscored(game)
        ? 'No score recorded'
        : game.status === 'scheduled'
          ? ''
          : game.status;
  const content = (
    <>
      <View style={s.row}>
        <Text style={[s.label, { flex: 1 }]}>
          {[game.leagueCode && game.leagueCode + ' League', game.duty, state]
            .filter(Boolean)
            .join(' · ') || 'Game'}
        </Text>
        {!detail && <Icon name="chevron-forward" size={20} color={color.accent} />}
      </View>
      <Text
        style={[
          s.body,
          s.strong,
          { fontSize: featured ? 21 : 16, lineHeight: featured ? 28 : 23 },
        ]}
      >
        {when(game)}
      </Text>
      {['away', 'home'].map((side) => (
        <View key={side} style={s.row}>
          <Text style={[s.detail, { minWidth: 44 }]}>{side === 'away' ? 'Away' : 'Home'}</Text>
          <Jersey color={game[side + 'TeamColor']} />
          <Text style={[s.body, s.strong, { flex: 1, fontSize: 18 }]}>{game[side]}</Text>
          {(live || final) && (
            <Text style={[s.body, { fontFamily: font.display, fontSize: 24, lineHeight: 28 }]}>
              {game[side + 'Score'] ?? '–'}
            </Text>
          )}
        </View>
      ))}
      <Text style={s.detail}>{rinkLabel(game.rink)}</Text>
    </>
  );
  if (detail) return <View style={s.card}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Open game details"
      onPress={() => navigation.navigate('Game', { id: String(game.id) })}
      style={({ pressed }) => [
        s.card,
        featured && {
          borderTopWidth: 3,
          borderTopColor: color.accent,
          backgroundColor: color.raised,
        },
        pressed && { opacity: 0.75 },
      ]}
    >
      {content}
    </Pressable>
  );
}
