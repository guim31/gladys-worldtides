// -----------------------------------------------------------------------------
// What the integration writes to `docker logs`: at info, only the lifecycle (the
// start, a configuration change, WorldTides lost and back, a user action),
// never one line per cycle; a failure that repeats is logged once, plus one
// line when it is over. Never the API key, never the coordinates.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_CONFIG,
  BREST,
  HOUSE,
  KEY,
  captureLogs,
  create,
  createWorld,
  tick,
} from './helpers/world.js';

const strip = (line) => line.text.replace(/^\[[^\]]+\] /, '');

test('the start is one info line', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.deepEqual(lines.map(strip), ['[INFO] [worldtides] Started: 1 place(s), datum CD, metres']);
});

test('normal days write nothing at info', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, level_above: '5' } });
  t.after(() => world.app.stop());
  await create(world, BREST);
  const lines = captureLogs(t, 'info');
  for (let i = 0; i < 2 * 24 * 12; i += 1) {
    await tick(world, 5);
  }
  assert.ok(world.api.tideRequests().length >= 3, 'the daily requests ran');
  assert.ok(world.fake.sceneEvents.length > 20, 'the triggers fired');
  assert.deepEqual(lines, []);
});

test('LOG_LEVEL=debug shows the cycles, never the key nor the coordinates', async (t) => {
  const lines = captureLogs(t, 'debug');
  const world = await createWorld({ config: { api_key: KEY } });
  t.after(() => world.app.stop());
  const [device] = world.fake.discoveredDevices;
  await world.fake.deviceCreated(device);
  await world.fake.action('check_key', {});
  world.api.down = 'network';
  await tick(world, 24 * 60);
  await tick(world, 60);
  assert.ok(lines.some((line) => /Refresh cycle: 1 place/.test(line.text)));
  assert.ok(lines.some((line) => /Place Maison: \d+ tides, 1 credit/.test(line.text)));
  const all = lines.map((line) => line.text).join('\n');
  assert.doesNotMatch(all, new RegExp(KEY));
  assert.doesNotMatch(all, /48\.39|4\.486/);
  assert.doesNotMatch(all, new RegExp(String(HOUSE.latitude).replace('.', '\\.')));
});

test('WorldTides down for hours: one warning, then one line at recovery', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, BREST);
  const lines = captureLogs(t, 'info');
  world.api.down = 'network';
  await tick(world, 24 * 60);
  for (let i = 0; i < 20; i += 1) {
    await tick(world, 30);
  }
  assert.deepEqual(
    lines.map((line) => [line.level, strip(line).replace(/^\[\w+\] /, '')]),
    [['warn', '[worldtides] WorldTides unreachable: www.worldtides.info: fetch failed']],
  );
  world.api.down = false;
  await tick(world, 30);
  assert.deepEqual(lines.slice(1).map(strip), ['[INFO] [worldtides] WorldTides answers again']);
});

test('a refused key is one warning, not one per cycle', async (t) => {
  const lines = captureLogs(t, 'info');
  const world = await createWorld({ config: { ...BASE_CONFIG, api_key: 'wrong-key' } });
  t.after(() => world.app.stop());
  await create(world, BREST);
  for (let i = 0; i < 6; i += 1) {
    await tick(world, 60);
  }
  const warnings = lines.filter((line) => line.level === 'warn');
  assert.deepEqual(warnings.map(strip), [
    '[WARN] [worldtides] WorldTides refuses the API key (Invalid API key)',
  ]);
  assert.doesNotMatch(lines.map((line) => line.text).join('\n'), /wrong-key/);
});

test('states refused at every cycle: one warning, then one line at recovery', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, BREST);
  const lines = captureLogs(t, 'info');
  const publish = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new Error('Gladys unreachable');
  });
  for (let i = 0; i < 3; i += 1) {
    await tick(world, 1);
  }
  assert.ok(publish.mock.callCount() >= 3);
  assert.deepEqual(
    lines.map((line) => [line.level, strip(line).replace(/^\[\w+\] /, '')]),
    [['warn', '[worldtides] Publishing the states failed: Gladys unreachable']],
  );
  publish.mock.restore();
  await tick(world, 1);
  assert.match(lines.at(-1).text, /\[INFO\].*Publishing the states works again/);
});

test('rate-limited for an hour: one warning, no flapping status', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const lines = captureLogs(t, 'info');
  const statuses = world.fake.connectionStatuses.length;
  world.api.down = 429;
  await create(world, BREST);
  for (let i = 0; i < 90; i += 1) {
    await tick(world, 1);
  }
  assert.equal(lines.length, 1, lines.map(strip).join('\n'));
  assert.match(lines[0].text, /too many requests, next try in 30 min/);
  assert.equal(world.fake.connectionStatuses.length, statuses);
  world.api.down = false;
  await tick(world, 30);
  assert.deepEqual(lines.slice(1).map(strip), [
    '[INFO] [worldtides] WorldTides accepts requests again',
  ]);
});
