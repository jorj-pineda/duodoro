// Local Socket.IO baseline only. No remote URL, credentials, Redis or database.
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');

const avatar = { skinColor: '#F1C27D', hairStyle: 'bob', hairColor: '#3B2314', eyeStyle: 'normal', outfitColor: '#4A6FA5' };
const host = '127.0.0.1';

// Keep the clients out of the server's CPU and memory measurements.
async function serve() {
  const { createRealtimeApp } = require('../app');
  const { createLogger, createMetrics } = require('../observability');
  const logger = createLogger({ sink: { log() {}, warn() {}, error() {} } });
  const metrics = createMetrics({ logger });
  const app = createRealtimeApp({ logger, metrics });
  const { port } = await app.start({ host, port: 0 });
  assert.equal(app.server.address().address, host);
  const cpu = process.cpuUsage();
  process.once('disconnect', () => app.stop('local-load'));
  process.send({ port });
  const [expectedRooms] = await once(process, 'message');
  // IPC can arrive before the WebSocket leaves. Wait for the actual close count.
  const deadline = performance.now() + 3000;
  while ((metrics.snapshot().counters.sessions_closed_total || 0) < expectedRooms && performance.now() < deadline) {
    await delay(10);
  }
  const { user, system } = process.cpuUsage(cpu);
  const { counters } = metrics.snapshot();
  process.send({
    serverCpuMs: Math.round((user + system) / 1000),
    peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    closed: counters.sessions_closed_total,
    rejoined: counters.session_reconnects_total,
  });
}

function receive(socket, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Timeout waiting for ' + event)), 5000);
    const success = value => finish(null, value);
    const failure = () => finish(new Error('Socket error waiting for ' + event));
    function finish(error, value) {
      clearTimeout(timer);
      socket.off(event, success).off('connect_error', failure).off('session_error', failure);
      if (error) reject(error);
      else resolve(value);
    }
    socket.once(event, success).once('connect_error', failure).once('session_error', failure);
  });
}

async function run(clients) {
  const child = fork(__filename, [], { env: { NODE_ENV: 'test' }, execArgv: [] });
  const sockets = [];
  const message = async () => (await once(child, 'message', { signal: AbortSignal.timeout(10000) }))[0];
  try {
    const { port } = await message();
    const start = performance.now();
    for (let i = 0; i < clients; i++) {
      // The local development server uses sub only to model distinct users.
      const token = 'local.' + Buffer.from(JSON.stringify({ sub: 'fixture-' + i })).toString('base64url') + '.';
      sockets.push(io('http://' + host + ':' + port, {
        transports: ['websocket'], autoConnect: false, reconnection: false, auth: { token },
      }));
    }
    await Promise.all(sockets.map(socket => {
      const ready = receive(socket, 'connect');
      socket.connect();
      return ready;
    }));
    const connectedMs = Math.round(performance.now() - start);
    const rooms = await Promise.all(Array.from({ length: clients / 2 }, async (_, i) => {
      const a = sockets[2 * i], b = sockets[2 * i + 1];
      const created = receive(a, 'sync_state');
      a.emit('create_session', { avatar, displayName: 'Host' });
      const { sessionId } = await created;
      const invite = await a.timeout(5000).emitWithAck('create_share_invite', { sessionId });
      assert.equal(invite.ok, true);
      const joined = receive(b, 'sync_state');
      b.emit('join_session', { shareToken: invite.token, avatar, displayName: 'Partner' });
      assert.equal((await joined).sessionId, sessionId);
      const phases = Promise.all([receive(a, 'phase_change'), receive(b, 'phase_change')]);
      a.emit('start_session', { sessionId, mode: 'pomodoro', focusDuration: 1500, breakDuration: 300 });
      const [first, second] = await phases;
      assert.equal(first.phase, 'focus');
      assert.equal(first.focusDuration, 1500);
      assert.equal(second.phase, 'focus');
      assert.ok(first.phaseStartTime > 0);
      assert.equal(first.phaseStartTime, second.phaseStartTime);
      return { a, b, sessionId, timestamp: first.phaseStartTime };
    }));
    assert.equal(new Set(rooms.map(room => room.sessionId)).size, rooms.length);
    const samples = [];
    for (let round = 0; round < 5; round++) {
      await delay(1000);
      await Promise.all(rooms.map(async ({ a, b, sessionId, timestamp }) => {
        if (round === 2) {
          const disconnected = receive(a, 'player_disconnected');
          b.disconnect();
          await disconnected;
          const connected = receive(b, 'connect');
          b.connect();
          await connected;
          const resumed = receive(b, 'sync_state');
          b.emit('join_session', { sessionId, avatar, displayName: 'Partner' });
          assert.equal((await resumed).phaseStartTime, timestamp);
        }
        await Promise.all([a, b].map(async socket => {
          const ready = receive(socket, 'sync_state');
          const sent = performance.now();
          socket.emit('request_sync');
          const state = await ready;
          samples.push(performance.now() - sent);
          assert.equal(state.sessionId, sessionId);
          assert.equal(state.phase, 'focus');
          assert.equal(state.phaseStartTime, timestamp);
          assert.equal(state.focusDuration, 1500);
          assert.equal(state.playerCount, 2);
        }));
      }));
    }
    for (const socket of sockets) socket.emit('leave_session');

    const result = message();
    child.send(rooms.length);
    const stats = await result;
    assert.equal(stats.closed, rooms.length, 'Room cleanup count mismatch');
    assert.equal(stats.rejoined, rooms.length, 'Reconnect count mismatch');
    samples.sort((a, b) => a - b);
    assert.equal(samples.length, clients * 5);
    const p95SyncMs = Number(samples[Math.ceil(samples.length * 0.95) - 1].toFixed(2));
    console.log(JSON.stringify({ clients, rooms: rooms.length, connectedMs, samples: samples.length, p95SyncMs, ...stats }));
  } finally {
    for (const socket of sockets) socket.close();
    child.kill();
  }
}

async function main() {
  if (process.send) return serve();
  for (const clients of [2, 20, 50]) await run(clients);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
