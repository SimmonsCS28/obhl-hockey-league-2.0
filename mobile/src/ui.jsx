import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { resolveTeamColor } from '../../frontend/src/constants/teamColors.js';
import { rinkLabel } from './hockey.mjs';
import { fmtGameDateTime } from '../../frontend/src/utils/gameTime';

export const mint = '#a3dfc0',
  ice = '#fafbfd',
  red = '#ff6266',
  dark = '#0e1217';
export const s = StyleSheet.create({
  page: { padding: 18, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 30, fontWeight: '900', letterSpacing: -0.7, color: ice },
  heading: { fontSize: 21, fontWeight: '800', color: ice, marginTop: 6 },
  body: { fontSize: 16, lineHeight: 23, color: ice },
  detail: { fontSize: 14, lineHeight: 21, color: '#becad4' },
  label: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: mint,
  },
  card: { backgroundColor: '#192129', borderRadius: 15, padding: 17, gap: 9 },
  button: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: mint,
  },
  field: {
    borderWidth: 1,
    borderColor: '#54616b',
    borderRadius: 10,
    padding: 12,
    fontSize: 17,
    minHeight: 50,
    color: ice,
  },
  choice: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 106,
    borderWidth: 1,
    borderColor: '#3e4c58',
    borderRadius: 11,
    padding: 12,
    gap: 4,
  },
});
export function Button({ title, onPress, disabled, secondary = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        secondary && { backgroundColor: '#283640' },
        (pressed || disabled) && { opacity: 0.65 },
      ]}
    >
      <Text style={[s.body, { fontWeight: '700', color: secondary ? ice : dark }]}>{title}</Text>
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
          <Text style={[s.body, { flex: 1, fontWeight: '700' }]}>{value}</Text>
          {items.length > 0 && <Icon name="chevron-down" color={ice} size={16} />}
        </View>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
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
              backgroundColor: '#192129',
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
                  {item.name === value && <Icon name="checkmark" color={mint} size={22} />}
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
export function Jersey({ color }) {
  const fill = resolveTeamColor(color);
  return (
    <View
      accessible={false}
      style={{
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: ice,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="shirt" size={24} color={fill} />
      <View style={{ position: 'absolute' }}>
        <Icon name="shirt-outline" size={24} color={dark} />
      </View>
    </View>
  );
}
export function GameCard({ game, featured = false, detail = false }) {
  const navigation = useNavigation();
  const live = game.status === 'in_progress',
    final = game.status === 'completed';
  const state = live ? 'Live' : final ? 'Final' : game.status === 'scheduled' ? '' : game.status;
  const content = (
    <>
      <View style={s.row}>
        <Text style={[s.label, { flex: 1 }]}>
          {[game.leagueCode && game.leagueCode + ' League', game.duty, state]
            .filter(Boolean)
            .join(' · ') || 'Game'}
        </Text>
        {!detail && <Icon name="chevron-forward" size={20} color={mint} />}
      </View>
      <Text
        style={[
          s.body,
          { fontSize: featured ? 21 : 16, lineHeight: featured ? 28 : 23, fontWeight: '700' },
        ]}
      >
        {when(game)}
      </Text>
      {['away', 'home'].map((side) => (
        <View key={side} style={s.row}>
          <Text style={[s.detail, { minWidth: 44 }]}>{side === 'away' ? 'Away' : 'Home'}</Text>
          <Jersey color={game[side + 'TeamColor']} />
          <Text style={[s.body, { flex: 1, fontWeight: '700', fontSize: 18 }]}>{game[side]}</Text>
          {(live || final) && (
            <Text style={[s.body, { fontWeight: '900', fontSize: 20 }]}>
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
        featured && { borderTopWidth: 3, borderColor: red, backgroundColor: '#203039' },
        pressed && { opacity: 0.75 },
      ]}
    >
      {content}
    </Pressable>
  );
}
