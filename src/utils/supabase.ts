import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

// Expo replaces these at build time only when each name is written out in full.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Copy .env.example to .env.local and fill in the two EXPO_PUBLIC_ values.');

export const supabase = createClient<Database>(url, key, {
  // shortcut: the login is lost when the app closes, add storage when phase 5 connects the login screens.
  auth: { persistSession: false, detectSessionInUrl: false },
});
