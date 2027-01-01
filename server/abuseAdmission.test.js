import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as connect, Manager } from 'socket.io-client';
import { createRealtimeApp } from './app';
import { createLogger, createMetrics } from './observability';
const apps = new Set(), clients = new Set();
afterEach(async () => { for (const client of clients) client.close(); clients.clear(); await Promise.all([...apps].map(app => app.stop('test'))); apps.clear(); });
const avatar = { skinColor: '#F1C27D', hairStyle: 'bob', hairColor: '#3B2314', eyeStyle: 'normal', outfitColor: '#4A6FA5' };
function database() {
  const result = { data: [], error: null };
  function query() { const q = { select: () => q, update: () => q, eq: () => q, not: () => q, then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) }; return q; }
  return { auth: { getUser: vi.fn(async token => ({ data: { user: { id: JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub } }, error: null })) }, from: query,
    rpc: vi.fn(async name => ({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null })) };
}
async function boot(options = {}) {
  const logs = [], logger = createLogger({ sink: { log: value => logs.push(value), warn: value => logs.push(value), error: value => logs.push(value) } });
  const metrics = createMetrics({ logger });
  const app = createRealtimeApp({ logger, metrics, ...options }); apps.add(app);
  const { port } = await app.start(0); return { app, url: `http://127.0.0.1:${port}`, logs, metrics };
}
function once(socket, event) {
  return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(`No ${event}`)), 3000); socket.once(event, value => { clearTimeout(timer); resolve(value); }); });
}
async function client(url, token, options = {}, rejected = false, page) {
  const socket = connect(url, { autoConnect: false, reconnection: false, transports: ['websocket'], auth: { token: `test.${Buffer.from(JSON.stringify({ sub: token, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url')}.stub`, page }, ...options }); clients.add(socket);
  const result = once(socket, rejected ? 'connect_error' : 'connect'); socket.connect();
  const error = await result; if (rejected) { socket.close(); return error; } return socket;
}
it('rejects repeated HTTP handshakes before authentication, ignores forged IP headers, and keeps liveness available', async () => {
  const db = database(); const { url } = await boot({ supabase: db, abuseOptions: { limits: { handshakeIp: [1, 60_000] } } });
  const path = `${url}/socket.io/?EIO=4&transport=polling`;
  expect((await fetch(path, { headers: { 'x-forwarded-for': '198.51.100.1' } })).status).toBe(200);
  expect((await fetch(path, { headers: { 'x-forwarded-for': '198.51.100.2' } })).status).toBe(403);
  expect(db.auth.getUser).not.toHaveBeenCalled(); expect((await fetch(`${url}/health`)).status).toBe(200);
});
it('polling and its WebSocket upgrade share one admission instead of spending new handshake tokens', async () => {
  const { url } = await boot({ supabase: database(), abuseOptions: { limits: { handshakeIp: [1, 60_000] } } });
  const socket = await client(url, 'owner', { transports: ['polling', 'websocket'] });
  await vi.waitFor(() => expect(socket.io.engine.transport.name).toBe('websocket'));
  expect(socket.connected).toBe(true); expect((await client(url, 'other', {}, true)).message).toMatch(/websocket error/);
});
it('caps pending verification even if its client disconnects, then drops its late success and releases capacity', async () => {
  const db = database(); let finish;
  db.auth.getUser.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { app, url } = await boot({ supabase: db, abuseOptions: { limits: { authInFlight: 1 } } });
  const first = connect(url, { reconnection: false, transports: ['websocket'], auth: { token: `test.${Buffer.from(JSON.stringify({ sub: 'old-owner', exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url')}.stub` } }); clients.add(first);
  await vi.waitFor(() => expect(db.auth.getUser).toHaveBeenCalledTimes(1)); first.close();
  const denied = await client(url, 'new-owner', {}, true); expect(denied.data.code).toBe('RATE_LIMITED');
  expect(db.auth.getUser).toHaveBeenCalledTimes(1);
  finish({ data: { user: { id: 'old-owner' } }, error: null });
  await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(0));
  expect((await client(url, 'new-owner')).connected).toBe(true);
  expect([...app.io.sockets.sockets.values()].some(socket => socket.userId === 'old-owner')).toBe(false);
});
it('caps simultaneous verified-account connections without excluding a different account and releases closed slots', async () => {
  const { app, url } = await boot({ supabase: database(), abuseOptions: { limits: { accounts: 1 } } });
  const first = await client(url, 'same-owner');
  expect((await client(url, 'same-owner', {}, true)).data.code).toBe('RATE_LIMITED');
  const other = await client(url, 'other-owner'); expect(other.connected).toBe(true); first.close();
  await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(1));
  expect((await client(url, 'same-owner')).connected).toBe(true);
});
it('keeps the room-creation budget through reconnects, isolates accounts, and restores capacity after refill', async () => {
  let time = 0; const db = database(); const { app, url } = await boot({ supabase: db, abuseOptions: { now: () => time } });
  for (let i = 0; i < 5; ++i) {
    const socket = await client(url, 'private-owner');
    const created = once(socket, 'session_created'); socket.emit('create_session', { avatar, displayName: 'Owner' }); await created;
    const serverSocket = app.io.sockets.sockets.get(socket.id); socket.emit('leave_session');
    await vi.waitFor(() => expect(serverSocket.rooms.size).toBe(1)); socket.close();
    await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(0));
  }
  const reconnect = await client(url, 'private-owner');
  const denied = once(reconnect, 'session_error'); reconnect.emit('create_session', { avatar, displayName: 'Owner' });
  expect((await denied).message).toMatch(/Too many/);
  expect(db.rpc.mock.calls.filter(([name]) => name === 'total_focus_seconds')).toHaveLength(5);
  const other = await client(url, 'other-owner'); const allowed = once(other, 'session_created'); other.emit('create_session', { avatar, displayName: 'Other' }); await allowed;
  time = 60_001; const refilled = once(reconnect, 'session_created'); reconnect.emit('create_session', { avatar, displayName: 'Owner' }); await refilled;
});
it('meters every event including payload-free messages across reconnects and disconnects a flood', async () => {
  const { url } = await boot({ supabase: database(), abuseOptions: { limits: { events: [2, 60_000] } } });
  const socket = await client(url, 'flood-owner'); const closed = once(socket, 'disconnect');
  socket.emit('register_user'); socket.emit('request_sync'); socket.emit('request_sync');
  expect(await closed).toBe('io server disconnect');
  const again = await client(url, 'flood-owner'); const secondClose = once(again, 'disconnect'); again.emit('register_user'); await secondClose;
  const innocent = await client(url, 'other-owner'); innocent.emit('request_sync'); expect(innocent.connected).toBe(true);
});
it.each(['join_session', 'create_session'])('always tells an overloaded client that its %s was refused', async event => {
  const { url } = await boot({ supabase: database(), abuseOptions: { limits: { eventsGlobal: [1, 60_000] } } });
  const socket = await client(url, 'owner'); const errors = []; socket.on('session_error', error => errors.push(error));
  // The first event spends the budget, and the second uses up the notice.
  socket.emit('register_user'); socket.emit('request_sync'); socket.emit('request_sync');
  await vi.waitFor(() => expect(errors).toHaveLength(1));
  socket.emit(event, { sessionId: '11111111-1111-4111-8111-111111111111', avatar, displayName: 'Owner' });
  await vi.waitFor(() => expect(errors).toEqual([
    { message: 'Server is busy. Try again shortly.' }, { message: 'Server is busy. Try again shortly.', refused: event },
  ]));
});
it('names the join it refuses when an account runs out of its own event budget', async () => {
  const { url } = await boot({ supabase: database(), abuseOptions: { limits: { events: [2, 60_000] } } });
  const socket = await client(url, 'owner'); const refused = once(socket, 'session_error');
  socket.emit('register_user'); socket.emit('request_sync');
  socket.emit('join_session', { sessionId: '11111111-1111-4111-8111-111111111111', avatar, displayName: 'Owner' });
  expect(await refused).toMatchObject({ refused: 'join_session' });
});
it('throttles HTTP with retry guidance, leaves probes reachable, and emits aggregate metrics without IP/token payloads', async () => {
  const { url, logs, metrics } = await boot({ abuseOptions: { limits: { httpIp: [1, 60_000] } } });
  expect((await fetch(url)).status).toBe(200);
  const denied = await fetch(url, { headers: { 'x-forwarded-for': '198.51.100.77' } }); expect(denied.status).toBe(429);
  expect(Number(denied.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await fetch(`${url}/health`)).status).toBe(200);
  expect(metrics.snapshot().counters.abuse_rejections_http_ip_total).toBe(1);
  expect(logs.join('')).not.toContain('198.51.100.77');
});
it('coalesces overlapping room creation and cancels an awaited room change when Leave arrives', async () => {
  const db = database(); let finish;
  let focusCalls = 0;
  db.rpc.mockImplementation(name => name === 'total_focus_seconds' && ++focusCalls === 1
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null }));
  const { url, metrics } = await boot({ supabase: db });
  const socket = await client(url, 'owner');
  const payload = { avatar, displayName: 'Owner' };
  socket.emit('create_session', payload); socket.emit('create_session', payload);
  await vi.waitFor(() => expect(db.rpc.mock.calls.filter(([name]) => name === 'total_focus_seconds')).toHaveLength(1));
  // A following acknowledged event confirms both creation packets were read.
  await new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(db.rpc.mock.calls.filter(([name]) => name === 'total_focus_seconds')).toHaveLength(1);
  socket.emit('leave_session');
  await new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  finish({ data: 0, error: null });
  await new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(metrics.snapshot().counters.sessions_created_total).toBeUndefined();
  const created = once(socket, 'session_created'); socket.emit('create_session', payload); await created;
  expect(metrics.snapshot().counters.sessions_created_total).toBe(1);
});
it('opens a new room when Leave and Focus are pressed while the first room is still opening', async () => {
  const db = database(); let finish;
  let focusCalls = 0;
  db.rpc.mockImplementation(name => name === 'total_focus_seconds' && ++focusCalls === 1
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null }));
  const { url, metrics } = await boot({ supabase: db });
  const socket = await client(url, 'owner');
  const payload = { avatar, displayName: 'Owner' };
  const settled = () => new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  const created = []; socket.on('session_created', room => created.push(room));
  socket.emit('create_session', payload); await vi.waitFor(() => expect(focusCalls).toBe(1));
  socket.emit('leave_session'); socket.emit('create_session', payload);
  await vi.waitFor(() => expect(created).toHaveLength(1));
  // The abandoned request finishes last. It must not open a room of its own.
  finish({ data: 0, error: null }); await settled();
  expect(created).toHaveLength(1);
  expect(metrics.snapshot().counters.sessions_created_total).toBe(1);
});
it('still coalesces a repeated request after an abandoned one finishes', async () => {
  const db = database(); const finish = [];
  db.rpc.mockImplementation(name => name === 'total_focus_seconds'
    ? new Promise(resolve => { finish.push(() => resolve({ data: 0, error: null })); }) : Promise.resolve({ data: [], error: null }));
  const { url, metrics } = await boot({ supabase: db });
  const socket = await client(url, 'owner');
  const payload = { avatar, displayName: 'Owner' };
  const settled = () => new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  socket.emit('create_session', payload); socket.emit('leave_session'); socket.emit('create_session', payload);
  await vi.waitFor(() => expect(finish).toHaveLength(2));
  finish[0](); await settled();
  socket.emit('create_session', payload); await settled();
  expect(finish).toHaveLength(2);
  const created = once(socket, 'session_created'); finish[1](); await created;
  expect(metrics.snapshot().counters.sessions_created_total).toBe(1);
});
it.each([
  ['sends an invite while the sender stays in the room', false],
  ['does not send an invite for a room the sender left during the friendship check', true],
])('%s', async (_, leaves) => {
  const db = database(); let finish;
  const { url, metrics } = await boot({ supabase: db });
  const host = await client(url, 'host'), friend = await client(url, 'friend');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  const settled = socket => new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  await settled(host); await settled(friend);
  db.rpc.mockImplementation((name, { target }) => name === 'list_accepted_friend_ids' && target === 'host' && !finish
    ? new Promise(resolve => { finish = () => resolve({ data: ['friend'], error: null }); })
    : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null }));
  const invites = [], errors = [];
  friend.on('session_invite', invite => invites.push(invite.sessionId)); host.on('invite_error', error => errors.push(error));
  host.emit('send_invite', { targetUserId: 'friend', sessionId, fromName: 'Host' });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  if (leaves) host.emit('leave_session');
  await settled(host);
  finish(); await settled(host); await settled(friend);
  expect(invites).toEqual(leaves ? [] : [sessionId]);
  expect(metrics.snapshot().counters.session_invites_sent_total).toBe(leaves ? undefined : 1);
  expect(errors).toEqual([]);
});
it('does not send an invite when the last seat is taken during the friendship check', async () => {
  const db = database(); let finish;
  const { url, metrics } = await boot({ supabase: db });
  const host = await client(url, 'host'), friend = await client(url, 'friend'), guest = await client(url, 'guest');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  const { token } = await new Promise(resolve => host.emit('create_share_invite', { sessionId }, resolve));
  const settled = socket => new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  await settled(host); await settled(friend);
  db.rpc.mockImplementation((name, { target }) => name === 'list_accepted_friend_ids' && target === 'host' && !finish
    ? new Promise(resolve => { finish = () => resolve({ data: ['friend'], error: null }); })
    : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null }));
  const invites = [], errors = [];
  friend.on('session_invite', invite => invites.push(invite)); host.on('invite_error', error => errors.push(error));
  host.emit('send_invite', { targetUserId: 'friend', sessionId, fromName: 'Host' });
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  const joined = once(guest, 'sync_state'); guest.emit('join_session', { shareToken: token, avatar, displayName: 'Guest' }); await joined;
  finish(); await settled(host); await settled(friend);
  expect(invites).toEqual([]);
  expect(errors).toEqual([{ message: 'Session is full' }]);
  expect(metrics.snapshot().counters.session_invites_sent_total).toBeUndefined();
});
it('does not send an invite for a room that has closed', async () => {
  const db = database();
  const { url, metrics } = await boot({ supabase: db });
  const host = await client(url, 'host'), friend = await client(url, 'friend');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  db.rpc.mockImplementation(async (name, { target }) => ({ data: name === 'list_accepted_friend_ids' ? (target === 'host' ? ['friend'] : []) : 0, error: null }));
  const invites = []; friend.on('session_invite', invite => invites.push(invite));
  const answered = once(host, 'invite_error').catch(() => null);
  host.emit('leave_session'); host.emit('send_invite', { targetUserId: 'friend', sessionId, fromName: 'Host' });
  expect(await answered).toEqual({ message: 'You are not in this session' });
  await new Promise(resolve => friend.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(invites).toEqual([]);
  expect(metrics.snapshot().counters.session_invites_sent_total).toBeUndefined();
});
it.each(['the connection drops', 'the user leaves'])('lets a user join again when %s before the first join finishes', async reason => {
  const db = database(); let finish;
  const { app, url } = await boot({ supabase: db });
  const host = await client(url, 'host'), guest = await client(url, 'guest');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  db.rpc.mockImplementation((name, { target }) => name === 'total_focus_seconds' && target === 'guest' && !finish
    ? new Promise(resolve => { finish = () => resolve({ data: 0, error: null }); })
    : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? ['host'] : 0, error: null }));
  const payload = { sessionId, avatar, displayName: 'Guest' };
  guest.emit('join_session', payload); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  let again = guest;
  if (reason === 'the connection drops') {
    guest.close(); await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(1));
    again = await client(url, 'guest');
  } else guest.emit('leave_session');
  const errors = []; again.on('session_error', error => errors.push(error));
  const joined = once(again, 'sync_state').catch(() => null); again.emit('join_session', { ...payload, displayName: 'Guest again' });
  const room = await joined;
  expect(errors).toEqual([]);
  expect(Object.keys(room.players)).toEqual([host.id, again.id]);
  // The abandoned join finishes last and must not disturb the seat.
  finish(); await new Promise(resolve => again.emit('get_online_friends', { friendIds: [] }, resolve));
  const synced = once(again, 'sync_state'); again.emit('request_sync');
  const { players } = await synced;
  expect(Object.keys(players)).toEqual([host.id, again.id]);
  expect(players[again.id].displayName).toBe('Guest again');
});
it('keeps a third person out while a player reconnects and their old tab leaves', async () => {
  const db = database(); let finish;
  const { url } = await boot({ supabase: db });
  const host = await client(url, 'host'), oldTab = await client(url, 'guest');
  const newTab = await client(url, 'guest'), third = await client(url, 'third');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  let stall = false;
  db.rpc.mockImplementation((name, { target }) => name === 'total_focus_seconds' && target === 'guest' && stall
    ? new Promise(resolve => { finish = () => resolve({ data: 0, error: null }); })
    : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? ['host'] : 0, error: null }));
  const payload = { sessionId, avatar, displayName: 'Guest' };
  const joined = once(oldTab, 'sync_state'); oldTab.emit('join_session', payload); await joined;
  stall = true; newTab.emit('join_session', payload); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  const left = once(host, 'player_left'); oldTab.emit('leave_session'); await left;
  const answer = Promise.race([once(third, 'session_error'), once(third, 'sync_state')]).catch(() => null);
  third.emit('join_session', { ...payload, displayName: 'Third' });
  expect(await answer).toMatchObject({ message: 'Session is full' });
  const rejoined = once(newTab, 'sync_state'); finish();
  expect(Object.keys((await rejoined).players)).toEqual([host.id, newTab.id]);
});
it('does not report a refused join that the user already left', async () => {
  const db = database(); let refuseJoin;
  const { url } = await boot({ supabase: db });
  const host = await client(url, 'host'), guest = await client(url, 'guest');
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  db.rpc.mockImplementation(name => name === 'total_focus_seconds' ? Promise.resolve({ data: 0, error: null })
    : new Promise(resolve => { refuseJoin = () => resolve({ data: name === 'list_accepted_friend_ids' ? [] : false, error: null }); }));
  const errors = []; guest.on('session_error', error => errors.push(error));
  guest.emit('join_session', { sessionId, avatar, displayName: 'Guest' });
  await vi.waitFor(() => expect(refuseJoin).toBeTypeOf('function'));
  const created = once(guest, 'session_created');
  guest.emit('leave_session'); guest.emit('create_session', { avatar, displayName: 'Guest' }); await created;
  refuseJoin(); const synced = once(guest, 'sync_state'); guest.emit('request_sync'); await synced;
  expect(errors).toEqual([]);
});
it('retains async-operation slots through disconnect, then releases without creating a ghost room', async () => {
  const db = database(); let finish;
  let focusCalls = 0;
  db.rpc.mockImplementation(name => name === 'total_focus_seconds' && ++focusCalls === 1
    ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null }));
  const { app, url, metrics } = await boot({ supabase: db, abuseOptions: { limits: { actionsPerAccount: 1 } } });
  const first = await client(url, 'owner');
  first.emit('create_session', { avatar, displayName: 'Owner' });
  await vi.waitFor(() => expect(db.rpc.mock.calls.filter(([name]) => name === 'total_focus_seconds')).toHaveLength(1)); first.close();
  await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(0));
  const second = await client(url, 'owner');
  const busy = once(second, 'session_error'); second.emit('create_session', { avatar, displayName: 'Owner' });
  expect((await busy).message).toMatch(/busy/); expect(db.rpc.mock.calls.filter(([name]) => name === 'total_focus_seconds')).toHaveLength(1);
  finish({ data: 0, error: null });
  // Waiting for an unrelated client's acknowledgement allows the settled
  // read/finally to run without spending this account's occupied slot.
  const other = await client(url, 'other'); await new Promise(resolve => other.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(metrics.snapshot().counters.sessions_created_total).toBeUndefined();
  const created = once(second, 'session_created'); second.emit('create_session', { avatar, displayName: 'Owner' }); await created;
});
it('rejects global overload without disconnecting innocent accounts and keeps Stop and Leave available', async () => {
  let time = 0; const { app, url, metrics } = await boot({ supabase: database(), abuseOptions: { now: () => time, limits: { eventsGlobal: [1, 1000] } } });
  const first = await client(url, 'first'), second = await client(url, 'second');
  const created = once(first, 'session_created'); first.emit('create_session', { avatar, displayName: 'Owner' });
  const { sessionId } = await created; time = 1001;
  const focus = once(first, 'phase_change'); first.emit('start_session', { sessionId, mode: 'flow', focusDuration: 1500, breakDuration: 300 });
  expect((await focus).phase).toBe('focus'); time = 2002;
  await new Promise(resolve => first.emit('get_online_friends', { friendIds: [] }, resolve));
  await new Promise(resolve => second.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(metrics.snapshot().counters.abuse_rejections_events_global_total).toBe(1); expect(second.connected).toBe(true);
  const stopped = once(first, 'phase_change'); first.emit('stop_session', { sessionId });
  expect((await stopped).phase).toBe('waiting');
  const serverSocket = app.io.sockets.sockets.get(first.id); first.emit('leave_session');
  await vi.waitFor(() => expect(serverSocket.rooms.size).toBe(1));
  time = 3003; await new Promise(resolve => second.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(second.connected).toBe(true);
});
it.each([
  ['the friend list cannot be read', { unreadable: true }],
  ['the server is overloaded', { limits: { eventsGlobal: [1, 60_000] }, attempts: 2 }],
  ['the account asks too often', { attempts: 21 }],
  ['the account has too much running', { limits: { actionsPerAccount: 0 } }],
])('says it does not know who is online when %s', async (_, { unreadable = false, limits = {}, attempts = 1 }) => {
  const db = database();
  if (unreadable) {
    const failed = Promise.resolve({ data: null, error: new Error('unreadable') });
    db.rpc.mockReturnValue(failed); db.from = () => { const q = { select: () => q, update: () => q, eq: () => q, not: () => q, then: (...args) => failed.then(...args) }; return q; };
  }
  const { url } = await boot({ supabase: db, abuseOptions: { now: () => 0, limits } });
  const socket = await client(url, 'owner'); let answer;
  for (let attempt = 0; attempt < attempts; attempt++) {
    answer = await new Promise(resolve => socket.emit('get_online_friends', { friendIds: ['friend'] }, (...args) => resolve(args)));
  }
  // The empty list keeps older clients working.
  expect(answer).toEqual([[], true]);
});
it.each([100, 101, 1000])('shows who is online to someone with %i friends', async count => {
  const friends = Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const db = database(); db.rpc.mockImplementation(async name => ({ data: name === 'list_accepted_friend_ids' ? friends : 0, error: null }));
  const { url } = await boot({ supabase: db });
  await client(url, friends.at(-1)); const socket = await client(url, 'owner');
  const answer = await new Promise(resolve => socket.emit('get_online_friends', { friendIds: friends }, (...args) => resolve(args)));
  expect(answer).toEqual([[friends.at(-1)]]);
});
it('applies backpressure to new rounds while preserving Stop and exactly one recording for accepted focus', async () => {
  const db = database(), records = [], pending = []; let blocked = true;
  db.rpc.mockImplementation((name, payload) => {
    if (name !== 'record_focus_session') return Promise.resolve({ data: name === 'list_accepted_friend_ids' ? [] : 0, error: null });
    records.push(payload);
    const result = { data: { session_id: payload.p_recording_key, inserted: true }, error: null };
    return blocked ? new Promise(resolve => pending.push(() => resolve(result))) : Promise.resolve(result);
  });
  const { url, metrics } = await boot({ supabase: db, abuseOptions: { focusSaveHighWater: 1 } });
  async function room(owner) {
    const socket = await client(url, owner), created = once(socket, 'session_created');
    socket.emit('create_session', { avatar, displayName: 'Owner' }); const { sessionId } = await created;
    const focus = once(socket, 'phase_change'); socket.emit('start_session', { sessionId, mode: 'flow', focusDuration: 1500, breakDuration: 300 });
    expect((await focus).phase).toBe('focus'); return { socket, sessionId };
  }
  const a = await room('a'), b = await room('b');
  const waiting = once(a.socket, 'phase_change'); a.socket.emit('stop_session', { sessionId: a.sessionId }); await waiting;
  await vi.waitFor(() => expect(records).toHaveLength(1));
  const denied = once(a.socket, 'session_error'); a.socket.emit('start_session', { sessionId: a.sessionId, mode: 'flow', focusDuration: 1500, breakDuration: 300 });
  expect((await denied).message).toMatch(/catching up/);
  const blockedBreak = once(b.socket, 'session_error'); b.socket.emit('finish_flow_focus', { sessionId: b.sessionId }); await blockedBreak;
  const stopped = once(b.socket, 'phase_change'); b.socket.emit('stop_session', { sessionId: b.sessionId }); expect((await stopped).phase).toBe('waiting');
  await vi.waitFor(() => expect(records).toHaveLength(2));
  expect(new Set(records.map(record => record.p_recording_key)).size).toBe(2);
  blocked = false; pending.forEach(finish => finish());
  await vi.waitFor(() => expect(metrics.snapshot().counters.focus_record_success_total).toBe(2));
  const resumed = once(a.socket, 'phase_change'); a.socket.emit('start_session', { sessionId: a.sessionId, mode: 'flow', focusDuration: 1500, breakDuration: 300 });
  expect((await resumed).phase).toBe('focus');
});

it.each([
  ['join', 'keeps a deleted account out of the room it was joining, so its seat can be taken'],
  ['create', 'does not open a room for an account that was deleted'],
])('%s: %s', async (kind) => {
  const db = database(); const held = {}; let onThirdReserved = () => {};
  const { app, url, metrics } = await boot({ supabase: db });
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: 'guest', session_id: 'session', exp: now + 3600, amr: [{ method: 'oauth', timestamp: now }] };
  const signedIn = { auth: { token: `test.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.stub` } };
  const host = await client(url, 'host'), third = await client(url, 'third');
  const joiningTab = await client(url, 'guest', signedIn), deletingTab = await client(url, 'guest', signedIn);
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  db.rpc.mockImplementation((name, { target }) => {
    if (name === 'list_accepted_friend_ids') return Promise.resolve({ data: ['host'], error: null });
    if (name !== 'total_focus_seconds' || target === 'host') return Promise.resolve({ data: 0, error: null });
    return new Promise(resolve => {
      held[target] = () => resolve({ data: 0, error: null });
      if (target === 'third') onThirdReserved();
    });
  });
  const payload = { sessionId, avatar, displayName: 'Player' };
  joiningTab.emit(kind === 'join' ? 'join_session' : 'create_session', payload);
  await vi.waitFor(() => expect(held.guest).toBeTypeOf('function'));

  // Deletion clears the account's seats, then closes its sockets on the next
  // tick. This lands in between: the third person takes the seat, and only then
  // does the deleted account's own read finish.
  const thirdOnServer = app.io.sockets.sockets.get(third.id);
  onThirdReserved = () => held.guest();
  db.auth.admin = { deleteUser: vi.fn(async () => {
    setImmediate(() => { for (const listener of thirdOnServer.listeners('join_session')) listener(payload); });
    return { error: null };
  }) };
  const closed = once(joiningTab, 'disconnect');
  expect(await deletingTab.timeout(2000).emitWithAck('delete_account', { confirmation: 'DELETE' })).toEqual({ ok: true });
  await closed; await vi.waitFor(() => expect(held.third).toBeTypeOf('function'));
  const joined = once(third, 'sync_state'); held.third();
  expect(Object.keys((await joined).players)).toEqual([host.id, third.id]);
  expect(metrics.snapshot().counters.sessions_created_total).toBe(1);
});

it('turns away a tab that was still signing in when its account was deleted', async () => {
  const db = database(); const verify = db.auth.getUser.getMockImplementation(); const held = [];
  const { app, url } = await boot({ supabase: db });
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: 'guest', session_id: 'session', exp: now + 3600, amr: [{ method: 'oauth', timestamp: now }] };
  const guest = await client(url, 'guest', { auth: { token: `test.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.stub` } });
  // Both checks succeed at Auth before the deletion, but answer after it.
  let hold = true;
  db.auth.getUser.mockImplementation(async token => {
    const answer = await verify(token);
    if (hold) await new Promise(resolve => held.push(resolve));
    return answer;
  });
  const signingIn = client(url, 'guest', {}, true).catch(error => error), other = client(url, 'other');
  await vi.waitFor(() => expect(held).toHaveLength(2));
  hold = false;
  db.auth.admin = { deleteUser: async () => ({ error: null }) };
  const closed = once(guest, 'disconnect');
  expect(await guest.timeout(2000).emitWithAck('delete_account', { confirmation: 'DELETE' })).toEqual({ ok: true });
  await closed;
  held.forEach(answer => answer());
  expect((await other).connected).toBe(true);
  expect((await signingIn).message).toBe('Invalid or expired token');
  expect([...app.io.sockets.sockets.values()].map(socket => socket.userId)).toEqual(['other']);
});

it('ignores a new room request from a deleted account before its sockets close', async () => {
  const db = database();
  const { app, url } = await boot({ supabase: db });
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: 'guest', session_id: 'session', exp: now + 3600, amr: [{ method: 'oauth', timestamp: now }] };
  const host = await client(url, 'host'), third = await client(url, 'third');
  const guest = await client(url, 'guest', { auth: { token: `test.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.stub` } });
  const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId } = await opened;
  const { token } = await new Promise(resolve => host.emit('create_share_invite', { sessionId }, resolve));
  const payload = { shareToken: token, avatar, displayName: 'Player' };
  const guestOnServer = app.io.sockets.sockets.get(guest.id);
  db.auth.admin = { deleteUser: async () => {
    setImmediate(() => { for (const listener of guestOnServer.listeners('join_session')) listener(payload); });
    return { error: null };
  } };
  const closed = once(guest, 'disconnect');
  expect(await guest.timeout(2000).emitWithAck('delete_account', { confirmation: 'DELETE' })).toEqual({ ok: true });
  await closed;
  // Neither the seat nor the single-use link was spent on the deleted account.
  const answer = Promise.race([once(third, 'session_error'), once(third, 'sync_state')]);
  third.emit('join_session', payload);
  expect(Object.keys((await answer).players ?? {})).toEqual([host.id, third.id]);
});

it("closes a page's older connection even when that one finishes signing in last", async () => {
  const db = database(), verify = db.auth.getUser.getMockImplementation(); let finish;
  db.auth.getUser.mockImplementationOnce(token => new Promise(resolve => { finish = () => resolve(verify(token)); }));
  const { url } = await boot({ supabase: db });
  const signingIn = client(url, 'owner', {}, false, 'page-1');
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  const newer = await client(url, 'owner', {}, false, 'page-1');
  finish(); const older = await signingIn;
  await vi.waitFor(() => expect(older.connected).toBe(false));
  await new Promise(resolve => newer.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(newer.connected).toBe(true);
});
it("closes a page's older connection even when its sign-in request arrives last", async () => {
  const { url } = await boot({ supabase: database() });
  const transport = new Manager(url, { autoConnect: false, reconnection: false, transports: ['websocket'] });
  await new Promise((resolve, reject) => transport.open(error => error ? reject(error) : resolve()));
  const newer = await client(url, 'owner', {}, false, 'page-1');
  const older = transport.socket('/', { auth: newer.auth }); clients.add(older);
  const closed = once(older, 'disconnect'); older.connect(); await closed;
  await new Promise(resolve => newer.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(newer.connected).toBe(true);
});
// The app can ask to connect again while its first sign-in is being checked.
it('keeps a connection that signs in twice', async () => {
  const db = database(), verify = db.auth.getUser.getMockImplementation(), held = [];
  db.auth.getUser.mockImplementation(token => new Promise(resolve => held.push(() => resolve(verify(token)))));
  const { url, app } = await boot({ supabase: db });
  const signingIn = client(url, 'owner', {}, false, 'page-1');
  await vi.waitFor(() => expect(held).toHaveLength(1));
  const [socket] = [...clients]; socket.connect();
  await vi.waitFor(() => expect(held).toHaveLength(2));
  for (const finish of held) finish();
  await signingIn; await vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(2));
  await new Promise(resolve => socket.emit('get_online_friends', { friendIds: [] }, resolve));
  expect(socket.connected).toBe(true);
});
describe('an interrupted join through an invite link', () => {
  // Opens a room and holds the guest's first focus read, or lets it through.
  async function linkedRoom(holdRead) {
    const db = database(); const held = { on: holdRead }, friends = [];
    const { app, url } = await boot({ supabase: db });
    const host = await client(url, 'host'), guest = await client(url, 'guest');
    const opened = once(host, 'session_created'); host.emit('create_session', { avatar, displayName: 'Host' });
    const { sessionId } = await opened;
    const { token } = await new Promise(resolve => host.emit('create_share_invite', { sessionId }, resolve));
    db.rpc.mockImplementation((name, { target }) => name === 'total_focus_seconds' && target === 'guest' && held.on && !held.finish
      ? new Promise(resolve => { held.finish = () => resolve({ data: 0, error: null }); })
      : Promise.resolve({ data: name === 'list_accepted_friend_ids' ? friends : 0, error: null }));
    const open = async (socket) => {
      const answer = Promise.race([once(socket, 'session_error'), once(socket, 'sync_state')]);
      socket.emit('join_session', { shareToken: token, avatar, displayName: 'Guest' });
      const { message, players } = await answer;
      return message ?? Object.keys(players);
    };
    const start = (socket = guest) => socket.emit('join_session', { shareToken: token, avatar, displayName: 'Guest' });
    const gone = () => vi.waitFor(() => expect(app.io.sockets.sockets.size).toBe(1));
    return { app, url, host, guest, held, open, start, gone, friends, room: sessionId };
  }

  it.each(['before', 'after'])('lets the same user open the link again %s the abandoned join ends', async when => {
    const { url, host, guest, held, open, start, gone } = await linkedRoom(true);
    start(); await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'));
    guest.close(); await gone();
    const again = await client(url, 'guest');
    if (when === 'after') { held.finish(); await new Promise(resolve => again.emit('get_online_friends', { friendIds: [] }, resolve)); }
    expect(await open(again)).toEqual([host.id, again.id]);
    held.finish();
  });

  // The server can take a while to notice that the first connection is dead.
  it.each([
    ["keeps a page's newer connection in the room", 'page-1', false, ['again']],
    ['keeps a page out of the room it left on its newer connection', 'page-1', true, []],
    ['still gives the seat to another tab', 'page-2', false, ['guest']],
  ])('%s when the older join finishes last', async (_, page, leaves, seated) => {
    const { url, host, held, open, start } = await linkedRoom(true);
    const guest = await client(url, 'guest', {}, false, 'page-1');
    start(guest); await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'));
    const again = await client(url, 'guest', {}, false, page);
    const ids = { guest: guest.id, again: again.id };
    expect(await open(again)).toEqual([host.id, ids.again]);
    if (leaves) again.emit('leave_session');
    held.finish(); await new Promise(resolve => again.emit('get_online_friends', { friendIds: [] }, resolve));
    const synced = once(host, 'sync_state'); host.emit('request_sync');
    expect(Object.keys((await synced).players)).toEqual([host.id, ...seated.map(name => ids[name])]);
  });

  it('keeps others out while the join is running, then lets someone else use the link', async () => {
    const { url, host, guest, held, open, start } = await linkedRoom(true);
    start(); await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'));
    const other = await client(url, 'other');
    expect(await open(other)).toBe('Invite link is invalid or expired');
    guest.emit('leave_session'); await new Promise(resolve => guest.emit('get_online_friends', { friendIds: [] }, resolve));
    held.finish(); await new Promise(resolve => guest.emit('get_online_friends', { friendIds: [] }, resolve));
    expect(await open(other)).toEqual([host.id, other.id]);
  });

  it('lets a user back in by the same link when their connection drops after they got in', async () => {
    const { url, host, guest, open, start, gone } = await linkedRoom(false);
    const joined = once(host, 'player_joined'); start(); await joined;
    guest.close(); await gone();
    const other = await client(url, 'other');
    expect(await open(other)).toBe('Invite link is invalid or expired');
    const again = await client(url, 'guest');
    expect(await open(again)).toEqual([host.id, again.id]);
  });

  it('does not revive a used link when its user leaves and comes back another way', async () => {
    const { url, host, guest, open, room, friends } = await linkedRoom(false);
    expect(await open(guest)).toEqual([host.id, guest.id]);
    const left = once(host, 'player_left'); guest.emit('leave_session'); await left;
    friends.push('host');
    const back = once(guest, 'sync_state'); guest.emit('join_session', { sessionId: room, avatar, displayName: 'Guest' }); await back;
    const otherTab = await client(url, 'guest');
    expect(await open(otherTab)).toBe('Invite link is invalid or expired');
  });

  it('keeps the link when the old tab leaves while its user is reconnecting', async () => {
    const { app, url, host, guest, held, open, start } = await linkedRoom(false);
    expect(await open(guest)).toEqual([host.id, guest.id]);
    held.on = true;
    const newTab = await client(url, 'guest');
    const rejoined = once(newTab, 'sync_state'); start(newTab);
    await vi.waitFor(() => expect(held.finish).toBeTypeOf('function'));
    const left = once(host, 'player_left'); guest.emit('leave_session'); await left;
    held.finish(); await rejoined;
    const oldId = newTab.id; newTab.close(); await vi.waitFor(() => expect(app.io.sockets.sockets.has(oldId)).toBe(false));
    const again = await client(url, 'guest');
    expect(await open(again)).toEqual([host.id, again.id]);
  });

  it("keeps a seated user's link working for them after a newer link is used", async () => {
    const { url, host, guest, open, room } = await linkedRoom(false);
    await open(guest);
    const left = once(guest, 'player_left'); host.emit('leave_session'); await left;
    const { token } = await new Promise(resolve => guest.emit('create_share_invite', { sessionId: room }, resolve));
    const third = await client(url, 'third');
    const joined = once(third, 'sync_state'); third.emit('join_session', { shareToken: token, avatar, displayName: 'Third' }); await joined;
    const otherTab = await client(url, 'guest');
    expect((await open(otherTab)).sort()).toEqual([otherTab.id, third.id].sort());
  });

  it('does not let a used link back in after the user leaves', async () => {
    const { host, guest, open } = await linkedRoom(false);
    expect(await open(guest)).toEqual([host.id, guest.id]);
    const left = once(host, 'player_left'); guest.emit('leave_session'); await left;
    expect(await open(guest)).toBe('Invite link is invalid or expired');
  });
});

it('releases a disconnected grace slot in the old room when a new room opens on reconnect', async () => {
  const { url } = await boot({ supabase: database() });
  const host = await client(url, 'host');
  const guest = await client(url, 'guest');

  const created = once(host, 'session_created');
  host.emit('create_session', { avatar, displayName: 'Host' });
  const { sessionId: oldRoom } = await created;
  const { token } = await new Promise(resolve => host.emit('create_share_invite', { sessionId: oldRoom }, resolve));

  const joined = once(guest, 'sync_state');
  guest.emit('join_session', { shareToken: token, avatar, displayName: 'Guest' });
  await joined;

  const disconnected = once(host, 'player_disconnected');
  const oldGuestId = guest.id;
  guest.close();
  expect(await disconnected).toEqual({ playerId: oldGuestId });

  const reconnected = await client(url, 'guest');
  const left = once(host, 'player_left');
  const newCreated = once(reconnected, 'session_created');
  reconnected.emit('create_session', { avatar, displayName: 'Guest' });
  const { sessionId: newRoom } = await newCreated;
  expect(newRoom).not.toBe(oldRoom);
  expect(await left).toEqual({ playerId: oldGuestId });
});

it('limits repeated deletion requests across tabs and acknowledges the refusal', async () => {
  const { url } = await boot({ supabase: database() });
  const first = await client(url, 'same-owner');
  const second = await client(url, 'same-owner');
  const attempt = socket => socket.timeout(2000).emitWithAck('delete_account', { confirmation: 'DELETE' });
  for (let i = 0; i < 3; ++i) {
    expect(await attempt(first)).toMatchObject({ ok: false, message: expect.stringMatching(/sign back in/) });
  }
  expect(await attempt(second)).toEqual({ ok: false, message: 'Wait a minute before trying again.' });
});
