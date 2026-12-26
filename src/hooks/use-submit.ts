import { useRef, useState } from 'react';

/** Runs one request at a time. The ref stops a second tap that lands before the button is redrawn as disabled. */
export function useSubmit() {
  const locked = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(name: string, request: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(name);
    setError(null);
    try {
      await request();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      locked.current = false;
      setBusy(null);
    }
  }
  return { busy, error, submit };
}
