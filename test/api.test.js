// -----------------------------------------------------------------------------
// The WorldTides client: requests, parsing, and the kinds of errors, on the
// answers recorded from the real service (invalid key) and the documented ones.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, USER_AGENT, getJson } from '../src/http.js';
import { WorldTidesClient, errorKind, parseAccount, parseExtremes } from '../src/worldtides.js';
import { BREST, KEY, START, createApi, createClock, fixture } from './helpers/world.js';

const answer =
  (status, body, headers = {}) =>
  async () => ({
    status,
    headers: new Headers(headers),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });

test('extremes: one 7-day request, the key in the URL only, a clear User-Agent', async () => {
  let seen;
  const client = new WorldTidesClient({
    fetch: async (url, options) => {
      seen = { url: new URL(url), options };
      return answer(200, { status: 200, extremes: [] })();
    },
  });
  await client.extremes({ key: KEY, lat: 48.383, lon: -4.495, datum: 'LAT', start: START });
  assert.equal(seen.url.origin + seen.url.pathname, 'https://www.worldtides.info/api/v3');
  assert.equal(seen.url.search.startsWith('?extremes&'), true);
  assert.equal(seen.url.searchParams.get('key'), KEY);
  assert.equal(seen.url.searchParams.get('datum'), 'LAT');
  assert.equal(seen.url.searchParams.get('length'), '604800');
  assert.equal(seen.url.searchParams.get('start'), String(START / 1000));
  assert.equal(seen.options.headers['User-Agent'], USER_AGENT);
});

test('the answer of the fake WorldTides is parsed to instants and heights', async () => {
  const api = createApi();
  const client = new WorldTidesClient({ fetch: api.fetchWith(createClock()) });
  const result = await client.extremes({ key: KEY, ...BREST, datum: 'CD', start: START });
  assert.equal(result.datum, 'CD');
  assert.equal(result.station, 'Brest');
  assert.equal(result.credits, 1);
  assert.match(result.copyright, /worldtides\.info/);
  assert.ok(result.extremes.length >= 13);
  assert.ok(result.extremes.every((tide, i) => i === 0 || tide.at > result.extremes[i - 1].at));
  const first = fixture('brest-extremes.json').find((tide) => tide.dt >= START / 1000);
  assert.deepEqual(result.extremes[0], {
    at: first.dt * 1000,
    height: first.height,
    type: first.type === 'High' ? 'H' : 'L',
  });
});

test('broken entries are left out', () => {
  assert.deepEqual(
    parseExtremes({
      extremes: [
        { dt: 1796101260, height: 7.43, type: 'High' },
        { dt: 'x', height: 1, type: 'Low' },
        { dt: 1796123000, height: null, type: 'Low' },
        { dt: 1796124000, height: 1, type: 'Slack' },
      ],
    }),
    [{ at: 1796101260000, height: 7.43, type: 'H' }],
  );
  assert.deepEqual(parseExtremes({}), []);
});

test('the account answer of the documentation', () => {
  assert.deepEqual(parseAccount(fixture('account.json')), {
    available: 1500,
    subscription: 1000,
    prepaid: 500,
    expiresOn: '2026-12-01',
    renewalStatus: 'expected',
    renewalDate: '2026-11-26',
  });
});

test('the recorded invalid key answers are key errors, without the key in the message', async () => {
  const errors = fixture('errors.json');
  for (const name of ['v3InvalidKey', 'accountInvalidKey']) {
    const { httpStatus, body } = errors[name];
    const url = `https://www.worldtides.info/api/v3?extremes&key=${KEY}`;
    const err = await getJson(answer(httpStatus, body), url).catch((e) => e);
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, httpStatus);
    assert.equal(err.apiMessage, body.error);
    assert.equal(errorKind(err), 'key', name);
    assert.doesNotMatch(err.message, new RegExp(KEY));
  }
});

test('429 with Retry-After, credits, a refused request, an outage', async () => {
  const url = 'https://www.worldtides.info/api/v3?extremes';
  const rate = await getJson(
    answer(429, { status: 429, error: 'Too many requests' }, { 'Retry-After': '120' }),
    url,
  ).catch((e) => e);
  assert.equal(errorKind(rate), 'rate');
  assert.equal(rate.retryAfterMs, 120000);

  const credits = await getJson(
    answer(400, { status: 400, error: 'Not enough credits' }),
    url,
  ).catch((e) => e);
  assert.equal(errorKind(credits), 'credits');
  const payment = await getJson(answer(402, { status: 402, error: 'Payment required' }), url).catch(
    (e) => e,
  );
  assert.equal(errorKind(payment), 'credits');

  const request = await getJson(answer(400, { status: 400, error: 'Invalid lat' }), url).catch(
    (e) => e,
  );
  assert.equal(errorKind(request), 'request');

  // The status in the body counts even under an HTTP 200.
  const inBody = await getJson(
    answer(200, { status: 400, error: 'API key is invalid' }),
    url,
  ).catch((e) => e);
  assert.equal(errorKind(inBody), 'key');

  const html = await getJson(answer(503, '<html>down</html>'), url).catch((e) => e);
  assert.equal(errorKind(html), 'outage');
  const notJson = await getJson(answer(200, '<html>ok</html>'), url).catch((e) => e);
  assert.equal(errorKind(notJson), 'outage');
  const network = await getJson(async () => {
    throw new TypeError('fetch failed');
  }, url).catch((e) => e);
  assert.equal(errorKind(network), 'outage');
  assert.equal(network.message, 'www.worldtides.info: fetch failed');
});

test('an expired key is a key error, not a credits one', () => {
  const err = new HttpError('x', 400, 'API key expired');
  assert.equal(errorKind(err), 'key');
  assert.equal(errorKind(new HttpError('x', 400, 'Subscription expired')), 'credits');
});
