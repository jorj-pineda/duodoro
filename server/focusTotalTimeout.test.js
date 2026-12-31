import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { createClient } from '@supabase/supabase-js';
import { createRealtimeApp } from './app';
import { createBoundedFetch } from './boundedFetch';
import { createLogger } from './observability';

// The real Supabase client against a real HTTP server that never finishes the
// focus-total read, so the time limit has to end the request itself.
const cleanups = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
const avatar = { skinColor: '#F1C27D', hairStyle: 'bob', hairColor: '#3B2314', eyeStyle: 'normal', outfitColor: '#4A6FA5' };
const userId = '11111111-1111-4111-8111-111111111111';

async function stalledDatabase(stall) {
  const reads = [];
  const server = createServer((request, response) => {
    if (request.url.startsWith('/rest/v1/rpc/total_focus_seconds')) {
      const read = { closed: false }; reads.push(read);
      response.on('close', () => { read.closed = true; });
      stall(response);
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(request.url.startsWith('/auth/v1/user') ? JSON.stringify({ id: userId }) : '[]');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return { reads, url: `http://127.0.0.1:${server.address().port}` };
}

it.each([
  ['never answers', () => {}],
  ['stops partway through its answer', response => { response.writeHead(200, { 'content-type': 'application/json' }); response.write('36'); }],
])('still opens a room when the database %s', async (_, stall) => {
  const database = await stalledDatabase(stall);
  const supabase = createClient(database.url, 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: createBoundedFetch({ timeoutMs: 200 }) },
  });
  const app = createRealtimeApp({ supabase, logger: createLogger({ sink: { log() {}, warn() {}, error() {} } }) });
  cleanups.push(() => app.stop('test'));
  const { port } = await app.start(0);
  const claims = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const socket = connect(`http://127.0.0.1:${port}`, { reconnection: false, transports: ['websocket'], auth: { token: `test.${claims}.stub` } });
  cleanups.push(() => { socket.close(); });
  await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });

  const room = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Focus is still waiting for the database')), 3000);
    socket.once('sync_state', state => { clearTimeout(timer); resolve(state); });
    socket.emit('create_session', { avatar, displayName: 'Owner', pet: 'cat' });
  });
  // An unknown total keeps the usual size instead of shrinking the companion.
  expect(room.players[socket.id].petStage).toBe('grown');
  await expect.poll(() => database.reads.every(read => read.closed)).toBe(true);
});
