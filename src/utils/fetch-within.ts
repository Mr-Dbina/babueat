/**
 * `fetch` that gives up after `wait`, so a stalled connection cannot keep a loading screen open.
 * Edge Functions are left alone: `callServer` gives them 30 seconds (NFR-1).
 */
export const fetchWithin = (wait: number): typeof fetch => async (input, init) => {
  if (String(input).includes('/functions/v1/')) return fetch(input, init);
  const stop = new AbortController();
  // The name stops Supabase from sending the request again, and `problemText` knows the message.
  const late = Object.assign(new Error('Network request failed'), { name: 'AbortError' });
  const cancel = () => stop.abort(late);
  // Not cleared when `fetch` answers, because the body can still stall. Stopping a finished request does nothing.
  setTimeout(cancel, wait);
  if (init?.signal?.aborted) cancel();
  else init?.signal?.addEventListener('abort', cancel);
  try {
    return await fetch(input, { ...init, signal: stop.signal });
  } catch (e) {
    // Expo's fetch hides that the request was stopped.
    throw stop.signal.aborted ? late : e;
  }
};
