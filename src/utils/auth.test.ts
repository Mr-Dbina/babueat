import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';

type Reply = { type: string; data?: { idToken: string } };

// The phone and the server, as `auth.ts` sees them. Each test changes what they answer.
const phone = {
  expoGo: false,
  loaded: 0,
  calls: [] as string[],
  config: {} as { webClientId?: string; nonce?: string },
  playServices: async () => {},
  picker: async (): Promise<Reply> => ({ type: 'success', data: { idToken: 'google-token' } }),
  signOut: async () => {},
  exchanged: [] as { provider: string; token: string; nonce: string }[],
  exchangeError: null as unknown,
};
const initial = { ...phone };
Object.assign(globalThis, { phone, sha256: (text: string) => createHash('sha256').update(text).digest('hex') });

// These packages need a phone, so Node gets small stand-ins. `messages.ts` is the real one.
const STAND_INS: Record<string, string> = {
  expo: 'export const isRunningInExpoGo = () => phone.expoGo;',
  'expo-constants': 'export default {};',
  'expo-linking': 'export const createURL = (path) => `babueat://${path}`;',
  'expo-crypto': `
    export const randomUUID = () => crypto.randomUUID();
    export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
    export const digestStringAsync = async (_, text) => sha256(text);`,
  '@/utils/supabase': `
    export const supabase = { auth: {
      signInWithIdToken: async (login) => { phone.exchanged.push(login); return { error: phone.exchangeError }; },
      signOut: async ({ scope }) => { phone.calls.push('supabase signOut ' + scope); return { error: null }; },
    } };`,
  'react-native-nitro-google-signin': `
    phone.loaded++;
    export const GoogleOneTapSignIn = {
      configure: (config) => { phone.config = config; },
      checkPlayServices: () => phone.playServices(),
      presentExplicitSignIn: () => { phone.calls.push('picker'); return phone.picker(); },
      signOut: () => { phone.calls.push('google signOut'); return phone.signOut(); },
    };`,
};
registerHooks({
  resolve(name, context, next) {
    if (name in STAND_INS) return { url: `data:text/javascript,${encodeURIComponent(STAND_INS[name])}`, shortCircuit: true };
    if (name.startsWith('@/')) return next(new URL(`../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name, context);
  },
});

const WEB_ID = 'web.apps.googleusercontent.com';
const { logInWithGoogle, logOut } = await import('./auth.ts');

beforeEach(() => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = WEB_ID;
  Object.assign(phone, initial, { calls: [], exchanged: [], config: {} });
});

const failsWith = (code: string) => async () => {
  throw Object.assign(new Error('raw native detail'), { code });
};

// First, because a module loads only once.
test('Expo Go gets a message and never loads the native module', async () => {
  phone.expoGo = true;
  await assert.rejects(logInWithGoogle(), /installed BabuEat app/);
  await logOut();
  assert.equal(phone.loaded, 0);
  assert.deepEqual(phone.calls, ['supabase signOut local']);
});

test('Google login opens the account picker and gives its token to Supabase', async () => {
  await logInWithGoogle();
  assert.deepEqual(phone.calls, ['picker']);
  assert.equal(phone.config.webClientId, WEB_ID);
  assert.equal(phone.exchanged.length, 1);
  assert.equal(phone.exchanged[0].provider, 'google');
  assert.equal(phone.exchanged[0].token, 'google-token');
});

test('Google gets the hash of the nonce, Supabase the nonce itself, and each login a new one', async () => {
  await logInWithGoogle();
  const first = phone.exchanged[0].nonce;
  assert.equal(phone.config.nonce, createHash('sha256').update(first).digest('hex'));
  await logInWithGoogle();
  assert.notEqual(phone.exchanged[1].nonce, first);
});

test('closing the account picker is silent and logs nobody in', async () => {
  phone.picker = async () => ({ type: 'cancelled' });
  await logInWithGoogle();
  phone.picker = failsWith('SIGN_IN_CANCELLED');
  await logInWithGoogle();
  assert.equal(phone.exchanged.length, 0);
});

test('a phone without a Google account is told so', async () => {
  phone.picker = async () => ({ type: 'noSavedCredentialFound' });
  await assert.rejects(logInWithGoogle(), /No Google account/);
});

test('missing Play services stop the login before the picker', async () => {
  phone.playServices = failsWith('PLAY_SERVICES_NOT_AVAILABLE');
  await assert.rejects(logInWithGoogle(), /Google Play services/);
  assert.deepEqual(phone.calls, []);
});

test('a wrong Google setup is named without the raw detail', async () => {
  phone.picker = failsWith('DEVELOPER_ERROR');
  await assert.rejects(logInWithGoogle(), (e: Error) => /does not recognise/.test(e.message) && !/raw native/.test(e.message));
});

test('a missing client ID stops the login before the picker', async () => {
  delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  await assert.rejects(logInWithGoogle(), /not ready yet/);
  assert.deepEqual(phone.calls, []);
});

test('a login that Supabase refuses shows why', async () => {
  phone.exchangeError = { status: 400, message: 'Nonces mismatch' };
  await assert.rejects(logInWithGoogle(), /nonce/);
  phone.exchangeError = { status: 400, code: 'provider_disabled', message: 'x' };
  await assert.rejects(logInWithGoogle(), /not ready yet/);
  phone.exchangeError = { name: 'AuthRetryableFetchError', status: 0, message: '' };
  await assert.rejects(logInWithGoogle(), /Check your connection/);
});

test('logout also leaves the Google account, and works when Google fails', async () => {
  await logOut();
  assert.deepEqual(phone.calls, ['supabase signOut local', 'google signOut']);
  phone.signOut = failsWith('SIGN_OUT_FAILED');
  await logOut();
});
