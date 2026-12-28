import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { createURL } from 'expo-linking';
import { problemText } from '@/utils/messages';
import { supabase } from '@/utils/supabase';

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
  // Otherwise Google may remember the last account. The user is already out, so a failure here changes nothing for them.
  try {
    await (await loadGoogle())?.signOut();
  } catch {}
}

/** Null in Expo Go. The import must wait for a tap there, because loading the package without its native code crashes. */
const loadGoogle = async () => (isRunningInExpoGo() ? null : (await import('react-native-nitro-google-signin')).GoogleOneTapSignIn);

/** Opens Android's own account picker over the app. Closing the picker is not an error. */
export async function logInWithGoogle() {
  const google = await loadGoogle();
  if (!google) throw new Error('Google login works only in the installed BabuEat app, not in Expo Go. Use your email here.');
  // The Web client ID, never the Android one: Supabase accepts only tokens made for it.
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) throw new Error(problemText({ code: 'provider_disabled' }));

  // Google puts the hash inside its token. Supabase hashes the nonce itself and compares, so a stolen token is useless.
  const nonce = randomUUID();
  let token: string;
  try {
    google.configure({ webClientId, nonce: await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce) });
    await google.checkPlayServices();
    // Not `signIn()`: that one lists only accounts that used BabuEat before.
    const { type, data } = await google.presentExplicitSignIn();
    if (type === 'cancelled') return;
    if (!data) throw { code: 'no_google_account' };
    token = data.idToken;
  } catch (e) {
    if ((e as { code?: string }).code === 'SIGN_IN_CANCELLED') return;
    throw new Error(problemText(e));
  }
  check(await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce }));
}

let last: { code: string; done: Promise<void> } | undefined;

/** Swaps the code in a login link for a session. A code works once, so a repeat gets the first answer. */
export function finishLink(code: string): Promise<void> {
  if (last?.code !== code) last = { code, done: supabase.auth.exchangeCodeForSession(code).then(check) };
  return last.done;
}
