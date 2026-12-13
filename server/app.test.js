import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRealtimeApp } from './app.js';
import { createLogger } from './observability.js';

const runningApps = new Set();

function quietLogger() {
  return createLogger({
    sink: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
}

afterEach(async () => {
  await Promise.all([...runningApps].map((realtime) => realtime.stop('test')));
  runningApps.clear();
});

describe('realtime app factory', () => {
  it('does not bind a port until start is called', () => {
    const realtime = createRealtimeApp({ logger: quietLogger() });
    runningApps.add(realtime);

    expect(realtime.server.listening).toBe(false);
    expect(realtime.server.address()).toBeNull();
  });

  it('serves probes on an ephemeral port and tears down explicitly', async () => {
    const realtime = createRealtimeApp({ logger: quietLogger() });
    runningApps.add(realtime);

    const address = await realtime.start(0);
    const baseUrl = `http://127.0.0.1:${address.port}`;

    await expect(fetch(`${baseUrl}/health`).then((response) => response.json()))
      .resolves.toEqual({ ok: true });
    await expect(fetch(`${baseUrl}/ready`).then(async (response) => ({
      status: response.status,
      body: await response.json(),
    }))).resolves.toEqual({
      status: 200,
      body: {
        ok: true,
        mode: 'development',
        dependencies: { database: 'disabled' },
      },
    });

    await realtime.stop('test');
    expect(realtime.server.listening).toBe(false);
  });
});

it('reports capacity pressure once and clears it after a quiet interval', async () => {
  const logger = quietLogger();
  const warn = vi.spyOn(logger, 'warn');
  const info = vi.spyOn(logger, 'info');
  const realtime = createRealtimeApp({ logger, abuseOptions: { limits: { transports: 1 } } });
  runningApps.add(realtime);
  const { port } = await realtime.start(0);
  const url = `http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling`;
  expect((await fetch(url)).ok).toBe(true);
  expect((await fetch(url)).status).toBe(403);
  realtime.reportRuntimeSnapshot();
  realtime.reportRuntimeSnapshot();
  expect(warn).toHaveBeenCalledExactlyOnceWith('traffic_pressure', {
    attempts: 2, rejected: 1, peak: 1, limit: 1,
  });
  expect(info).toHaveBeenCalledWith('runtime_snapshot', expect.objectContaining({
    metrics: expect.objectContaining({ gauges: expect.objectContaining({
      transport_peak: 1, transport_limit: 1, handshake_rejections: 1,
    }) }),
  }));
  realtime.io.engine.close();
  realtime.reportRuntimeSnapshot();
  realtime.reportRuntimeSnapshot();
  expect(info).toHaveBeenCalledWith('traffic_recovered');
});
