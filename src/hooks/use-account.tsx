import type { User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Database } from '@/types/database';
import { screenFor } from '@/utils/household';
import { findRegion } from '@/utils/location';
import { problemText } from '@/utils/messages';
import { setupDone } from '@/utils/setup';
import { supabase } from '@/utils/supabase';

/** The private record of one account: its setup, and the owner of its plan and prices. */
export type Household = Database['public']['Tables']['households']['Row'];
export const HOUSEHOLD_COLUMNS = 'id, region, people, appliances, diet, allergies, dislikes, goal, body_kg, target_kcal, target_protein_g, target_carbs_g, target_fat_g';
type Loaded = { userId: string; active: Household };

type Account = {
  screen: ReturnType<typeof screenFor>;
  user: User | null;
  active: Household | null;
  /** Why `screen` is `retry`. */
  problem: string | null;
  retry: () => void;
  /** Finds the phone's region and saves it for prices. Throws the text to show. `ask` may show Android's question. */
  locate: (ask: boolean, wait?: number) => Promise<void>;
  /** Shows the record as the server now has it. */
  householdChanged: (household: Household) => void;
  passwordSaved: () => void;
};

const AccountContext = createContext<Account | null>(null);

export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error('useAccount needs AccountProvider above it.');
  return account;
}

const RESTORE_WAIT = 8000;

/** Who is signed in, and their record. */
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
    // Makes the record the first time.
    const { data, error } = await supabase.rpc('open_my_household');
    // The user logged out or changed while this was loading.
    if (current.current !== id) return;
    if (error) setProblem(problemText(error));
    else setLoaded({ userId: id, active: data });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it starts a request for the new user
    if (userId) load(userId);
  }, [userId, load]);

  const householdChanged = useCallback((next: Household) => {
    setLoaded((now) => (now?.active.id === next.id ? { ...now, active: next } : now));
  }, []);

  const mine = loaded && loaded.userId === userId ? loaded : null;

  async function locate(ask: boolean, wait = 15_000) {
    if (!mine) return;
    const { region, problem } = await findRegion(ask, wait);
    if (problem !== undefined) throw new Error(problem);
    if (region === mine.active.region) return;
    const { data, error } = await supabase.from('households').update({ region }).eq('id', mine.active.id).select(HOUSEHOLD_COLUMNS).single();
    if (error) throw new Error(problemText(error));
    householdChanged(data);
  }

  return (
    <AccountContext.Provider
      value={{
        screen: screenFor({
          signedIn: user === undefined ? undefined : !!user,
          failed: !!problem,
          recovering,
          loaded: !!mine,
          setUp: !!mine && setupDone(mine.active),
        }),
        user: user ?? null,
        active: mine?.active ?? null,
        problem,
        retry: () => (userId ? load(userId) : restore()),
        locate,
        householdChanged,
        passwordSaved: () => setRecovering(false),
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}
