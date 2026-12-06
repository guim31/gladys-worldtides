// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake WorldTides faithful to
// its documentation (https://www.worldtides.info/apidocs), a manual clock, a
// temporary /data, and the integration wired on top through registerHandlers.
// Nothing touches the network.
//
// Fixtures (test/fixtures/worldtides):
//   - errors.json: the answers of the real service to an invalid key, recorded
//     on 2026-12-06 (v3: HTTP 400 "API key is invalid"; account: HTTP 403
//     "Invalid API key");
//   - account.json: the sample answer of the account endpoint of the docs;
//   - brest-extremes.json, dakar-extremes.json: 40 days of high and low tides
//     from 2026-12-01, computed from a harmonic model (no key was available to
//     record real ones), in the v3 format `{ dt, date, height, type }`.
// -----------------------------------------------------------------------------

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';

process.env.LOG_LEVEL ??= 'silent';
process.env.TZ = 'Europe/Paris';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/worldtides/${name}`, import.meta.url), 'utf8'));

export const START = Date.parse('2026-12-06T09:30:00Z');
export const KEY = 'test-key-0123456789';

export const BREST = { name: 'Brest', lat: 48.383, lon: -4.495, id: '48.383_-4.495' };
export const DAKAR = { name: 'Dakar', lat: 14.67, lon: -17.43, id: '14.670_-17.430' };
// A point in the middle of France: WorldTides has no tide there.
export const INLAND = { name: 'Bourges', lat: 47.08, lon: 2.4, id: '47.080_2.400' };
export const placeLine = (place) => `${place.name}: ${place.lat}, ${place.lon}`;

// A house in Brest (public coordinates of the town hall).
export const HOUSE = {
  id: 'house-1',
  name: 'Maison',
  selector: 'maison',
  latitude: 48.3904,
  longitude: -4.4861,
};

const COPYRIGHT =
  'Tidal data retrieved from www.worldtides.info. Copyright (c) 2014-2026 Brainware LLC. Licensed for use of individual spatial coordinates on behalf of/by an end-user. NO GUARANTEES ARE MADE ABOUT THE CORRECTNESS OF THIS DATA. You may not use it if anyone or anything could come to harm as a result of using it (e.g. for navigational purposes).';

// Datums each fake point knows, and their offset from the model (metres).
const POINTS = [
  {
    lat: 48.383,
    lon: -4.495,
    station: 'Brest',
    extremes: fixture('brest-extremes.json'),
    datums: { CD: 0, LAT: 0.05, MLLW: -0.8, MLW: -1.4, MSL: -4.3 },
  },
  {
    // No chart datum here: WorldTides answers with MSL instead.
    lat: 14.67,
    lon: -17.43,
    station: null,
    extremes: fixture('dakar-extremes.json'),
    datums: { LAT: 0.1, MSL: -1.0 },
  },
];

const errors = fixture('errors.json');
const json = (status, body, headers = {}) => ({ status, body, headers });

/**
 * Fake WorldTides. `api.down`: 'network' (connection refused), a status (503),
 * 429 (Retry-After 1800 s), 'credits' (no credits left) or false.
 */
export function createApi() {
  const api = {
    down: false,
    key: KEY,
    credits: 1500,
    requests: [],
    lastAccountAt: null,

    v3(url) {
      const params = url.searchParams;
      if (params.get('key') !== api.key) {
        return json(errors.v3InvalidKey.httpStatus, errors.v3InvalidKey.body);
      }
      if (api.down === 'credits' || api.credits <= 0) {
        return json(400, { status: 400, error: 'Not enough credits' });
      }
      const lat = Number(params.get('lat'));
      const lon = Number(params.get('lon'));
      if (!params.has('extremes') || !Number.isFinite(lat) || Math.abs(lat) > 90) {
        return json(400, { status: 400, error: 'Invalid request' });
      }
      const start = Number(params.get('start'));
      const length = Number(params.get('length'));
      const callCount = Math.ceil(length / (7 * 86400));
      api.credits -= callCount;
      const point = POINTS.find((p) => Math.abs(p.lat - lat) < 0.2 && Math.abs(p.lon - lon) < 0.2);
      const requested = params.get('datum') ?? 'MSL';
      const base = {
        status: 200,
        callCount,
        copyright: COPYRIGHT,
        requestLat: lat,
        requestLon: lon,
        responseLat: lat,
        responseLon: lon,
        atlas: 'TPXO',
        requestDatum: requested,
      };
      if (!point) {
        return json(200, { ...base, responseDatum: requested, extremes: [] });
      }
      const datum = point.datums[requested] === undefined ? 'MSL' : requested;
      const offset = point.datums[datum];
      return json(200, {
        ...base,
        responseLat: point.lat,
        responseLon: point.lon,
        ...(point.station ? { station: point.station } : {}),
        responseDatum: datum,
        extremes: point.extremes
          .filter((tide) => tide.dt >= start && tide.dt <= start + length)
          .map((tide) => ({ ...tide, height: Math.round((tide.height + offset) * 1000) / 1000 })),
      });
    },

    account(url, now) {
      if (url.searchParams.get('key') !== api.key) {
        return json(errors.accountInvalidKey.httpStatus, errors.accountInvalidKey.body);
      }
      // One successful request per account per rolling hour.
      if (api.lastAccountAt !== null && now - api.lastAccountAt < 3600 * 1000) {
        const wait = Math.ceil((api.lastAccountAt + 3600 * 1000 - now) / 1000);
        return json(
          429,
          { status: 429, error: 'Too many requests' },
          { 'retry-after': String(wait) },
        );
      }
      api.lastAccountAt = now;
      const body = fixture('account.json');
      body.credits.available = Math.max(0, api.credits);
      return json(200, body);
    },

    /** Requests to the tide endpoint (each one costs credits). */
    tideRequests() {
      return api.requests.filter((url) => url.pathname === '/api/v3');
    },

    fetchWith(clock) {
      return async (input) => {
        const url = new URL(input);
        api.requests.push(url);
        if (api.down === 'network') {
          throw new TypeError('fetch failed');
        }
        let answer;
        if (api.down === 429) {
          answer = json(
            429,
            { status: 429, error: 'Too many requests' },
            { 'retry-after': '1800' },
          );
        } else if (typeof api.down === 'number') {
          return {
            status: api.down,
            headers: new Headers(),
            text: async () => '<html>Service Unavailable</html>',
          };
        } else if (url.host !== 'www.worldtides.info') {
          answer = json(404, { status: 404, error: 'Not found' });
        } else if (url.pathname === '/api/v3') {
          answer = api.v3(url);
        } else if (url.pathname === '/api/account/v1') {
          answer = api.account(url, clock.now());
        } else {
          answer = json(404, { status: 404, error: 'Not found' });
        }
        return {
          status: answer.status,
          headers: new Headers(answer.headers),
          text: async () => JSON.stringify(answer.body),
        };
      };
    },
  };
  return api;
}

/** A manual clock. */
export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const BASE_CONFIG = { api_key: KEY, locations: placeLine(BREST) };

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config (BASE_CONFIG by default)
 * @param {Array} [options.devices] devices already created in Gladys
 * @param {boolean} [options.timers] true: the monitor's own minute timer runs (mock it)
 */
export async function createWorld({
  config = BASE_CONFIG,
  devices = [],
  houses = [HOUSE],
  api = createApi(),
  connect = true,
  timers = false,
  clock = createClock(),
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-worldtides-')),
} = {}) {
  const gladys = createFakeGladys({ config, devices, houses });
  const store = new Store(dataDir);
  const app = registerHandlers(gladys, {
    store,
    fetch: api.fetchWith(clock),
    timers,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, app, monitor: app.monitor, api, clock, store, dataDir };
}

/** The device published for a place id, from the last discovery list. */
export const discovered = (world, id) =>
  world.fake.discoveredDevices.find((device) => device.external_id.endsWith(`:place:${id}`));

/** Create the device of a place in Gladys, as the user would. */
export async function create(world, place) {
  const device = discovered(world, place.id);
  if (!device) {
    throw new Error(`${place.id} is not in the discovered devices`);
  }
  await world.fake.deviceCreated(device);
  return device;
}

/** External id of one feature of a device. */
export const featureId = (device, key) =>
  device.features.find((feature) => feature.external_id.endsWith(`:${key}`))?.external_id;

/** Run one cycle, `minutes` later. */
export async function tick(world, minutes = 1) {
  world.clock.advance(minutes * 60 * 1000);
  await world.monitor.runCycle();
}

/** Capture the integration's log lines at `level` and above. */
export function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => {
    const text = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' ');
    const match = /^\[[^\]]+\] \[(\w+)\]/.exec(text);
    lines.push({ level: match ? match[1].toLowerCase() : 'raw', text });
  };
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}
