import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { fetchWithin } from './fetch-within.ts';
import { problemText } from './messages.ts';

const WAIT = 500;
let server: Server;
let url = '';
const seen: string[] = [];

// `stalled` never answers, and `half` sends headers and then stops. The function answers after the database limit.
before(async () => {
  server = createServer((request, response) => {
    seen.push(request.url!);
    if (request.url!.includes('/stalled')) return;
    response.setHeader('content-type', 'application/json');
    if (request.url!.includes('/half')) response.write('[');
    else if (request.url!.includes('/functions/v1/')) setTimeout(() => response.end('{"ok":true}'), WAIT * 2);
    else response.end('[{"id":1}]');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The first connection is slow on a busy computer, and must not use up the limit.
  await (await fetch(url)).text();
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const client = () => createClient(url, 'key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchWithin(WAIT) } });

for (const table of ['stalled', 'half']) {
  test(`a ${table} database request ends once with a connection message`, { timeout: 5000 }, async () => {
    const { data, error } = await client().from(table).select();
    assert.equal(data, null);
    assert.match(problemText(error), /Check your connection/);
    assert.equal(seen.filter((path) => path.includes(`/${table}`)).length, 1, 'a request that took too long must not be sent again');
  });
}

// Expo's fetch reports an abort as a plain "fetch failed" error, which Supabase would send again three times.
test('an abort that fetch reports as another error is still not sent again', { timeout: 5000 }, async (t) => {
  let sent = 0;
  t.mock.method(globalThis, 'fetch', (_: unknown, init: RequestInit) => new Promise((_, reject) => {
    sent++;
    init.signal!.addEventListener('abort', () => reject(new Error('fetch failed: canceled')));
  }));
  const { error } = await client().from('expo').select();
  assert.match(problemText(error), /Check your connection/);
  assert.equal(sent, 1);
});

test('a login request ends with a connection message', { timeout: 5000 }, async (t) => {
  t.mock.method(globalThis, 'fetch', (_: unknown, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
  }));
  const { error } = await client().auth.signInWithPassword({ email: 'a@example.com', password: 'x' });
  assert.match(problemText(error), /Check your connection/);
});

test('an Edge Function may take longer than the database limit', async () => {
  const { data, error } = await client().functions.invoke('generate-plan', { body: {} });
  assert.equal(error, null);
  assert.deepEqual(data, { ok: true });
});

test('a normal answer and the caller’s own abort still work', { timeout: 5000 }, async () => {
  assert.deepEqual((await client().from('fine').select()).data, [{ id: 1 }]);
  const stop = new AbortController();
  const slow = createClient(url, 'key', { auth: { persistSession: false }, global: { fetch: fetchWithin(1000) } });
  const began = Date.now();
  setTimeout(() => stop.abort(), 50);
  assert.ok((await slow.from('stalled').select().abortSignal(stop.signal)).error);
  assert.ok(Date.now() - began < 900);
});
