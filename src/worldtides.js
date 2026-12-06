// -----------------------------------------------------------------------------
// Client of the WorldTides API (https://www.worldtides.info/apidocs):
//   - v3 `extremes`: the high and low tides of a point for 7 days, one credit
//     (heights are not asked: they would cost a second credit, the level in
//     between is interpolated locally, see src/tides.js);
//   - account v1: the credits left, free, one successful call per hour.
// Answers are reduced to what the integration uses: instants in epoch
// milliseconds, heights in metres above the datum of the answer.
// -----------------------------------------------------------------------------

import { HttpError, getJson } from './http.js';

export const API_BASE = 'https://www.worldtides.info';
export const SITE = 'https://www.worldtides.info';
// One credit buys up to 7 days of extremes.
export const REQUEST_SECONDS = 7 * 24 * 3600;
const MAX_TEXT = 500;

const text = (value, max = MAX_TEXT) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const finite = (value) =>
  (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
  Number.isFinite(Number(value))
    ? Number(value)
    : null;

/**
 * What went wrong with a request:
 *   - 'key': the key is refused (asking again is pointless until it changes);
 *   - 'credits': the account has no credits left;
 *   - 'rate': HTTP 429, too many requests (Retry-After);
 *   - 'request': the request itself is refused (a point WorldTides rejects);
 *   - 'outage': network error, timeout, 5xx, an answer without the JSON error
 *     of the API.
 */
export function errorKind(err) {
  if (!(err instanceof HttpError) || err.status === null || err.status >= 500) {
    return 'outage';
  }
  if (err.status === 429) {
    return 'rate';
  }
  const message = err.apiMessage;
  if (!message) {
    // An HTML page (a proxy, a firewall): not an answer of the API about the key.
    return err.status === 402 ? 'credits' : 'outage';
  }
  if (/key/i.test(message) && !/credit/i.test(message)) {
    return 'key';
  }
  if (/credit|balance|insufficient|quota|subscription|expired/i.test(message)) {
    return 'credits';
  }
  if (err.status === 401 || err.status === 403) {
    return 'key';
  }
  if (err.status === 402) {
    return 'credits';
  }
  return 'request';
}

/** The extremes of an answer, sorted: `{ at, height, type: 'H' | 'L' }`. */
export function parseExtremes(body) {
  const list = Array.isArray(body?.extremes) ? body.extremes : [];
  return list
    .map((entry) => ({
      at: finite(entry?.dt) === null ? null : finite(entry.dt) * 1000,
      height: finite(entry?.height),
      type: entry?.type === 'High' ? 'H' : entry?.type === 'Low' ? 'L' : null,
    }))
    .filter((tide) => tide.at !== null && tide.height !== null && tide.type !== null)
    .sort((a, b) => a.at - b.at);
}

/** What the integration keeps of a v3 answer. */
export function parsePrediction(body) {
  return {
    extremes: parseExtremes(body),
    datum: text(body?.responseDatum, 20),
    requestDatum: text(body?.requestDatum, 20),
    station: text(body?.station, 120),
    atlas: text(body?.atlas, 60),
    copyright: text(body?.copyright, 2000),
    credits: finite(body?.callCount),
    responseLat: finite(body?.responseLat),
    responseLon: finite(body?.responseLon),
  };
}

/** What the integration keeps of an account answer. */
export function parseAccount(body) {
  const credits = body?.credits ?? {};
  const subscription = body?.subscription ?? {};
  return {
    available: finite(credits.available),
    subscription: finite(credits.subscription),
    prepaid: finite(credits.prepaid),
    expiresOn: text(credits.expiresOn, 10),
    renewalStatus: text(subscription.renewalStatus, 20),
    renewalDate: text(subscription.renewalDate, 10),
  };
}

export class WorldTidesClient {
  constructor({ fetch: fetchImpl = globalThis.fetch, base = API_BASE, now = Date.now } = {}) {
    this.fetch = fetchImpl;
    this.base = base;
    this.now = now;
  }

  /**
   * The high and low tides at a point for 7 days from `start`.
   * @param {{ key: string, lat: number, lon: number, datum: string, start: number }} request
   */
  async extremes({ key, lat, lon, datum, start }) {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      datum,
      start: String(Math.floor(start / 1000)),
      length: String(REQUEST_SECONDS),
      key,
    });
    const body = await getJson(this.fetch, `${this.base}/api/v3?extremes&${params}`, {
      now: this.now(),
    });
    return parsePrediction(body);
  }

  /** The credits of the account of a key (no credit spent). */
  async account(key) {
    const params = new URLSearchParams({ key });
    const body = await getJson(this.fetch, `${this.base}/api/account/v1?${params}`, {
      timeoutMs: 15000,
      now: this.now(),
    });
    return parseAccount(body);
  }
}
