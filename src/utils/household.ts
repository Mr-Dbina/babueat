// Which screen an account sees. Keep this file free of imports so Node can test it.
type AccountState = {
  /** Undefined while the saved login is being restored. */
  signedIn: boolean | undefined;
  failed: boolean;
  recovering: boolean;
  /** The account's record is here. */
  loaded: boolean;
  /** Setup is finished. */
  setUp: boolean;
};

/** The one screen that `/` shows. */
export function screenFor({ signedIn, failed, recovering, loaded, setUp }: AccountState) {
  if (signedIn === false) return 'login';
  if (signedIn && recovering) return 'new-password';
  if (failed) return 'retry';
  if (!signedIn || !loaded) return 'loading';
  return setUp ? 'home' : 'setup';
}
