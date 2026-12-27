import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Database } from '@/types/database';
import { pickActive, screenFor } from '@/utils/household';
import { problemText } from '@/utils/messages';
import { setupDone } from '@/utils/setup';
import { supabase } from '@/utils/supabase';

export type Household = Database['public']['Tables']['households']['Row'];
export const HOUSEHOLD_COLUMNS = 'id, name, invite_code, region, people, appliances, diet, allergies, dislikes';
type Loaded = { userId: string; households: Household[]; active: Household | null };

type Account = {
  screen: ReturnType<typeof screenFor>;
  user: User | null;
  households: Household[];
  active: Household | null;
  /** Why `screen` is `retry`. */
  problem: string | null;
  retry: () => void;
  /** Makes this the household in use, and loads it first when it is new. */
  openHousehold: (id: string) => Promise<void>;
  /** Shows a household as the server now has it. */
  householdChanged: (household: Household) => void;
  passwordSaved: () => void;
};

const AccountContext = createContext<Account | null>(null);

export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error('useAccount needs AccountProvider above it.');
  return account;
}

const savedKey = (userId: string) => `babueat.household.${userId}`;
const RESTORE_WAIT = 8000;

/** Who is signed in, and which household they are using. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>();
  const [recovering, setRecovering] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const current = useRef<string | undefined>(undefined);
  const userId = user?.id;

  const changeUser = useCallback((next: User | null) => {
    if (current.current !== next?.id) setProblem(null);
    current.current = next?.id;
    setUser(next);
  }, []);

  const restore = useCallback(async () => {
    setProblem(null);
    // Offline, Supabase retries for up to a minute. Say so sooner: a late answer still signs the user in.
    const slow = setTimeout(() => setProblem(problemText({ name: 'AuthRetryableFetchError' })), RESTORE_WAIT);
    const { data, error } = await supabase.auth.getSession();
    clearTimeout(slow);
    // An expired login that could not be renewed offline is still saved, so do not show the login screen.
    if (error?.name === 'AuthRetryableFetchError') setProblem(problemText(error));
    else changeUser(data.session?.user ?? null);
  }, [changeUser]);

  useEffect(() => {
    // Supabase must not be called inside this listener.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // `restore` handles this one, because the event does not say whether the phone was offline.
      if (event === 'INITIAL_SESSION') return;
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') {
        setRecovering(false);
        setLoaded(null);
      }
      changeUser(session?.user ?? null);
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it reads the saved login, which lives outside React
    restore();
    return () => data.subscription.unsubscribe();
  }, [restore, changeUser]);

  const load = useCallback(async (id: string) => {
    setProblem(null);
    const [{ data, error }, savedId] = await Promise.all([
      supabase.from('households').select(HOUSEHOLD_COLUMNS).order('name'),
      AsyncStorage.getItem(savedKey(id)).catch(() => null),
    ]);
    // The user logged out or changed while this was loading.
    if (current.current !== id) return;
    if (error) setProblem(problemText(error));
    else setLoaded({ userId: id, households: data, active: pickActive(data, savedId) });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it starts a request for the new user
    if (userId) load(userId);
  }, [userId, load]);

  const householdChanged = useCallback((next: Household) => {
    setLoaded((now) => now && {
      ...now,
      households: now.households.map((h) => (h.id === next.id ? next : h)),
      active: now.active?.id === next.id ? next : now.active,
    });
  }, []);

  const mine = loaded && loaded.userId === userId ? loaded : null;

  async function openHousehold(id: string) {
    if (!userId) return;
    // Losing this only means that the first household opens next time.
    await AsyncStorage.setItem(savedKey(userId), id).catch(() => {});
    const known = mine?.households.find((h) => h.id === id);
    if (mine && known) setLoaded({ ...mine, active: known });
    else await load(userId);
  }

  return (
    <AccountContext.Provider
      value={{
        screen: screenFor({
          signedIn: user === undefined ? undefined : !!user,
          failed: !!problem,
          recovering,
          households: mine?.households.length,
          setUp: !!mine?.active && setupDone(mine.active),
        }),
        user: user ?? null,
        households: mine?.households ?? [],
        active: mine?.active ?? null,
        problem,
        retry: () => (userId ? load(userId) : restore()),
        openHousehold,
        householdChanged,
        passwordSaved: () => setRecovering(false),
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}
