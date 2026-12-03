import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const base =
  process.env.EXPO_PUBLIC_OBHL_DEMO === '1'
    ? undefined
    : process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/+$/, '');
const key = 'obhl.session';
const device = deviceStorage();

function deviceStorage() {
  // Browser QA keeps the login only for this tab. Native builds use OS credential storage.
  if (Platform.OS === 'web')
    return {
      getItemAsync: (k) => sessionStorage.getItem(k),
      setItemAsync: (k, v) => sessionStorage.setItem(k, v),
      deleteItemAsync: (k) => sessionStorage.removeItem(k),
    };
  return SecureStore;
}

export async function restore() {
  const saved = JSON.parse(await device.getItemAsync(key));
  return saved?.base === (base || 'demo') ? saved.session : null;
}

export function saveSession(session) {
  return session
    ? device.setItemAsync(key, JSON.stringify({ base: base || 'demo', session }))
    : device.deleteItemAsync(key);
}

const cacheKey = (session) => 'obhl.week.' + base + '.' + session.id;
export const readWeek = async (session) => JSON.parse(await AsyncStorage.getItem(cacheKey(session)));
export const saveWeek = (session, week) =>
  AsyncStorage.setItem(cacheKey(session), JSON.stringify(week));
export const clearWeek = (session) => AsyncStorage.removeItem(cacheKey(session));
