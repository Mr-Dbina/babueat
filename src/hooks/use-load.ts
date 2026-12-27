import { useCallback, useEffect, useState } from 'react';

type Loading<T> = { data?: T; problem?: string; /** The last refresh failed, so `data` may be old. */ stale?: boolean };

/** A failed reload leaves what is on the screen. */
export const afterFailure = <T>(now: Loading<T>, e: unknown): Loading<T> =>
  now.data === undefined ? { problem: e instanceof Error ? e.message : 'Something went wrong. Try again.' } : { ...now, stale: true };

/** Runs `request` when the screen opens. `request` needs useCallback, because a new one loads again. */
export function useLoad<T>(request: () => Promise<T>) {
  const [state, setState] = useState<Loading<T>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let open = true;
    request().then(
      (data) => open && setState({ data }),
      (e) => open && setState((now) => afterFailure(now, e)),
    );
    return () => {
      open = false;
    };
  }, [request, attempt]);

  /** Loads again without a loading screen. An older request that is still running is ignored. */
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  /** Changes what is loaded, for a change that the server has already saved. */
  const setData = useCallback((change: (now: T) => T) => setState((now) => (now.data === undefined ? now : { data: change(now.data) })), []);

  function retry() {
    setState({});
    reload();
  }
  return { ...state, retry, reload, setData };
}
