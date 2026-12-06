// -----------------------------------------------------------------------------
// The monitor against the fake WorldTides and the SDK's fake Gladys: credits
// spent, states, failures of the service, scene triggers and actions.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRIGGERS } from '../src/monitor.js';
import { levelAt } from '../src/tides.js';
import {
  BASE_CONFIG,
  BREST,
  DAKAR,
  HOUSE,
  INLAND,
  KEY,
  START,
  create,
  createApi,
  createWorld,
  discovered,
  featureId,
  fixture,
  placeLine,
  tick,
} from './helpers/world.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const BREST_TIDES = fixture('brest-extremes.json').map((tide) => ({
  at: tide.dt * 1000,
  height: tide.height,
  type: tide.type === 'High' ? 'H' : 'L',
}));

test('a discovered place costs nothing: WorldTides is asked only once the device exists', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 1);
  for (let i = 0; i < 60; i += 1) {
    await tick(world, 10);
  }
  assert.equal(world.api.tideRequests().length, 0);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  await create(world, BREST);
  const [request] = world.api.tideRequests();
  assert.equal(world.api.tideRequests().length, 1);
  assert.ok(request.searchParams.has('extremes'));
  assert.ok(!request.searchParams.has('heights'), 'heights would cost a second credit');
  assert.equal(request.searchParams.get('length'), String(7 * 24 * 3600));
  assert.equal(request.searchParams.get('datum'), 'CD');
  assert.equal(Number(request.searchParams.get('start')), (world.clock.now() - 15 * HOUR) / 1000);
});

test('the states of a created place: level, trend, next tides, countdowns, range', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const now = world.clock.now();
  const nextHigh = BREST_TIDES.find((tide) => tide.at > now && tide.type === 'H');
  const nextLow = BREST_TIDES.find((tide) => tide.at > now && tide.type === 'L');
  const next = BREST_TIDES.find((tide) => tide.at > now);
  const state = (key) => world.fake.lastState(featureId(device, key));
  assert.equal(state('level'), Math.round(levelAt(BREST_TIDES, now) * 100) / 100);
  assert.equal(state('trend'), next.type === 'H' ? 'Montante' : 'Descendante');
  assert.match(String(state('next_tide')), next.type === 'H' ? /^Pleine mer à / : /^Basse mer à /);
  assert.equal(state('next_high_in'), Math.round((nextHigh.at - now) / MINUTE));
  assert.equal(state('next_high_height'), Math.round(nextHigh.height * 100) / 100);
  assert.equal(state('next_low_in'), Math.round((nextLow.at - now) / MINUTE));
  assert.equal(state('next_low_height'), Math.round(nextLow.height * 100) / 100);
  const highIndex = BREST_TIDES.indexOf(nextHigh);
  assert.equal(
    state('tide_range'),
    Math.round((nextHigh.height - BREST_TIDES[highIndex - 1].height) * 100) / 100,
  );
  assert.ok(world.fake.widgetRefreshes.includes('next_tides'));
});

test('the level is exact at a high tide and moves every minute', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const nextHigh = BREST_TIDES.find((tide) => tide.at > world.clock.now() && tide.type === 'H');
  await tick(world, (nextHigh.at - world.clock.now()) / MINUTE);
  assert.equal(
    world.fake.lastState(featureId(device, 'level')),
    Math.round(nextHigh.height * 100) / 100,
  );
  assert.equal(world.fake.lastState(featureId(device, 'trend')), 'Descendante');
  await tick(world, 1);
  assert.equal(world.fake.lastState(featureId(device, 'next_low_in')) > 0, true);
});

test('one request per place per day, nothing more after a restart', async (t) => {
  const world = await createWorld();
  await create(world, BREST);
  for (let i = 0; i < 3 * 24 * 6; i += 1) {
    await tick(world, 10);
  }
  assert.equal(world.api.tideRequests().length, 4, 'the first one, then one a day');
  await world.app.stop();
  const again = await createWorld({
    api: world.api,
    clock: world.clock,
    dataDir: world.dataDir,
    devices: [discovered(world, BREST.id)],
  });
  t.after(() => again.app.stop());
  await tick(again, 1);
  assert.equal(world.api.tideRequests().length, 4, 'the predictions of /data are used');
  assert.ok(again.fake.lastState(featureId(discovered(world, BREST.id), 'level')) > 0);
});

test('every 4 days: a request covers 7 days, a quarter of the credits', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, refresh_days: '4' } });
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  for (let i = 0; i < 8 * 24 * 6; i += 1) {
    await tick(world, 10);
    assert.notEqual(world.fake.lastState(featureId(device, 'next_high_in')), undefined);
  }
  assert.equal(world.api.tideRequests().length, 3);
});

test('a change of datum asks again at once, and the heights follow', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const before = world.fake.lastState(featureId(device, 'next_high_height'));
  await world.fake.configUpdated({ ...BASE_CONFIG, datum: 'MSL' });
  assert.equal(world.api.tideRequests().length, 2);
  assert.equal(world.api.tideRequests()[1].searchParams.get('datum'), 'MSL');
  const after = world.fake.lastState(featureId(device, 'next_high_height'));
  assert.equal(Math.round((before - after) * 100) / 100, 4.3);
});

test('a datum the place does not have: heights above the datum WorldTides used', async (t) => {
  const world = await createWorld({ config: { api_key: KEY, locations: placeLine(DAKAR) } });
  t.after(() => world.app.stop());
  await create(world, DAKAR);
  assert.equal(world.monitor.view(DAKAR.id).datum, 'MSL');
  const ack = await world.fake.widgetGet('next_tides', { settings: {}, language: 'en' });
  assert.equal(ack.data.content.components[1].text, 'WorldTides · heights above MSL');
});

test('no key: nothing is asked, the status says so', async (t) => {
  const world = await createWorld({ config: { locations: placeLine(BREST) } });
  t.after(() => world.app.stop());
  await create(world, BREST);
  await tick(world, 60);
  assert.equal(world.api.requests.length, 0);
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /clé d’API WorldTides/);
});

test('a refused key: checked for free, then nothing more until it changes', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, api_key: 'wrong' } });
  t.after(() => world.app.stop());
  assert.equal(world.api.requests.length, 1, 'the free account check');
  assert.equal(world.api.requests[0].pathname, '/api/account/v1');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /refuses the API key/);
  assert.equal(typeof world.fake.connectionStatus.message.de, 'string');
  await create(world, BREST);
  for (let i = 0; i < 24; i += 1) {
    await tick(world, 60);
  }
  assert.equal(world.api.tideRequests().length, 0);
  await world.fake.configUpdated(BASE_CONFIG);
  assert.equal(world.api.tideRequests().length, 1);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a key refused by the tide endpoint stops the requests too', async (t) => {
  const api = createApi();
  const world = await createWorld({ api });
  t.after(() => world.app.stop());
  api.key = 'revoked';
  await create(world, BREST);
  for (let i = 0; i < 48; i += 1) {
    await tick(world, 30);
  }
  assert.equal(api.tideRequests().length, 1);
  assert.match(world.fake.connectionStatus.message.fr, /refuse la clé/);
});

test('HTTP 429: waits for Retry-After, then asks again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.api.down = 429;
  await create(world, BREST);
  assert.equal(world.api.tideRequests().length, 1);
  world.api.down = false;
  for (let i = 0; i < 29; i += 1) {
    await tick(world, 1);
  }
  assert.equal(world.api.tideRequests().length, 1, 'nothing before 30 min');
  await tick(world, 1);
  assert.equal(world.api.tideRequests().length, 2);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('no credits left: the status says so, asked again every 6 hours', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.api.down = 'credits';
  await create(world, BREST);
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /no credits left/);
  for (let i = 0; i < 6 * 6 - 1; i += 1) {
    await tick(world, 10);
  }
  assert.equal(world.api.tideRequests().length, 1);
  world.api.down = false;
  await tick(world, 10);
  assert.equal(world.api.tideRequests().length, 2);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('WorldTides down: retried every 30 minutes, the countdowns keep running', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  // A day later the daily request fails.
  world.api.down = 'network';
  await tick(world, 24 * 60);
  assert.equal(world.api.tideRequests().length, 2);
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /WorldTides ne répond pas/);
  const countdown = world.fake.lastState(featureId(device, 'next_low_in'));
  await tick(world, 10);
  assert.notEqual(world.fake.lastState(featureId(device, 'next_low_in')), countdown);
  assert.equal(world.api.tideRequests().length, 2);
  world.api.down = 503;
  await tick(world, 20);
  assert.equal(world.api.tideRequests().length, 3);
  world.api.down = false;
  await tick(world, 30);
  assert.equal(world.api.tideRequests().length, 4);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a point without tide: asked again the next day only', async (t) => {
  const world = await createWorld({ config: { api_key: KEY, locations: placeLine(INLAND) } });
  t.after(() => world.app.stop());
  const device = await create(world, INLAND);
  for (let i = 0; i < 23; i += 1) {
    await tick(world, 60);
  }
  assert.equal(world.api.tideRequests().length, 1);
  assert.equal(world.fake.lastState(featureId(device, 'level')), undefined);
  await tick(world, 60);
  assert.equal(world.api.tideRequests().length, 2);
});

test('no place configured: the house of Gladys', async (t) => {
  const world = await createWorld({ config: { api_key: KEY } });
  t.after(() => world.app.stop());
  const [device] = world.fake.discoveredDevices;
  assert.equal(device.name, 'Marée Maison');
  assert.ok(device.external_id.endsWith(':place:48.390_-4.486'));
});

test('no place and no house location: a status, not a failure', async (t) => {
  const world = await createWorld({ config: { api_key: KEY }, houses: [] });
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 0);
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.match(world.fake.connectionStatus.message.en, /No place/);
});

test('an unreadable place is named in the status, the others are followed', async (t) => {
  const world = await createWorld({
    config: { api_key: KEY, locations: `${placeLine(BREST)}\nSomewhere near the sea` },
  });
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.match(world.fake.connectionStatus.message.fr, /Lieu illisible : Somewhere near the sea/);
});

test('feet: the states follow the unit of the feature as created', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const metric = await create(world, BREST);
  await world.fake.configUpdated({ ...BASE_CONFIG, units: 'imperial' });
  const height = world.fake.lastState(featureId(metric, 'next_high_height'));
  assert.ok(height < 10, `${height} is still in metres`);
  const feet = discovered(world, BREST.id);
  assert.equal(feet.features[0].unit, 'feet');
  await world.fake.deviceUpdated(feet);
  await tick(world, 1);
  assert.ok(world.fake.lastState(featureId(feet, 'next_high_height')) > 10);
});

test('onDeviceCreated publishes every state again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const count = world.fake.states.length;
  await world.fake.deviceCreated(device);
  assert.equal(world.fake.states.length - count, 8);
});

test('the container refreshes the states with its own timer, without onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = await createWorld({ timers: true });
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const poll = t.mock.method(world.monitor, 'poll');
  const before = world.fake.lastState(featureId(device, 'next_high_in'));
  world.clock.advance(5 * MINUTE);
  t.mock.timers.tick(MINUTE);
  await world.monitor.cycling;
  assert.equal(world.fake.lastState(featureId(device, 'next_high_in')), before - 5);
  assert.equal(poll.mock.callCount(), 0);
});

// --- Scene triggers -------------------------------------------------------------------

test('tide_upcoming fires at the time of each tide and before it', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  for (let i = 0; i < 24 * 60; i += 1) {
    await tick(world, 1);
  }
  const events = world.fake.sceneEvents.filter((event) => event.key === TRIGGERS.TIDE_UPCOMING);
  const tides = BREST_TIDES.filter((tide) => tide.at > START && tide.at <= world.clock.now());
  const atTime = events.filter((event) => event.data.minutes_before === '0');
  assert.equal(atTime.length, tides.length);
  assert.deepEqual(
    atTime.map((event) => event.data.tide_datetime),
    tides.map((tide) => new Date(tide.at).toISOString()),
  );
  const first = atTime[0];
  assert.equal(first.data.location, device.external_id);
  assert.equal(first.data.location_name, 'Marée Brest');
  assert.equal(first.data.unit, 'm');
  assert.match(first.data.summary, /maintenant à Brest/);
  assert.ok(events.some((event) => event.data.minutes_before === '360'));
});

test('level_above and level_below fire when the predicted level crosses the thresholds', async (t) => {
  const world = await createWorld({
    config: { ...BASE_CONFIG, level_above: 'Brest=6,33', level_below: '2.1', language: 'en' },
  });
  t.after(() => world.app.stop());
  await create(world, BREST);
  const levels = [];
  for (let i = 0; i < 24 * 60; i += 1) {
    await tick(world, 1);
    levels.push(levelAt(BREST_TIDES, world.clock.now()));
  }
  const above = world.fake.sceneEvents.filter(
    (event) => event.key === TRIGGERS.LEVEL_ABOVE && event.data.minutes_before === '0',
  );
  const below = world.fake.sceneEvents.filter(
    (event) => event.key === TRIGGERS.LEVEL_BELOW && event.data.minutes_before === '0',
  );
  const crossed = (test) => levels.filter((level, i) => i > 0 && test(levels[i - 1], level)).length;
  assert.equal(
    above.length,
    crossed((a, b) => a < 6.33 && b >= 6.33),
  );
  assert.equal(
    below.length,
    crossed((a, b) => a > 2.1 && b <= 2.1),
  );
  assert.ok(above.length > 0 && below.length > 0, 'the fixture crosses both');
  for (const event of above) {
    const at = Date.parse(event.data.crossing_datetime);
    assert.ok(Math.abs(levelAt(BREST_TIDES, at) - 6.33) < 0.001);
    assert.equal(event.data.threshold, 6.33);
    assert.match(event.data.summary, /^The water reaches 6\.33 m now at Brest$/);
  }
  assert.ok(
    world.fake.sceneEvents.some(
      (event) => event.key === TRIGGERS.LEVEL_BELOW && event.data.minutes_before === '60',
    ),
  );
});

test('a stopped container fires no stale events when it comes back', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await create(world, BREST);
  await tick(world, 1);
  const count = world.fake.sceneEvents.length;
  await tick(world, 6 * 60);
  assert.equal(world.fake.sceneEvents.length, count);
});

// --- Scene action ------------------------------------------------------------------------

test('get_next_tide gives the next tide, and fails in red for an unknown place', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  const now = world.clock.now();
  const nextLow = BREST_TIDES.find((tide) => tide.at > now && tide.type === 'L');
  const ack = await world.fake.sceneAction('get_next_tide', {
    location: device.external_id,
    tide: 'low',
  });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.tide, 'low');
  assert.equal(ack.data.outputs.tide_datetime, new Date(nextLow.at).toISOString());
  assert.equal(ack.data.outputs.minutes, Math.round((nextLow.at - now) / MINUTE));
  assert.match(ack.data.outputs.summary, /^Basse mer à \d\d:\d\d \(\d,\d\d m\)$/);
  const failed = await world.fake.sceneAction('get_next_tide', {
    location: world.gladys.externalIds('place', '1.000_1.000').device,
  });
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /n'est pas suivi/);
});

test('get_next_tide before any prediction fails in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.api.down = 'network';
  const device = await create(world, BREST);
  const ack = await world.fake.sceneAction('get_next_tide', { location: device.external_id });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /No tide prediction known yet for Brest/);
});

// --- Check the key ---------------------------------------------------------------------------

test('check_key gives the credits left, for free', async (t) => {
  const api = createApi();
  const world = await createWorld({ api });
  t.after(() => world.app.stop());
  await create(world, BREST);
  world.clock.advance(2 * HOUR);
  const ack = await world.fake.action('check_key', {});
  assert.equal(ack.success, true);
  assert.match(
    ack.data.message.fr,
    /^Clé valide : 1\s499 crédits restants\. Vos 1 lieu\(x\) en utilisent environ 31 par mois\. Crédits de la formule valables jusqu’au 2026-12-01\.$/u,
  );
  assert.match(ack.data.message.en, /1,499 credits left/);
  assert.equal(api.tideRequests().length, 1);
});

test('check_key within the hour: the last answer, else a red message', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  // The start checked the key a moment ago: the answer of that check.
  const cached = await world.fake.action('check_key', {});
  assert.equal(cached.success, true);
  world.monitor.data.account = null;
  const refused = await world.fake.action('check_key', {});
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /une vérification par heure : réessayez dans 60 min/);
});

test('check_key fails in red without a key, with a refused key, or WorldTides down', async (t) => {
  const none = await createWorld({ config: { locations: placeLine(BREST) } });
  t.after(() => none.app.stop());
  const noKey = await none.fake.action('check_key', {});
  assert.equal(noKey.success, false);
  assert.match(noKey.error.de, /Gib zuerst deinen WorldTides-API-Schlüssel/);

  const wrong = await createWorld({ config: { ...BASE_CONFIG, api_key: 'wrong' } });
  t.after(() => wrong.app.stop());
  const refused = await wrong.fake.action('check_key', {});
  assert.equal(refused.success, false);
  assert.match(refused.error.es, /rechaza esta clave/);

  const down = await createWorld();
  t.after(() => down.app.stop());
  down.api.down = 'network';
  down.monitor.data.account = null;
  const unreachable = await down.fake.action('check_key', {});
  assert.equal(unreachable.success, false);
  assert.match(unreachable.error.fr, /WorldTides ne répond pas/);
});

test('an account without credits sets the status at once', async (t) => {
  const api = createApi();
  api.credits = 0;
  const world = await createWorld({ api });
  t.after(() => world.app.stop());
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /no credits left/);
});

test('the device parameters carry the coordinates and the datum', async (t) => {
  const world = await createWorld({ config: { api_key: KEY } });
  t.after(() => world.app.stop());
  const [device] = world.fake.discoveredDevices;
  assert.deepEqual(
    device.params.map((param) => param.name),
    ['LATITUDE', 'LONGITUDE', 'DATUM'],
  );
  assert.equal(device.params[0].value, String(HOUSE.latitude));
});

// --- Review guards ---------------------------------------------------------------------------

test('an answer shorter than expected is not asked again every minute', async (t) => {
  const api = createApi();
  const v3 = api.v3.bind(api);
  // Only 20 hours of tides in each answer.
  api.v3 = (url) => {
    const answer = v3(url);
    const end = Number(url.searchParams.get('start')) + 35 * 3600;
    answer.body.extremes = answer.body.extremes.filter((tide) => tide.dt <= end);
    return answer;
  };
  const world = await createWorld({ api });
  t.after(() => world.app.stop());
  await create(world, BREST);
  for (let i = 0; i < 12 * 60; i += 1) {
    await tick(world, 1);
  }
  assert.equal(api.tideRequests().length, 3, 'one every 6 hours, not every minute');
});

test('a datum changed during a request does not label the heights', async (t) => {
  const api = createApi();
  const world = await createWorld({ api });
  t.after(() => world.app.stop());
  const fetch = world.monitor.api.fetch;
  let changed = false;
  world.monitor.api.fetch = async (input) => {
    if (!changed && new URL(input).pathname === '/api/v3') {
      changed = true;
      await world.monitor.applyConfig(
        (await import('../src/config.js')).normalizeConfig({ ...BASE_CONFIG, datum: 'MSL' }),
      );
    }
    return fetch(input);
  };
  await create(world, BREST);
  assert.equal(world.monitor.data.places[BREST.id].requestDatum, 'CD');
  await tick(world, 1);
  assert.equal(api.tideRequests().length, 2, 'asked again in MSL');
  assert.equal(world.monitor.data.places[BREST.id].requestDatum, 'MSL');
});

test('the status is sent again after Gladys restarts', async (t) => {
  const world = await createWorld({ config: { ...BASE_CONFIG, api_key: 'wrong' } });
  t.after(() => world.app.stop());
  const count = world.fake.connectionStatuses.length;
  await world.monitor.resync(world.monitor.config);
  assert.equal(world.fake.connectionStatuses.length, count + 1);
  assert.equal(world.fake.connectionStatus.connected, false);
});

test('devices Gladys could not give are read again by the next cycles', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const original = world.gladys.getDevices.bind(world.gladys);
  let fail = true;
  world.gladys.getDevices = async () => {
    if (fail) {
      throw new Error('Gladys busy');
    }
    return original();
  };
  const device = await create(world, BREST);
  assert.equal(world.fake.lastState(featureId(device, 'level')), undefined);
  fail = false;
  await tick(world, 1);
  assert.notEqual(world.fake.lastState(featureId(device, 'level')), undefined);
});
