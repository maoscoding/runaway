import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Where the Supabase settings come from, first match wins:
 *  1. EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_KEY in .env (handy for pointing at another project).
 *  2. `extra.supabaseUrl` / `extra.supabaseKey` in app.json. These ship inside every build and
 *     every `eas update`, so friends' phones get them without any .env on the publishing machine.
 * The key is the public publishable (anon) key; row level security protects the data.
 * Set EXPO_PUBLIC_DEMO_MODE=1 in .env to ignore both and run with sample data.
 */
const extra = (Constants.expoConfig?.extra ?? {}) as { supabaseUrl?: string; supabaseKey?: string };
const demoForced = process.env.EXPO_PUBLIC_DEMO_MODE === '1';
const url = demoForced ? undefined : process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl;
const key = demoForced ? undefined : process.env.EXPO_PUBLIC_SUPABASE_KEY || extra.supabaseKey;

/** True when a Supabase project is configured; otherwise the app runs in demo mode. */
export const hasSupabaseConfig = Boolean(url && key);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!url || !key) throw new Error('Supabase is not configured. Add the URL and key to app.json "extra".');
  client ??= createClient(url, key, {
    auth: {
      // Web uses localStorage by default; native needs a storage adapter.
      storage: Platform.OS === 'web' ? undefined : AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
    },
  });
  return client;
}
