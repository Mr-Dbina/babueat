// What the user reads when Supabase or the network says no. Keep this file free of imports so Node can test it.
const FALLBACK = 'Something went wrong. Try again.';
const EXPIRED = 'This link has expired or was already used. Ask for a new one.';

const BY_CODE = new Map([
  ['invalid_credentials', 'The email or password is not correct.'],
  ['user_already_exists', 'This email already has an account. Log in instead.'],
  ['email_exists', 'This email already has an account. Log in instead.'],
  ['email_not_confirmed', 'Confirm your email first. The link is in your inbox.'],
  ['email_address_invalid', 'This email address is not accepted. Use another one.'],
  ['email_address_not_authorized', 'BabuEat cannot send email to this address yet.'],
  ['weak_password', 'This password is too easy to guess. Use a longer one.'],
  ['same_password', 'Use a password that is different from the old one.'],
  ['over_email_send_rate_limit', 'Too many emails were sent. Wait one minute, or an hour if you already asked for several.'],
  ['signup_disabled', 'New accounts are closed right now.'],
  ['session_not_found', 'Your login has ended. Log in again.'],
  ['session_expired', 'Your login has ended. Log in again.'],
  // Supabase gives a wrong code and an expired one the same error.
  ['otp_expired', 'That code is incorrect or expired. Try again or request a new one.'],
  ['flow_state_not_found', EXPIRED],
  ['flow_state_expired', EXPIRED],
  ['bad_code_verifier', EXPIRED],
  // The app starts a link and must finish it, so a link asked for on another phone fails here.
  ['pkce_code_verifier_not_found', EXPIRED],
  ['provider_disabled', 'Google login is not ready yet. Use your email instead.'],
  // Codes from react-native-nitro-google-signin.
  ['PLAY_SERVICES_NOT_AVAILABLE', 'Google login needs Google Play services. Update them in the Play Store, or use your email instead.'],
  ['DEVELOPER_ERROR', 'Google does not recognise this copy of BabuEat. Install the newest one, or use your email instead.'],
  ['ONE_TAP_START_FAILED', 'Google login did not open. Check your connection and try again.'],
  ['no_google_account', 'No Google account was found on this phone. Add one in the phone settings, or use your email instead.'],
  // PlanError codes from supabase/functions/_shared/plan.ts.
  ['not_signed_in', 'Your login has ended. Log in again.'],
  ['not_found', 'This plan was replaced or is no longer yours. Go back and open the current one.'],
  ['already_running', 'A plan is already being made, or a price is being saved. Wait a moment, then try again.'],
  ['setup_changed', 'Your allergies or prices changed, so this plan no longer fits. Make a new plan.'],
  ['no_ingredients', 'No food with a price fits your allergies and dislikes. Edit your setup, then try again.'],
  ['daily_limit', 'You used all 10 plans and swaps for today. Try again tomorrow.'],
  ['recipe_limit', 'You opened 30 new recipes today. Recipes you opened before still work. Try again tomorrow.'],
  ['meal_changed', 'This meal was swapped while its recipe was being written. Go back and open it again.'],
  ['dish_blocked', 'This gym meal has a food that you are allergic to or dislike. Choose another one.'],
  ['dish_equipment', 'This gym meal needs equipment that is not in your setup. Choose another one, or edit your setup.'],
  ['bad_reply', 'We could not get a safe answer this time. Nothing was saved. Try again.'],
  ['groq_busy', 'The meal planner is busy. Nothing was saved. Wait a minute, then try again.'],
  ['timeout', 'This took too long. Look at your current plan first, in case it finished. Then try again.'],
  ['slow', 'This took too long. Check your connection and try again.'],
]);

/** Any error from Supabase Auth, the database or fetch. The raw message is never shown. */
export function problemText(error: unknown): string {
  const { name = '', code = '', status, message = '' } = (error ?? {}) as { name?: string; code?: string; status?: number; message?: string };
  const known = BY_CODE.get(code);
  if (known) return known;
  // Supabase gives this one no code.
  if (/nonce/i.test(message)) return 'Google login did not pass its safety check (nonce). Try again, or use your email instead.';
  if (status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  if (name === 'AuthRetryableFetchError' || /network request failed|fetch failed/i.test(message)) {
    return 'We could not reach BabuEat. Check your connection and try again.';
  }
  return FALLBACK;
}

type LinkParams = { code?: string | string[]; error?: string | string[]; error_code?: string | string[] };

/** Reads what Supabase added to the link that opened the app. */
export function readLink({ code, error, error_code }: LinkParams): { code: string; problem?: undefined } | { code?: undefined; problem: string } {
  if (typeof code === 'string' && code) return { code };
  if (error === 'access_denied' && !error_code) return { problem: 'The login was cancelled.' };
  if (error_code === 'otp_expired') return { problem: EXPIRED };
  if (error || error_code) return { problem: problemText({ code: String(error_code) }) };
  return { problem: 'This link is not complete. Open it again from the email.' };
}
