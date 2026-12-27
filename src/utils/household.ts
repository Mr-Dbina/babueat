// Household rules that need no phone. Keep this file free of imports so Node can test it.
const MAX_NAME = 60;

export const REGIONS = [{ value: 'NCR', label: 'Metro Manila' }, { value: 'BICOL', label: 'Bicol' }] as const;

export function householdNameProblem(name: string): string | null {
  if (!name.trim()) return 'Enter a name for your household.';
  return name.trim().length <= MAX_NAME ? null : `Use at most ${MAX_NAME} characters.`;
}

/** Finds the 20-character code in typed text or in a whole pasted message. */
export function parseInviteCode(text: string): string | null {
  const found = text.match(/(?<![0-9a-z])(?:[0-9a-f]{4}[\s-]?){4}[0-9a-f]{4}(?![0-9a-z])/i);
  return found && found[0].replace(/[\s-]/g, '').toUpperCase();
}

export const formatInviteCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');

export const inviteMessage = (name: string, code: string) => `Join “${name}” on BabuEat with this invite code: ${formatInviteCode(code)}`;

export const pickActive = <T extends { id: string }>(households: T[], savedId: string | null): T | null =>
  households.find((h) => h.id === savedId) ?? households[0] ?? null;

type AccountState = {
  /** Undefined while the saved login is being restored. */
  signedIn: boolean | undefined;
  failed: boolean;
  recovering: boolean;
  /** How many households the user is in. Undefined until they are loaded. */
  households: number | undefined;
  /** The household in use has finished setup. */
  setUp: boolean;
};

/** The one screen that `/` shows. */
export function screenFor({ signedIn, failed, recovering, households, setUp }: AccountState) {
  if (signedIn === false) return 'login';
  if (signedIn && recovering) return 'new-password';
  if (failed) return 'retry';
  if (!signedIn || households === undefined) return 'loading';
  if (!households) return 'household';
  return setUp ? 'home' : 'setup';
}
