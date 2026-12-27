import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { AppState } from 'react-native';
import type { Database } from '@/types/database';
import { fetchWithin } from '@/utils/fetch-within';

// React Native has no `crypto`. Without it Supabase makes its login secrets with Math.random.
globalThis.crypto ??= { getRandomValues: Crypto.getRandomValues, subtle: { digest: Crypto.digest } } as unknown as typeof globalThis.crypto;

// Expo replaces these at build time only when each name is written out in full.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Copy .env.example to .env.local and fill in the two EXPO_PUBLIC_ values.');

/** For the database and the login. A refresh of the login counts too, because every request waits for it. */
const request = fetchWithin(15_000);

export const supabase = createClient<Database>(url, key, {
  // AsyncStorage, because a session is larger than the 2 KB that expo-secure-store accepts on Android.
  // PKCE keeps the session itself out of the links that open the app.
  auth: { storage: AsyncStorage, persistSession: true, detectSessionInUrl: false, flowType: 'pkce' },
  global: { fetch: request },
});

// The timer that renews the login does not run reliably in the background.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

/** Whether Google login is switched on in the Supabase dashboard. */
export async function googleEnabled(): Promise<boolean> {
  const response = await request(`${url}/auth/v1/settings`, { headers: { apikey: key! } });
  if (!response.ok) throw { status: response.status };
  return (await response.json()).external?.google === true;
}
