// -----------------------------------------------------------------------------
// The heart of the integration: the followed places, what WorldTides says
// about them, the states published to Gladys and the scene triggers.
//
// Places: the "Places" field (name: latitude, longitude), else the house of
// Gladys when it has a location.
//
// Credits: WorldTides is paid by the credit. Only the places whose device is
// created in Gladys are asked for, with ONE request per place every
// "refresh_days" days (1 by default): the high and low tides from 15 hours ago
// for 7 days, which costs one credit. The answer is kept in /data, so a
// restart costs nothing; the level in between is interpolated locally. A
// change of datum asks again at once (the heights change). The key is checked
// on the free account endpoint when it changes.
//
// Failures: a refused key stops every request until the key changes; no
// credits left, asked again every 6 hours; HTTP 429, after Retry-After (1 h by
// default); a network failure or a 5xx, after 30 minutes. The predictions
// already known cover several days, so an outage hides nothing at first.
//
// Every minute (should_poll: false, the container's own timer): the states of
// the created devices (only the changed ones, plus a heartbeat every 12 h), and
// the scene events whose instant fell in the minute.
//
// Calm logs: nothing at info for a normal cycle; a failure that repeats is one
// line, plus one when it is over. Neither the key nor the coordinates are
// ever logged.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeName, placeId } from './config.js';
import { FEATURE_KEYS, buildDevice, deviceName, placeIdOf, placeIds } from './devices.js';
import {
  ACCOUNT,
  ActionFailure,
  ERRORS,
  STATUS,
  formatHeight,
  formatNumber,
  formatTime,
  fromUnit,
  heightUnit,
  render,
  sentence,
  tideName,
  tideSentence,
  toUnit,
  trendName,
} from './messages.js';
import {
  DAY,
  HOUR,
  MINUTE,
  TIDE_TYPES,
  crossings,
  levelAt,
  minutesBetween,
  nextTide,
  rangeAt,
  trendAt,
} from './tides.js';
import { WorldTidesClient, errorKind } from './worldtides.js';

const logger = createLogger({ name: 'worldtides' });

export const TRIGGERS = {
  TIDE_UPCOMING: 'tide_upcoming',
  LEVEL_ABOVE: 'level_above',
  LEVEL_BELOW: 'level_below',
};
export const TIDE_CHOICES = Object.values(TIDE_TYPES);
// Minutes before the instant (0 = at that time), one event per choice: the
// scene filters compare by equality only.
export const TIDE_OFFSETS = [0, 15, 30, 45, 60, 90, 120, 180, 240, 360];
export const LEVEL_OFFSETS = [0, 15, 30, 60, 120, 180, 360];
export const WIDGET_KEY = 'next_tides';

export const DEFAULT_TIMINGS = {
  tickMs: MINUTE,
  retryMs: 30 * MINUTE,
  creditsRetryMs: 6 * HOUR,
  rateRetryMs: HOUR,
  requestRetryMs: DAY,
  minGapMs: 6 * HOUR,
  accountMaxAgeMs: HOUR,
  heartbeatMs: 12 * HOUR,
  // A tick later than this after the previous one (container stopped) fires
  // nothing for the missed minutes: a stale "high tide in 30 min" is noise.
  catchUpMs: 15 * MINUTE,
};
// The request starts this long before now: the tide before now is needed to
// interpolate the level (a diurnal tide has a high or low every ~12 hours).
const BACK_MS = 15 * HOUR;
// Predictions must still reach this far ahead, else they are asked again.
const AHEAD_MS = 30 * HOUR;
// A request due "every day" is made a little early, so it does not slip by a
// minute every day.
const EARLY_MS = 10 * MINUTE;
const MAX_STRING = 1000;

const text = (value) => String(value ?? '').slice(0, MAX_STRING);
// The key is never stored: only enough of its hash to know it changed.
const fingerprint = (key) => createHash('sha256').update(key).digest('hex').slice(0, 16);

export class Monitor {
  constructor({ gladys, store, fetch, timers = true, now = Date.now, timings = {} }) {
    this.gladys = gladys;
    // Two files under /data: the predictions and the account (written when
    // they change), and the few bytes of the last trigger check (every minute).
    this.store = store;
    this.tickStore = store.sibling('worldtides-tick.json');
    this.dirty = false;
    this.started = false;
    this.api = new WorldTidesClient({ fetch, now });
    this.timers = timers;
    this.now = now;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.config = null;
    this.data = { places: {}, account: null, lastTick: null };
    this.places = [];
    this.house = null;
    this.keyRefused = false;
    this.creditsOut = false;
    this.nextAttempt = new Map();
    this.failures = new Set();
    this.devices = new Map();
    this.timer = null;
    this.cycling = null;
    this.pendingRun = null;
    this.stopped = false;
    this.lastStatus = null;
    this.lastWidgetRefresh = 0;
  }

  // --- Lifecycle -----------------------------------------------------------------

  async start(config) {
    const [saved, tick] = await Promise.all([this.store.load(), this.tickStore.load()]);
    if (saved.places && typeof saved.places === 'object') {
      this.data.places = saved.places;
    }
    if (saved.account && typeof saved.account === 'object') {
      this.data.account = saved.account;
    }
    this.data.lastTick = Number(tick.lastTick) || null;
    this.started = true;
    // The timer first: a failure of the first cycle must not leave the
    // integration without its minute refresh (devices are not polled).
    if (this.timers) {
      this.timer = setInterval(() => {
        this.runCycle().catch((err) => logger.error('Refresh cycle failed', err));
      }, this.timings.tickMs);
      this.timer.unref?.();
    }
    await this.applyConfig(config);
    await this.loadDevices();
    await this.runCycle({ discover: true });
    logger.info(
      `Started: ${this.places.length} place(s), datum ${config.datum}, ${config.imperial ? 'feet' : 'metres'}`,
    );
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // Waits for the cycle in progress and the last writes under /data.
    return (this.cycling ?? Promise.resolve()).then(() =>
      Promise.all([this.store.flush(), this.tickStore.flush()]),
    );
  }

  /** New configuration: key, places, datum, units or thresholds may have changed. */
  async reconfigure(config) {
    if (!this.started) {
      // The first start failed (configuration unreadable): start now.
      await this.start(config);
      return;
    }
    await this.applyConfig(config);
    await this.runCycle({ discover: true });
    this.refreshWidget(true);
    logger.info(`Configuration updated: ${this.places.length} place(s)`);
  }

  /** Gladys reconnected (restarted): publish everything again. */
  async resync(config) {
    if (!this.started) {
      await this.start(config);
      return;
    }
    await this.applyConfig(config);
    await this.loadDevices();
    this.gladys.forgetPublishedStates?.();
    // Gladys restarted: it forgot the status too.
    this.lastStatus = null;
    await this.runCycle({ discover: true });
    this.refreshWidget(true);
  }

  async applyConfig(config) {
    const previousKey = this.config?.apiKey;
    const previousDatum = this.config?.datum;
    this.config = config;
    if (previousDatum !== undefined && config.datum !== previousDatum) {
      // New heights wanted at once, whatever the minimum gap after a request.
      for (const key of [...this.nextAttempt.keys()].filter((k) => k.startsWith('place:'))) {
        this.nextAttempt.delete(key);
      }
    }
    if (config.apiKey !== previousKey) {
      // A new key: everything refused or postponed is tried again.
      this.keyRefused = false;
      this.creditsOut = false;
      this.nextAttempt.clear();
      this.recovered('key', 'New API key');
      this.failures.delete('credits');
      this.failures.delete('rate');
      if (config.apiKey && this.cachedAccount() === null) {
        await this.checkAccount();
      }
    }
    if (config.places.length === 0) {
      this.house = await this.findHouse();
    }
    this.resolve();
  }

  async loadDevices() {
    try {
      const devices = await this.gladys.getDevices();
      this.devices = new Map();
      for (const device of devices ?? []) {
        const id = placeIdOf(this.gladys, device.external_id);
        if (id) {
          this.devices.set(id, device);
        }
      }
      this.recovered('devices', 'The devices of Gladys are read again');
    } catch (err) {
      this.failed('devices', `Cannot read the devices of Gladys: ${err.message}`);
    }
  }

  async onDeviceCreated() {
    await this.loadDevices();
    await this.runCycle();
    this.refreshWidget(true);
  }

  async onDeviceDeleted() {
    await this.loadDevices();
    this.refreshWidget(true);
  }

  /** onPoll fallback (devices are published with should_poll: false). */
  async poll() {
    await this.runCycle();
  }

  // --- Places --------------------------------------------------------------------

  /** The first house of Gladys that has a location, or null. */
  async findHouse() {
    try {
      const houses = await this.gladys.getHouses();
      return (
        (houses ?? []).find(
          (house) => Number.isFinite(house.latitude) && Number.isFinite(house.longitude),
        ) ?? null
      );
    } catch (err) {
      // Keep the house known so far: losing it would drop its predictions.
      logger.warn(`Cannot read the houses of Gladys: ${err.message}`);
      return this.house;
    }
  }

  /** The followed places: the configured ones, else the house. */
  resolve() {
    if (this.config.places.length > 0) {
      this.places = this.config.places;
    } else if (this.house) {
      const { latitude: lat, longitude: lon } = this.house;
      const name = String(this.house.name ?? '').trim() || 'Gladys';
      this.places = [{ id: placeId(lat, lon), name: name.slice(0, 40), lat, lon }];
    } else {
      this.places = [];
    }
  }

  place(id) {
    return this.places.find((place) => place.id === id) ?? null;
  }

  isCreated(id) {
    return this.devices.has(id);
  }

  /** The followed places whose device exists in Gladys, in configuration order. */
  created() {
    return this.places.filter((place) => this.devices.has(place.id));
  }

  // --- Account ---------------------------------------------------------------------

  /** The account answer of the current key, if less than an hour old. */
  cachedAccount(now = this.now()) {
    const account = this.data.account;
    if (
      !account ||
      !this.config?.apiKey ||
      account.key !== fingerprint(this.config.apiKey) ||
      now - account.at > this.timings.accountMaxAgeMs
    ) {
      return null;
    }
    return account;
  }

  /**
   * Asks the free account endpoint (one successful call an hour): checks the
   * key and the credits left.
   * @returns {Promise<{ ok: boolean, account?: object, kind?: string, error?: Error }>}
   */
  async checkAccount() {
    const now = this.now();
    try {
      const result = await this.api.account(this.config.apiKey);
      this.data.account = { ...result, at: now, key: fingerprint(this.config.apiKey) };
      this.dirty = true;
      this.keyRefused = false;
      this.recovered('key', 'WorldTides accepts the API key again');
      if (result.available !== null) {
        this.setCredits(result.available > 0, 'the account has 0 credit');
      }
      return { ok: true, account: this.data.account };
    } catch (err) {
      const kind = errorKind(err);
      if (kind === 'key') {
        this.refuseKey(err);
      } else {
        logger.debug(`Account check failed: ${err.message}`);
      }
      return { ok: false, kind, error: err };
    }
  }

  refuseKey(err) {
    this.keyRefused = true;
    this.failed('key', `WorldTides refuses the API key (${err.apiMessage ?? err.message})`);
  }

  setCredits(available, reason) {
    if (available) {
      this.creditsOut = false;
      this.recovered('credits', 'WorldTides credits available again');
    } else {
      this.creditsOut = true;
      this.failed('credits', `No WorldTides credits left (${reason})`);
    }
  }

  /** The "Check the key" configuration action. */
  async checkKey() {
    if (!this.config?.apiKey) {
      throw new ActionFailure(render(ACCOUNT, 'noKey'));
    }
    logger.info('Checking the API key and the credits');
    const result = await this.checkAccount();
    let account = result.account;
    if (!result.ok) {
      if (result.kind === 'key') {
        throw new ActionFailure(render(ACCOUNT, 'badKey'));
      }
      account = result.kind === 'rate' ? this.cachedAccount() : null;
      if (!account && result.kind === 'rate') {
        const minutes = Math.max(1, Math.ceil((result.error.retryAfterMs ?? HOUR) / MINUTE));
        throw new ActionFailure(render(ACCOUNT, 'rateLimited', { minutes }));
      }
      if (!account) {
        throw new ActionFailure(render(ACCOUNT, 'unreachable'));
      }
    }
    await this.save();
    await this.applyStatus();
    // Only the created places cost credits.
    const places = this.created().length;
    const monthly = places * Math.ceil(30.4 / this.config.refreshDays);
    const ok = render(ACCOUNT, 'ok', (language) => ({
      available: account.available === null ? '?' : formatNumber(account.available, language, 0),
      places,
      monthly,
    }));
    if (!account.expiresOn) {
      return ok;
    }
    const expires = render(ACCOUNT, 'expires', { date: account.expiresOn });
    return Object.fromEntries(
      Object.entries(ok).map(([language, line]) => [language, `${line} ${expires[language]}`]),
    );
  }

  // --- Requests to WorldTides --------------------------------------------------------

  due(key, now) {
    return (this.nextAttempt.get(key) ?? 0) <= now;
  }

  /** Whether the predictions of a place must be asked again. */
  stale(place, now) {
    const entry = this.data.places[place.id];
    if (!entry || entry.requestDatum !== this.config.datum || !Array.isArray(entry.extremes)) {
      return true;
    }
    const lastExtreme = entry.extremes.at(-1)?.at ?? 0;
    return (
      now - entry.fetchedAt >= this.config.refreshDays * DAY - EARLY_MS ||
      lastExtreme < now + AHEAD_MS
    );
  }

  async refreshPlace(place, now) {
    const key = `place:${place.id}`;
    if (!this.stale(place, now) || !this.due(key, now)) {
      return;
    }
    if (this.outage || this.rateLimited) {
      // WorldTides is down or rate-limiting: the other places wait too.
      this.nextAttempt.set(
        key,
        this.rateLimited ? this.nextAttempt.get('rate') : now + this.timings.retryMs,
      );
      return;
    }
    this.attempts += 1;
    // Read before the request: a configuration saved meanwhile must not label
    // these heights with another datum.
    const datum = this.config.datum;
    let result;
    try {
      result = await this.api.extremes({
        key: this.config.apiKey,
        lat: place.lat,
        lon: place.lon,
        datum,
        start: now - BACK_MS,
      });
    } catch (err) {
      this.requestFailed(place, key, err, now);
      return;
    }
    this.setCredits(true);
    this.recovered('rate', 'WorldTides accepts requests again');
    if (result.extremes.length < 2) {
      // A point WorldTides has no tide for (inland, a lake): asked again tomorrow.
      this.nextAttempt.set(key, now + this.timings.requestRetryMs);
      this.failed(`request:${place.id}`, `Place ${place.name}: WorldTides gives no tide there`);
      return;
    }
    // A minimum gap after any answer: an answer shorter than expected must
    // not be asked again every minute (one credit each time).
    if (this.config.datum === datum) {
      this.nextAttempt.set(key, now + this.timings.minGapMs);
    } else {
      this.nextAttempt.delete(key);
    }
    this.recovered(`request:${place.id}`, `Place ${place.name}: WorldTides gives its tides again`);
    if (result.datum && result.datum !== datum) {
      this.failed(
        `datum:${place.id}`,
        `Place ${place.name}: datum ${datum} not available, heights above ${result.datum}`,
      );
    }
    this.data.places[place.id] = {
      extremes: result.extremes,
      fetchedAt: now,
      requestDatum: datum,
      datum: result.datum ?? datum,
      station: result.station,
      atlas: result.atlas,
      copyright: result.copyright,
    };
    this.dirty = true;
    logger.debug(
      `Place ${place.name}: ${result.extremes.length} tides, ${result.credits ?? '?'} credit(s)`,
    );
    this.refreshWidget();
  }

  requestFailed(place, key, err, now) {
    const kind = errorKind(err);
    if (kind === 'key') {
      this.refuseKey(err);
    } else if (kind === 'credits') {
      this.nextAttempt.set(key, now + this.timings.creditsRetryMs);
      this.setCredits(false, err.apiMessage ?? err.message);
    } else if (kind === 'rate') {
      const wait = err.retryAfterMs ?? this.timings.rateRetryMs;
      this.rateLimited = true;
      this.nextAttempt.set('rate', now + wait);
      this.nextAttempt.set(key, now + wait);
      this.failed(
        'rate',
        `WorldTides: too many requests, next try in ${Math.ceil(wait / MINUTE)} min`,
      );
    } else if (kind === 'request') {
      this.nextAttempt.set(key, now + this.timings.requestRetryMs);
      this.failed(
        `request:${place.id}`,
        `Place ${place.name}: WorldTides refuses the request (${err.apiMessage ?? err.message})`,
      );
    } else {
      this.nextAttempt.set(key, now + this.timings.retryMs);
      this.outage = err;
    }
  }

  // --- The cycle ------------------------------------------------------------------------

  /** One refresh: data due, states, scene events. Cycles never overlap. */
  runCycle(options = {}) {
    if (this.cycling) {
      // One run waits for the one in progress (a device created mid-cycle gets
      // its states at once); several requests share it.
      if (options.discover) {
        this.pendingDiscover = true;
      }
      this.pendingRun ??= this.cycling.then(() => {
        this.pendingRun = null;
        return this.runCycle();
      });
      return this.pendingRun;
    }
    this.cycling = this.cycle(options).finally(() => {
      this.cycling = null;
    });
    return this.cycling;
  }

  async cycle({ discover = false } = {}) {
    if (this.stopped || !this.config) {
      return;
    }
    const now = this.now();
    // The scene events of the minute come from the predictions already known:
    // a slow WorldTides never delays them.
    await this.fireEvents(now);
    this.outage = null;
    this.rateLimited = !this.due('rate', now);
    if (!this.rateLimited) {
      this.nextAttempt.delete('rate');
    }
    this.attempts = 0;
    if (this.failures.has('devices')) {
      // getDevices failed earlier: without the devices nothing is refreshed.
      await this.loadDevices();
    }
    if (this.config.apiKey && !this.keyRefused) {
      for (const place of this.created()) {
        await this.refreshPlace(place, now);
      }
    }
    if (this.outage) {
      this.failed('worldtides', `WorldTides unreachable: ${this.outage.message}`);
    } else if (this.attempts > 0) {
      // Only a cycle that asked something and got an answer says it is back.
      this.recovered('worldtides', 'WorldTides answers again');
    }
    if (discover || this.pendingDiscover) {
      this.pendingDiscover = false;
      await this.publishDiscovered();
    }
    await this.publishStates(now);
    logger.debug(`Refresh cycle: ${this.places.length} place(s)`);
    await this.save();
    await this.applyStatus();
  }

  /** The status of the Configuration screen; null when everything is fine. */
  statusKey() {
    if (!this.config.apiKey) {
      return 'noKey';
    }
    if (this.keyRefused) {
      return 'badKey';
    }
    if (this.creditsOut) {
      return 'noCredits';
    }
    if (this.failures.has('worldtides')) {
      return 'unreachable';
    }
    if (this.config.unreadable.length > 0) {
      return 'unreadable';
    }
    return this.places.length === 0 ? 'noPlace' : null;
  }

  /** Sends the status when it changes (no flapping, no request per minute). */
  async applyStatus() {
    const key = this.statusKey();
    const connected = key === null || key === 'unreadable' || key === 'noPlace';
    const names = this.config.unreadable.join(', ');
    const signature = `${connected}:${key}:${names}`;
    if (signature === this.lastStatus) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(
        connected,
        key ? render(STATUS, key, { names }) : undefined,
      );
      this.lastStatus = signature;
    } catch (err) {
      logger.debug(`Cannot set the connection status: ${err.message}`);
    }
  }

  save() {
    const writes = [this.tickStore.save({ lastTick: this.data.lastTick })];
    if (this.dirty) {
      this.dirty = false;
      // Only the followed places are kept (all of them while none resolves:
      // a house not read is no reason to lose its predictions).
      const ids = new Set(this.places.map((place) => place.id));
      const places =
        ids.size === 0
          ? this.data.places
          : Object.fromEntries(Object.entries(this.data.places).filter(([id]) => ids.has(id)));
      writes.push(this.store.save({ places, account: this.data.account }));
    }
    return Promise.all(writes);
  }

  /** The discovery list: one device per followed place. */
  async publishDiscovered() {
    const devices = this.places.map((place) =>
      buildDevice(this.gladys, place, {
        language: this.config.language,
        imperial: this.config.imperial,
        datum: this.config.datum,
      }),
    );
    try {
      await this.gladys.publishDiscoveredDevices(devices);
    } catch (err) {
      logger.warn(`Cannot publish the discovered devices: ${err.message}`);
    }
  }

  // --- What is known of a place, now ----------------------------------------------------

  /** The extremes of a place, if asked with the datum of the configuration. */
  extremesOf(id) {
    const entry = this.data.places[id];
    return entry && entry.requestDatum === this.config.datum && Array.isArray(entry.extremes)
      ? entry.extremes
      : [];
  }

  /** A threshold of a place in metres ('above' or 'below'), or null. */
  threshold(place, direction) {
    const levels = direction === 'above' ? this.config.levelAbove : this.config.levelBelow;
    const typed = levels.byPlace[normalizeName(place.name)] ?? levels.all;
    return typed === null || typed === undefined ? null : fromUnit(typed, this.config.imperial);
  }

  view(id, now = this.now()) {
    const extremes = this.extremesOf(id);
    const entry = this.data.places[id] ?? {};
    return {
      place: this.place(id),
      extremes,
      datum: extremes.length > 0 ? (entry.datum ?? this.config.datum) : this.config.datum,
      station: extremes.length > 0 ? (entry.station ?? null) : null,
      updatedAt: entry.fetchedAt ?? null,
      level: levelAt(extremes, now),
      trend: trendAt(extremes, now),
      range: rangeAt(extremes, now),
      next: nextTide(extremes, now),
      nextHigh: nextTide(extremes, now, 'H'),
      nextLow: nextTide(extremes, now, 'L'),
    };
  }

  // --- States ------------------------------------------------------------------------------

  /** The states of a created place, in the units of its features as created. */
  statesOf(id, now) {
    const device = this.devices.get(id);
    const view = this.view(id, now);
    const language = this.config.language;
    const imperial = this.config.imperial;
    const ids = placeIds(this.gladys, id);
    const units = new Map((device?.features ?? []).map((f) => [f.external_id, f.unit]));
    const states = [];
    const height = (key, metres) => {
      if (units.has(ids[key]) && metres !== null && metres !== undefined) {
        states.push({
          device_feature_external_id: ids[key],
          state: toUnit(metres, units.get(ids[key]) === 'feet'),
        });
      }
    };
    const number = (key, value) => {
      if (units.has(ids[key]) && value !== null) {
        states.push({ device_feature_external_id: ids[key], state: value });
      }
    };
    const words = (key, value) => {
      if (units.has(ids[key]) && value) {
        states.push({ device_feature_external_id: ids[key], text: value });
      }
    };
    height(FEATURE_KEYS.LEVEL, view.level);
    words(FEATURE_KEYS.TREND, view.trend ? trendName(view.trend, language) : null);
    words(FEATURE_KEYS.NEXT_TIDE, tideSentence(view.next, language, imperial));
    number(FEATURE_KEYS.NEXT_HIGH_IN, view.nextHigh ? minutesBetween(now, view.nextHigh.at) : null);
    height(FEATURE_KEYS.NEXT_HIGH_HEIGHT, view.nextHigh?.height);
    number(FEATURE_KEYS.NEXT_LOW_IN, view.nextLow ? minutesBetween(now, view.nextLow.at) : null);
    height(FEATURE_KEYS.NEXT_LOW_HEIGHT, view.nextLow?.height);
    height(FEATURE_KEYS.TIDE_RANGE, view.range);
    return states;
  }

  async publishStates(now) {
    const states = this.created().flatMap((place) => this.statesOf(place.id, now));
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.recovered('publish', 'Publishing the states works again');
    } catch (err) {
      this.failed('publish', `Publishing the states failed: ${err.message}`);
    }
  }

  // --- Scene events ---------------------------------------------------------------------------

  /** The data shared by the tide events and the scene action, for one tide. */
  tideData(place, tide, language) {
    const imperial = this.config.imperial;
    return {
      location: placeIds(this.gladys, place.id).device,
      location_name: text(deviceName(place, language)),
      tide: TIDE_TYPES[tide.type],
      tide_time: formatTime(tide.at, language),
      tide_datetime: new Date(tide.at).toISOString(),
      height: toUnit(tide.height, imperial),
      unit: heightUnit(imperial),
    };
  }

  /** Every scene event of a place whose instant is in (from, to]. */
  eventsBetween(place, from, to) {
    const language = this.config.language;
    const imperial = this.config.imperial;
    const extremes = this.extremesOf(place.id);
    const events = [];
    const inWindow = (at) => at > from && at <= to;
    for (const tide of extremes) {
      for (const offset of TIDE_OFFSETS) {
        if (inWindow(tide.at - offset * MINUTE)) {
          const base = this.tideData(place, tide, language);
          const values = {
            tide: tideName(tide.type, language),
            place: place.name,
            minutes: offset,
            time: base.tide_time,
            height: formatHeight(tide.height, language, imperial),
          };
          events.push({
            key: TRIGGERS.TIDE_UPCOMING,
            at: tide.at - offset * MINUTE,
            data: {
              ...base,
              minutes_before: String(offset),
              summary: text(sentence(offset === 0 ? 'tideNow' : 'tideIn', language, values)),
            },
          });
        }
      }
    }
    for (const direction of ['above', 'below']) {
      const metres = this.threshold(place, direction);
      if (metres === null) {
        continue;
      }
      const key = direction === 'above' ? TRIGGERS.LEVEL_ABOVE : TRIGGERS.LEVEL_BELOW;
      for (const at of crossings(extremes, metres, direction)) {
        for (const offset of LEVEL_OFFSETS) {
          if (!inWindow(at - offset * MINUTE)) {
            continue;
          }
          const time = formatTime(at, language);
          const values = {
            place: place.name,
            minutes: offset,
            time,
            level: formatHeight(metres, language, imperial),
          };
          const kind = direction === 'above' ? 'above' : 'below';
          events.push({
            key,
            at: at - offset * MINUTE,
            data: {
              location: placeIds(this.gladys, place.id).device,
              location_name: text(deviceName(place, language)),
              minutes_before: String(offset),
              crossing_time: time,
              crossing_datetime: new Date(at).toISOString(),
              threshold: toUnit(metres, imperial),
              unit: heightUnit(imperial),
              summary: text(sentence(offset === 0 ? `${kind}Now` : `${kind}In`, language, values)),
            },
          });
        }
      }
    }
    return events;
  }

  async fireEvents(now) {
    const last = this.data.lastTick;
    const from = last !== null && now - last <= this.timings.catchUpMs && last < now ? last : now;
    if (from < now) {
      const events = this.created()
        .flatMap((place) => this.eventsBetween(place, from, now))
        .sort((a, b) => a.at - b.at);
      for (const event of events) {
        try {
          await this.gladys.publishSceneEvent(event.key, event.data);
          logger.debug(`Scene event ${event.key}: ${event.data.summary}`);
        } catch (err) {
          logger.warn(`Cannot send the scene event ${event.key}: ${err.message}`);
        }
      }
    }
    if (last === null || now > last) {
      this.data.lastTick = now;
    }
  }

  // --- Scene action ------------------------------------------------------------------------------

  /** Outputs of the `get_next_tide` scene action. */
  nextTideOutputs(externalId, type) {
    const id = placeIdOf(this.gladys, externalId);
    const place = id ? this.place(id) : null;
    if (!place) {
      throw new ActionFailure(render(ERRORS, 'notFollowed'));
    }
    const now = this.now();
    const view = this.view(id, now);
    const wanted = type === 'high' ? 'H' : type === 'low' ? 'L' : null;
    const tide = nextTide(view.extremes, now, wanted);
    if (!tide) {
      throw new ActionFailure(render(ERRORS, 'noPrediction', { place: place.name }));
    }
    const language = this.config.language;
    const imperial = this.config.imperial;
    const base = this.tideData(place, tide, language);
    return {
      tide: base.tide,
      tide_time: base.tide_time,
      tide_datetime: base.tide_datetime,
      height: base.height,
      unit: base.unit,
      minutes: minutesBetween(now, tide.at),
      level_now: view.level === null ? -1 : toUnit(view.level, imperial),
      trend: view.trend ?? '',
      summary: text(tideSentence(tide, language, imperial)),
    };
  }

  // --- Widget, logs ----------------------------------------------------------------------------

  /** Nudges the dashboards; at most every 10 s (the core drops the others). */
  refreshWidget(force = false) {
    const now = this.now();
    if (this.stopped || (!force && now - this.lastWidgetRefresh < 10000)) {
      return;
    }
    this.lastWidgetRefresh = now;
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh: ${err.message}`);
    }
  }

  /** Logs a failure once; true the first time. */
  failed(key, message) {
    if (this.failures.has(key)) {
      logger.debug(message);
      return false;
    }
    this.failures.add(key);
    logger.warn(message);
    return true;
  }

  /** Logs the end of a failure; true when there was one. */
  recovered(key, message) {
    if (!this.failures.delete(key)) {
      return false;
    }
    logger.info(message);
    return true;
  }
}
