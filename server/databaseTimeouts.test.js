import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { createClient } from '@supabase/supabase-js';
import { createRealtimeApp } from './app';
import { createBoundedFetch } from './boundedFetch';
import { createLogger } from './observability';

// The real Supabase client against a real HTTP server that never finishes some
// reads, so the time limit has to end the request itself.
const cleanups = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
const avatar = { skinColor: '#F1C27D', hairStyle: 'bob', hairColor: '#3B2314', eyeStyle: 'normal', outfitColor: '#4A6FA5' };
const HOST = '11111111-1111-4111-8111-111111111111', FRIEND = '22222222-2222-4222-8222-222222222222';
const FOCUS_TOTAL = '/rest/v1/rpc/total_focus_seconds';
const FRIEND_LIST = '/rest/v1/rpc/list_accepted_friend_ids', FRIEND_TABLE = '/rest/v1/friendships';

const claimsOf = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
const json = body => response => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(body)); };
const never = () => {};
const partly = response => { response.writeHead(200, { 'content-type': 'application/json' }); response.write('36'); };

/** Starts the app on a database whose `answers` override the healthy ones by path. */
async function boot(answers) {
  const reads = [];
  const server = createServer((request, response) => {
    const path = request.url.split('?')[0];
    if (path === '/auth/v1/user') return json({ id: claimsOf(request.headers.authorization).sub })(response);
    if (!answers[path]) return json([])(response);
    const read = { path, closed: false }; reads.push(read);
    response.on('close', () => { read.closed = true; });
    answers[path](response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const supabase = createClient(`http://127.0.0.1:${server.address().port}`, 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: createBoundedFetch({ timeoutMs: 1000 }) },
  });
  const app = createRealtimeApp({ supabase, logger: createLogger({ sink: { log() {}, warn() {}, error() {} } }) });
  cleanups.push(() => app.stop('test'));
  const { port } = await app.start(0);
  return { reads, url: `http://127.0.0.1:${port}` };
}
async function signIn(url, userId) {
  const claims = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const socket = connect(url, { reconnection: false, transports: ['websocket'], auth: { token: `test.${claims}.stub` } });
  cleanups.push(() => { socket.close(); });
  await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject); });
  return socket;
}
/** Asks for a room and returns the first answer: the room, or the refusal. */
function ask(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} is still waiting for the database`)), 3500);
    const answer = value => { clearTimeout(timer); resolve(value); };
    socket.once('sync_state', answer); socket.once('session_error', answer);
    socket.emit(event, { avatar, displayName: 'Tester', ...payload });
  });
}

it.each([
  ['never answers', never],
  ['stops partway through its answer', partly],
])('still opens a room when the database %s', async (_, stall) => {
  const { reads, url } = await boot({ [FOCUS_TOTAL]: stall });
  const socket = await signIn(url, HOST);
  const room = await ask(socket, 'create_session', { pet: 'cat' });
  // An unknown total keeps the usual size instead of shrinking the companion.
  expect(room.players[socket.id].petStage).toBe('grown');
  await expect.poll(() => reads).toEqual([{ path: FOCUS_TOTAL, closed: true }]);
});

it.each([
  ['the friend list never answers', { [FRIEND_LIST]: never, [FRIEND_TABLE]: never }],
  ['an empty friend list cannot be confirmed', { [FRIEND_LIST]: json([]), [FRIEND_TABLE]: never }],
])('asks a friend to try again when %s', async (_, answers) => {
  const { reads, url } = await boot(answers);
  const { sessionId } = await ask(await signIn(url, HOST), 'create_session');
  const refusal = await ask(await signIn(url, FRIEND), 'join_session', { sessionId });
  expect(refusal).toEqual({ message: 'Server is busy. Try again shortly.', refused: 'join_session' });
  expect(reads.map(read => read.path)).toContain(FRIEND_TABLE);
  await expect.poll(() => reads.every(read => read.closed)).toBe(true);
});

it('still calls a room private when the friend list is known', async () => {
  const { url } = await boot({});
  const { sessionId } = await ask(await signIn(url, HOST), 'create_session');
  const refusal = await ask(await signIn(url, FRIEND), 'join_session', { sessionId });
  expect(refusal).toEqual({ message: 'This session is private', refused: 'join_session' });
});

it.each([
  ['cannot be read', { [FRIEND_LIST]: never, [FRIEND_TABLE]: never }, 'Server is busy. Try again shortly.'],
  ['does not include them', {}, 'You can only invite friends'],
])('refuses to invite someone when the friend list %s', async (_, answers, message) => {
  const { url } = await boot(answers);
  const host = await signIn(url, HOST), friend = await signIn(url, FRIEND);
  const { sessionId } = await ask(host, 'create_session');
  const invites = []; friend.on('session_invite', invite => invites.push(invite));
  const refusal = new Promise(resolve => host.once('invite_error', resolve));
  host.emit('send_invite', { targetUserId: FRIEND, sessionId, fromName: 'Tester' });
  expect(await refusal).toEqual({ message });
  // The refused invite must not have let them into the room either.
  expect(await ask(friend, 'join_session', { sessionId })).toMatchObject({ refused: 'join_session' });
  expect(invites).toEqual([]);
}, 15_000);
