import { describe, expect, it, vi } from 'vitest';
import { registerAccountHandlers } from './accountHandlers.js';
import { registerSocialHandlers } from './socialHandlers.js';

function capturePayloadHandlers() {
  const handlers = new Map();
  const options = new Map();
  return {
    handlers,
    options,
    onPayload: vi.fn((socket, event, handler, eventOptions) => {
      handlers.set(event, handler);
      options.set(event, eventOptions);
    }),
  };
}

function fakeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function fakeMetrics() {
  return { increment: vi.fn() };
}

describe('account handlers', () => {
  it('registers only the verified socket identity and broadcasts once', () => {
    const listeners = new Map();
    const socket = {
      id: 'socket-1',
      userId: 'verified-user',
      on: vi.fn((event, handler) => listeners.set(event, handler)),
    };
    const presence = { add: vi.fn().mockReturnValue(true) };
    const broadcastPresence = vi.fn();
    const payloads = capturePayloadHandlers();

    registerAccountHandlers({
      socket,
      io: { sockets: { sockets: new Map() } },
      onPayload: payloads.onPayload,
      supabase: null,
      presence,
      broadcastPresence,
      removeUserFromLiveSessions: vi.fn(),
      metrics: fakeMetrics(),
      logger: fakeLogger(),
    });
    listeners.get('register_user')({ userId: 'attacker' });

    expect(presence.add).toHaveBeenCalledWith('verified-user', 'socket-1');
    expect(broadcastPresence).toHaveBeenCalledWith('verified-user', true);
  });

  function verifiedSession(socket) {
    socket.connected = true;
    socket.handshake = { auth: { token: sessionToken(10) } };
    return { auth: { getUser: vi.fn().mockResolvedValue({
      data: { user: { id: socket.userId, email: 'verified@example.com' } },
    }) } };
  }

  it('deletes only the verified account and disconnects all of its tabs', async () => {
    const payloads = capturePayloadHandlers();
    const socket = {
      id: 'socket-1',
      userId: 'verified-user',
      userEmail: 'old@example.com',
      on: vi.fn(),
    };
    const supabase = verifiedSession(socket);
    const matchingTab = { userId: 'verified-user', disconnect: vi.fn() };
    const otherTab = { userId: 'other-user', disconnect: vi.fn() };
    const deleteAccount = vi.fn().mockResolvedValue(undefined);
    const commit = vi.fn();
    const prepareAccountDeletion = vi.fn().mockResolvedValue({ commit, abort: vi.fn() });
    const removeUserFromLiveSessions = vi.fn();
    const respond = vi.fn();

    registerAccountHandlers({
      socket,
      io: { sockets: { sockets: new Map([
        ['matching', matchingTab],
        ['other', otherTab],
      ]) } },
      onPayload: payloads.onPayload,
      supabase,
      presence: { add: vi.fn() },
      broadcastPresence: vi.fn(),
      removeUserFromLiveSessions,
      prepareAccountDeletion,
      metrics: fakeMetrics(),
      logger: fakeLogger(),
      deleteAccount,
      schedule: (callback) => callback(),
    });
    await payloads.handlers.get('delete_account')({
      confirmation: 'DELETE',
      userId: 'attacker-chosen-user',
    }, respond);

    expect(deleteAccount).toHaveBeenCalledWith(
      supabase,
      { userId: 'verified-user', email: 'verified@example.com' },
    );
    expect(prepareAccountDeletion).toHaveBeenCalledWith('verified-user');
    expect(prepareAccountDeletion.mock.invocationCallOrder[0])
      .toBeLessThan(deleteAccount.mock.invocationCallOrder[0]);
    expect(commit).toHaveBeenCalledOnce();
    expect(removeUserFromLiveSessions).toHaveBeenCalledWith('verified-user');
    expect(respond).toHaveBeenCalledWith({ ok: true });
    expect(matchingTab.disconnect).toHaveBeenCalledWith(true);
    expect(otherTab.disconnect).not.toHaveBeenCalled();
  });

  it('restores deletion availability after a failed privileged operation', async () => {
    const payloads = capturePayloadHandlers();
    const socket = { id: 'socket-1', userId: 'user-1', on: vi.fn() };
    const metrics = fakeMetrics();
    const respond = vi.fn();
    const abort = vi.fn();

    registerAccountHandlers({
      socket,
      io: { sockets: { sockets: new Map() } },
      onPayload: payloads.onPayload,
      supabase: verifiedSession(socket),
      presence: { add: vi.fn() },
      broadcastPresence: vi.fn(),
      removeUserFromLiveSessions: vi.fn(),
      metrics,
      logger: fakeLogger(),
      prepareAccountDeletion: vi.fn().mockResolvedValue({ commit: vi.fn(), abort }),
      deleteAccount: vi.fn().mockRejectedValue(
        Object.assign(new Error('private detail'), { code: 'PGRST001' }),
      ),
    });
    await payloads.handlers.get('delete_account')({ confirmation: 'DELETE' }, respond);

    expect(socket.accountDeletionPending).toBe(false);
    expect(abort).toHaveBeenCalledOnce();
    expect(metrics.increment).toHaveBeenCalledWith('account_deletion_failures_total');
    expect(respond).toHaveBeenCalledWith({
      ok: false,
      message: 'Account deletion could not be confirmed. Please retry before starting another focus session.',
    });
  });

  it('does not delete the account when pending rounds cannot be discarded', async () => {
    const payloads = capturePayloadHandlers();
    const deleteAccount = vi.fn();
    const respond = vi.fn();
    const socket = { id: 'socket-1', userId: 'user-1', on: vi.fn() };
    registerAccountHandlers({
      socket,
      io: { sockets: { sockets: new Map() } },
      onPayload: payloads.onPayload,
      supabase: verifiedSession(socket),
      presence: { add: vi.fn() },
      broadcastPresence: vi.fn(),
      removeUserFromLiveSessions: vi.fn(),
      prepareAccountDeletion: vi.fn().mockRejectedValue(new Error('queue unavailable')),
      metrics: fakeMetrics(),
      logger: fakeLogger(),
      deleteAccount,
    });

    await payloads.handlers.get('delete_account')({ confirmation: 'DELETE' }, respond);
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(respond).toHaveBeenCalledWith({
      ok: false,
      message: 'Could not delete your account. Please try again.',
    });
  });
});

describe('social handlers', () => {
  function setup(overrides = {}) {
    const payloads = capturePayloadHandlers();
    const deliveries = [];
    const socket = {
      id: 'sender-socket',
      userId: 'sender-user',
      emit: vi.fn(),
    };
    const presence = {
      isOnline: vi.fn((id) => id === 'online-friend'),
      socketsFor: vi.fn().mockReturnValue(['target-tab-1', 'target-tab-2']),
    };
    const dependencies = {
      socket,
      io: {
        to: (socketId) => ({
          emit: (event, payload) => deliveries.push({ socketId, event, payload }),
        }),
      },
      onPayload: payloads.onPayload,
      presence,
      sessions: {},
      getFriendIds: vi.fn().mockResolvedValue(['online-friend', 'offline-friend']),
      areFriends: vi.fn().mockResolvedValue(true),
      inviteRateLimit: vi.fn().mockReturnValue(true),
      metrics: fakeMetrics(),
      logger: fakeLogger(),
      ...overrides,
    };
    registerSocialHandlers(dependencies);
    return { ...dependencies, payloads, deliveries };
  }

  it('returns only requested ids that are both accepted and online', async () => {
    const { payloads, getFriendIds } = setup();
    const callback = vi.fn();

    await payloads.handlers.get('get_online_friends')({
      friendIds: ['online-friend', 'offline-friend', 'stranger'],
    }, callback);

    expect(getFriendIds).toHaveBeenCalledWith('sender-user');
    expect(callback).toHaveBeenCalledWith(['online-friend']);
  });

  it('delivers a friend invite to every tab using server-owned room state', async () => {
    const session = {
      world: 'space',
      players: { 'sender-socket': {} },
      pendingJoinUserIds: new Map(),
      invitedUserIds: new Set(),
    };
    const { payloads, deliveries, metrics } = setup({
      sessions: { room: session },
    });

    await payloads.handlers.get('send_invite')({
      targetUserId: 'target-user',
      sessionId: 'room',
      fromName: 'Sender',
      worldId: 'attacker-world',
      fromUserId: 'attacker-user',
    });

    expect(session.invitedUserIds.has('target-user')).toBe(true);
    expect(deliveries).toEqual([
      {
        socketId: 'target-tab-1',
        event: 'session_invite',
        payload: {
          sessionId: 'room',
          worldId: 'space',
          fromName: 'Sender',
          fromUserId: 'sender-user',
        },
      },
      {
        socketId: 'target-tab-2',
        event: 'session_invite',
        payload: {
          sessionId: 'room',
          worldId: 'space',
          fromName: 'Sender',
          fromUserId: 'sender-user',
        },
      },
    ]);
    expect(metrics.increment).toHaveBeenCalledWith('session_invites_sent_total');
  });

  it('applies invite rate limiting before parsing attacker payloads', async () => {
    const inviteRateLimit = vi.fn().mockReturnValue(false);
    const { payloads, socket, areFriends } = setup({ inviteRateLimit });

    await payloads.handlers.get('send_invite')({ targetUserId: null });

    expect(inviteRateLimit).toHaveBeenCalledWith('sender-socket');
    expect(socket.emit).toHaveBeenCalledWith('invite_error', {
      message: 'Too many invites, slow down',
    });
    expect(areFriends).not.toHaveBeenCalled();
  });

  function inviteDuringCheck(settle) {
    const room = {
      world: 'space',
      players: { 'sender-socket': { userId: 'sender-user' } },
      pendingJoinUserIds: new Map(),
      invitedUserIds: new Set(),
    };
    let finish;
    const areFriends = () => new Promise((resolve, reject) => { finish = () => settle(resolve, reject); });
    const context = setup({ sessions: { room }, areFriends });
    const sending = context.payloads.handlers.get('send_invite')({ targetUserId: 'target-user', sessionId: 'room' });
    return { ...context, room, finish: () => { finish(); return sending; } };
  }

  it.each([
    ['friends', (resolve) => resolve(true)],
    ['not friends', (resolve) => resolve(false)],
    ['unknown', (_, reject) => reject(new Error('unreadable'))],
  ])('says and sends nothing after the sender leaves mid-check (%s)', async (_, settle) => {
    const { room, finish, deliveries, socket } = inviteDuringCheck(settle);
    delete room.players['sender-socket'];
    room.players['other-socket'] = { userId: 'other-user' };
    await finish();
    expect(room.invitedUserIds.size).toBe(0);
    expect(deliveries).toEqual([]);
    expect(socket.emit).not.toHaveBeenCalled();
  });

  it('still sends when the sender only reconnected mid-check', async () => {
    const { room, finish, deliveries } = inviteDuringCheck((resolve) => resolve(true));
    delete room.players['sender-socket'];
    room.players['new-sender-socket'] = { userId: 'sender-user' };
    await finish();
    expect(room.invitedUserIds.has('target-user')).toBe(true);
    expect(deliveries).toHaveLength(2);
  });

  it.each([
    ['taken', (room) => { room.players['guest-socket'] = { userId: 'guest-user' }; }],
    ['held for someone joining', (room) => { room.pendingJoinUserIds.set('guest-user', new Set([{}])); }],
  ])('does not invite anyone when the last seat is %s mid-check', async (_, fill) => {
    const { room, finish, deliveries, socket } = inviteDuringCheck((resolve) => resolve(true));
    fill(room);
    await finish();
    expect(room.invitedUserIds.size).toBe(0);
    expect(deliveries).toEqual([]);
    expect(socket.emit).toHaveBeenCalledExactlyOnceWith('invite_error', { message: 'Session is full' });
  });

  it('does not check friendship for a room that has closed', async () => {
    const { payloads, areFriends, deliveries, socket } = setup();
    await payloads.handlers.get('send_invite')({ targetUserId: 'target-user', sessionId: 'closed-room' });
    expect(socket.emit).toHaveBeenCalledExactlyOnceWith('invite_error', { message: 'You are not in this session' });
    expect(areFriends).not.toHaveBeenCalled();
    expect(deliveries).toEqual([]);
  });

  it('still sends an invite that names no room', async () => {
    const { payloads, deliveries } = setup();
    await payloads.handlers.get('send_invite')({ targetUserId: 'target-user' });
    expect(deliveries).toHaveLength(2);
  });
});

it.each(['stale', 'revoked', 'different account', 'offline', 'missing'])('blocks %s sessions before discarding pending rounds', async reason => {
  const payloads = capturePayloadHandlers();
  const prepareAccountDeletion = vi.fn();
  const respond = vi.fn();
  const token = sessionToken(reason === 'stale' ? 301 : 10);
  const getUser = vi.fn(async () => {
    if (reason === 'offline') throw new Error('offline');
    if (reason === 'revoked') return { data: { user: null }, error: {} };
    return { data: { user: { id: reason === 'different account' ? 'other' : 'verified-user' } } };
  });
  const socket = { userId: 'verified-user', on: vi.fn(), connected: true,
    handshake: { auth: { token: reason === 'missing' ? undefined : token } } };
  registerAccountHandlers({ socket, supabase: { auth: { getUser } }, onPayload: payloads.onPayload,
    prepareAccountDeletion, metrics: fakeMetrics(), logger: fakeLogger() });
  await payloads.handlers.get('delete_account')({ confirmation: 'DELETE' }, respond);
  expect(prepareAccountDeletion).not.toHaveBeenCalled();
  expect(respond).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
  expect(socket.accountDeletionPending).toBe(false);
});

function sessionToken(age) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { session_id: 'session', exp: now + 600, iat: now, amr: [{ method: 'oauth', timestamp: now - age }] };
  return 'header.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.signature';
}

it.each([
  ['the OAuth window closes', 299, 1000],
  ['Auth misses its deadline', 10, 6001],
])('refuses a late success when %s', async (_, age, elapsed) => {
  vi.useFakeTimers();
  try {
    const payloads = capturePayloadHandlers();
    const prepareAccountDeletion = vi.fn();
    const respond = vi.fn();
    const socket = { userId: 'owner', connected: true, on: vi.fn(),
      handshake: { auth: { token: sessionToken(age) } } };
    let finish;
    const getUser = () => new Promise(resolve => { finish = resolve; });
    registerAccountHandlers({ socket, supabase: { auth: { getUser } }, onPayload: payloads.onPayload,
      prepareAccountDeletion, metrics: fakeMetrics(), logger: fakeLogger() });
    const request = payloads.handlers.get('delete_account')({ confirmation: 'DELETE' }, respond);
    await vi.advanceTimersByTimeAsync(elapsed);
    if (elapsed > 6000) expect(socket.accountDeletionPending).toBe(false);
    finish({ data: { user: { id: 'owner' } } });
    await request;
    expect(prepareAccountDeletion).not.toHaveBeenCalled();
    expect(respond).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ok: false }));
    expect(socket.accountDeletionPending).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
