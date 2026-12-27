import { useEffect, useState } from 'react';

type Loading<T> = { data?: T; problem?: string };

/** Runs `request` when the screen opens. `request` needs useCallback, because a new one loads again. */
export function useLoad<T>(request: () => Promise<T>) {
  const [state, setState] = useState<Loading<T>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let open = true;
    request().then(
      (data) => open && setState({ data }),
      (e) => open && setState({ problem: e instanceof Error ? e.message : 'Something went wrong. Try again.' }),
    );
    return () => {
      open = false;
    };
  }, [request, attempt]);

  function retry() {
    setState({});
    setAttempt(attempt + 1);
  }
  return { ...state, retry };
}
