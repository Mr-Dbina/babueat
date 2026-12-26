// Phase 3 stand-in so the login screens can show their busy and error states.
// Phase 5 replaces this file with Supabase Auth. Nothing typed here is sent or stored.
export const PREVIEW_ERROR_EMAIL = 'error@example.com';

export async function previewAuth(email?: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  if (email?.trim().toLowerCase() === PREVIEW_ERROR_EMAIL) {
    throw new Error('We could not reach BabuEat. Check your connection and try again.');
  }
}
