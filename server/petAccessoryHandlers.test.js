import { registerPhasePetHandlers } from './phasePetHandlers.js';
import { describe, expect, it, vi } from 'vitest';
import { registerPetAccessoryHandlers } from './petAccessoryHandlers.js';
import { registerRoomMembershipHandlers } from './roomMembershipHandlers.js';
import { createCompanionGrowth } from './companionGrowth.js';
import { addPlayer, buildSyncPayload, createSessionState } from './session.js';
import { parseCreateSession, parseJoinSession, parseSetPetAccessory } from './payloadParsers.js';
import { PET_ACCESSORIES, earnedPetAccessories } from '../shared/petAccessories.js';

const AVATAR = { skinColor: '#F1C27D', hairStyle: 'bob', hairColor: '#3B2314', eyeStyle: 'normal', outfitColor: '#4A6FA5' };
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';

function room({ aliceSeconds = 0, bobSeconds = 0 } = {}) {
  const session = createSessionState('forest', 'a');
  addPlayer(session, 'a', { avatar: AVATAR, userId: ALICE, pet: 'cat', petStage: 'young', focusSeconds: aliceSeconds });
  addPlayer(session, 'b', { avatar: AVATAR, userId: BOB, pet: 'dog', petStage: 'young', focusSeconds: bobSeconds });
  return session;
}

function handler(session, { socket = { id: 'a', userId: ALICE }, allow = vi.fn(() => true) } = {}) {
  const emitted = [];
  let onSet;
  registerPetAccessoryHandlers({
    socket,
    io: { to: (target) => ({ emit: (event, payload) => emitted.push({ target, event, payload }) }) },
    onPayload: (_socket, event, fn) => { expect(event).toBe('set_pet_accessory'); onSet = fn; },
    getSession: (id) => (id === session.id ? session : undefined),
    allow,
  });
  const send = (payload) => { const ack = vi.fn(); onSet({ sessionId: session.id, ...payload }, ack); return ack.mock.calls[0][0]; };
  return { emitted, send, socket, allow };
}

describe('accessory milestones', () => {
  it('unlocks the sprout at 25 minutes, the bow at 3 hours and the crown at 15 hours of saved focus', () => {
    expect(PET_ACCESSORIES.map(({ id, unlockSeconds }) => [id, unlockSeconds])).toEqual([['sprout', 1500], ['bow', 10800], ['crown', 54000]]);
    expect(earnedPetAccessories(1499)).toEqual([]);
    expect(earnedPetAccessories(1500)).toEqual(['sprout']);
    expect(earnedPetAccessories(10799)).toEqual(['sprout']);
    expect(earnedPetAccessories(10800)).toEqual(['sprout', 'bow']);
    expect(earnedPetAccessories(54000)).toEqual(['sprout', 'bow', 'crown']);
    for (const unknown of [null, undefined, NaN, -1]) expect(earnedPetAccessories(unknown)).toBeNull();
  });
});

it('keeps an earned choice private until a pet is present and restores it after removal', () => {
  const session = room();
  addPlayer(session, 'a', { avatar: AVATAR, userId: ALICE, pet: null, focusSeconds: 1500, petAccessory: 'sprout' });
  const visible = () => buildSyncPayload(session, 'b').players.a.petAccessory;
  expect(visible()).toBeNull();
  const handlers = new Map();
  const emit = vi.fn();
  registerPhasePetHandlers({
    socket: { id: 'a' }, io: { to: () => ({ emit }) },
    onPayload: (_, event, fn) => handlers.set(event, fn), getSession: () => session,
  });
  for (const pet of ['cat', null, 'dog']) {
    handlers.get('set_pet')({ sessionId: session.id, pet });
    const petAccessory = pet ? 'sprout' : null;
    expect(visible()).toBe(petAccessory);
    expect(emit).toHaveBeenLastCalledWith('pet_accessory_changed', { sessionId: session.id, playerId: 'a', petAccessory });
  }
});

describe('set_pet_accessory', () => {
  it('equips an earned accessory, tells the room only what is worn, and takes it off again', () => {
    const session = room({ aliceSeconds: 10800 });
    const { send, emitted } = handler(session);
    expect(send({ accessory: 'bow' })).toEqual({ ok: true, accessory: 'bow' });
    expect(emitted).toEqual([{ target: session.id, event: 'pet_accessory_changed', payload: { sessionId: session.id, playerId: 'a', petAccessory: 'bow' } }]);
    const partnerView = buildSyncPayload(session, 'b');
    expect(partnerView.players.a.petAccessory).toBe('bow');
    expect(partnerView.players.a).not.toHaveProperty('petAccessoryChoice');
    expect(partnerView.players.a).not.toHaveProperty('focusSeconds');
    expect(send({ accessory: 'bow' })).toEqual({ ok: true, accessory: 'bow' });
    expect(emitted).toHaveLength(1);
    expect(send({ accessory: null })).toEqual({ ok: true, accessory: null });
    expect(emitted.at(-1).payload.petAccessory).toBeNull();
  });

  it('refuses accessories the saved total has not earned or could not read', () => {
    const session = room({ aliceSeconds: 10799 });
    const { send, emitted } = handler(session);
    expect(send({ accessory: 'bow' })).toMatchObject({ ok: false });
    session.players.a.focusSeconds = null;
    expect(send({ accessory: 'sprout' })).toMatchObject({ ok: false });
    expect(session.players.a.petAccessory).toBeNull();
    expect(emitted).toEqual([]);
  });

  it('rejects malformed choices, forged seats, other rooms and bursts without changing anything', () => {
    const session = room({ aliceSeconds: 54000 });
    const { send, socket, allow, emitted } = handler(session);
    for (const accessory of [undefined, 'hat', 3, { id: 'crown' }]) expect(send({ accessory }).ok).toBe(false);
    expect(send({ accessory: 'crown', sessionId: 'elsewhere' }).ok).toBe(false);
    socket.userId = BOB; expect(send({ accessory: 'crown' }).ok).toBe(false);
    socket.userId = null; expect(send({ accessory: 'crown' }).ok).toBe(false);
    socket.userId = ALICE; allow.mockReturnValue(false); expect(send({ accessory: 'crown' }).ok).toBe(false);
    expect(session.players.a.petAccessory).toBeNull();
    expect(emitted).toEqual([]);
  });
});

describe('accessories through joins, snapshots and saves', () => {
  it('parses membership choices leniently so older and newer clients can still join', () => {
    const base = { avatar: AVATAR, displayName: 'Ana' };
    expect(parseCreateSession({ ...base, petAccessory: 'crown' }).value.petAccessory).toBe('crown');
    expect(parseCreateSession(base).value.petAccessory).toBeNull();
    expect(parseJoinSession({ ...base, sessionId: 'room', petAccessory: 'top-hat' }).value.petAccessory).toBeNull();
    expect(parseSetPetAccessory({ sessionId: 'room', accessory: null })).toEqual({ ok: true, value: { sessionId: 'room', accessory: null } });
  });

  it('credits past focus on join, keeps the choice private and announces only the worn accessory', async () => {
    const session = room({ aliceSeconds: 0 });
    delete session.players.b;
    const roomEmissions = [];
    const handlers = new Map();
    const socket = { id: 'b', userId: BOB, join: vi.fn(), emit: vi.fn(), to: () => ({ emit: (event, payload) => roomEmissions.push({ event, payload }) }) };
    registerRoomMembershipHandlers({
      socket, io: { sockets: { sockets: new Map() }, to: () => ({ emit: vi.fn() }) },
      onPayload: (_s, event, fn) => handlers.set(event, fn), sessions: { [session.id]: session }, socketToSession: {},
      getSession: (id) => (id === session.id ? session : undefined), leaveSession: vi.fn(), canJoinSession: vi.fn().mockResolvedValue(true),
      cancelPendingDisconnect: vi.fn(), totalFocusSeconds: vi.fn().mockResolvedValue(54000), setPresence: vi.fn(),
      createSessionRateLimit: () => true, shareInviteRateLimit: () => true, joinSessionRateLimit: () => true,
      metrics: { increment: vi.fn() }, logger: { info: vi.fn(), warn: vi.fn() },
    });
    await handlers.get('join_session')({ sessionId: session.id, avatar: AVATAR, displayName: 'Bo', pet: 'dog', petAccessory: 'crown' });
    expect(roomEmissions.find((e) => e.event === 'player_joined').payload.petAccessory).toBe('crown');
    const ownView = socket.emit.mock.calls.find(([event]) => event === 'sync_state')[1];
    expect(ownView.players.b.petAccessory).toBe('crown');
    expect(JSON.stringify(buildSyncPayload(session, 'a'))).not.toContain('54000');
  });

  it('never credits an unread total, and wears the saved choice once a later read succeeds', async () => {
    const session = createSessionState('forest', 'a');
    addPlayer(session, 'a', { avatar: AVATAR, userId: ALICE, pet: 'rabbit', petStage: 'grown', focusSeconds: null, petAccessory: 'sprout' });
    expect(buildSyncPayload(session, 'a').players.a.petAccessory).toBeNull();
    const emitted = [];
    const reads = [null, 1500];
    const growth = createCompanionGrowth({
      sessions: { [session.id]: session },
      io: { to: (target) => ({ emit: (event, payload) => emitted.push({ target, event, payload }) }) },
      totalFocusSeconds: vi.fn(async () => reads.shift()),
    });
    await growth.refresh([ALICE]);
    expect(session.players.a.petAccessory).toBeNull();
    expect(emitted.some((e) => e.event === 'pet_accessory_changed')).toBe(false);
    await growth.refresh([ALICE]);
    expect(emitted).toContainEqual({ target: session.id, event: 'pet_accessory_changed', payload: { sessionId: session.id, playerId: 'a', petAccessory: 'sprout' } });
  });

  it('keeps a veteran accessory when a reconnect read fails', async () => {
    const session = room({ aliceSeconds: 54000 });
    const { send } = handler(session);
    send({ accessory: 'crown' });
    const growth = createCompanionGrowth({ sessions: { [session.id]: session }, io: { to: () => ({ emit: vi.fn() }) }, totalFocusSeconds: vi.fn(async () => null) });
    await growth.refresh([ALICE]);
    expect(session.players.a.petAccessory).toBe('crown');
  });
});
