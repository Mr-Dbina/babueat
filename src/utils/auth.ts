import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { createURL } from 'expo-linking';
import { openAuthSessionAsync } from 'expo-web-browser';
import { problemText } from '@/utils/messages';
import { googleEnabled, supabase } from '@/utils/supabase';

/** Where Supabase sends the user back to: `src/app/auth-callback.tsx`. It must be in the project's redirect URLs. */
// Expo Go 58.0.7 reports itself as a bare app, so there `createURL` returns `babueat://`, which Expo Go cannot open.
const callbackUrl = () =>
  isRunningInExpoGo() ? `exp://${Constants.expoConfig?.hostUri}/--/auth-callback` : createURL('auth-callback');

const check = ({ error }: { error: unknown }) => {
  if (error) throw new Error(problemText(error));
};

export async function logIn(email: string, password: string) {
  check(await supabase.auth.signInWithPassword({ email: email.trim(), password }));
}

/** Returns false when the user must confirm the email before logging in. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const result = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: callbackUrl() } });
  check(result);
  return !!result.data.session;
}

/** Emails a 6-digit code. The Reset Password template in the Supabase dashboard must show `{{ .Token }}`. */
export async function sendResetCode(email: string) {
  check(await supabase.auth.resetPasswordForEmail(email.trim()));
}

/** Logs the user in, and `useAccount` then asks for the new password. */
export async function verifyResetCode(email: string, code: string) {
  check(await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' }));
}

export async function setNewPassword(password: string) {
  check(await supabase.auth.updateUser({ password }));
}

/** This phone only. It also works offline, and `useAccount` hears about it. */
export async function logOut() {
  await supabase.auth.signOut({ scope: 'local' });
}

/** Opens Google's page in the browser. The login itself is finished by `auth-callback.tsx`. */
export async function openGoogle() {
  // Supabase would otherwise show the user a page of JSON.
  const enabled = await googleEnabled().catch((e) => {
    throw new Error(problemText(e));
  });
  if (!enabled) throw new Error('Google login is not ready yet. Use your email instead.');

  const redirectTo = callbackUrl();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error) throw new Error(problemText(error));
  // The result is not used: Android can report a finished login as "dismiss", so a cancel stays silent.
  await openAuthSessionAsync(data.url, redirectTo);
}

let last: { code: string; done: Promise<void> } | undefined;

/** Swaps the code in a login link for a session. A code works once, so a repeat gets the first answer. */
export function finishLink(code: string): Promise<void> {
  if (last?.code !== code) last = { code, done: supabase.auth.exchangeCodeForSession(code).then(check) };
  return last.done;
}
