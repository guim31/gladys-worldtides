// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Units of the heights: metres or feet.
export const UNIT_SYSTEMS = ['metric', 'imperial'];

// Vertical datums offered (WorldTides `datum`): the heights are measured from
// it. CD (chart datum) gives the positive heights of the tide tables.
export const DATUMS = ['CD', 'LAT', 'MLLW', 'MLW', 'MSL'];

// Days between two requests for one place. Every request covers 7 days (one
// credit): 4 days keeps more than a day of predictions ahead at all times.
export const REFRESH_DAYS = ['1', '2', '3', '4'];

// Upper bound of the followed places: each costs credits.
export const MAX_PLACES = 5;

export const DEFAULT_CONFIG = {
  api_key: '',
  locations: '',
  datum: 'CD',
  refresh_days: '1',
  units: 'metric',
  level_above: '',
  level_below: '',
  language: 'fr',
};

/** A name reduced for comparison: case, accents and punctuation ignored. */
export function normalizeName(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** A decimal typed by a user: "1.8", "1,8", " 6 ". Null when not a number. */
export function parseDecimal(text) {
  const value = Number(
    String(text ?? '')
      .trim()
      .replace(',', '.'),
  );
  return String(text ?? '').trim() !== '' && Number.isFinite(value) ? value : null;
}

const round3 = (value) => (Math.round(value * 1000) / 1000).toFixed(3);

/**
 * The platform id of a place: its coordinates rounded to 3 decimals (about
 * 100 m), "48.383_-4.495". Stable as long as the coordinates are; other
 * coordinates are another place, hence another device.
 */
export const placeId = (lat, lon) => `${round3(lat)}_${round3(lon)}`;

// "Brest: 48.383, -4.495", "Brest = 48.383 -4.495", or the coordinates alone.
const PLACE = /^(?:(.*?)\s*[:=]\s*)?(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/;

/**
 * The "Places" field: one place per line or separated by ";".
 * @returns {{ places: Array<{ id, name, lat, lon }>, unreadable: string[] }}
 */
export function parseLocations(text) {
  const places = [];
  const unreadable = [];
  const seen = new Set();
  for (const raw of String(text ?? '').split(/[;\n]+/)) {
    const entry = raw.trim();
    if (!entry) {
      continue;
    }
    const match = PLACE.exec(entry);
    const lat = match ? Number(match[2]) : NaN;
    const lon = match ? Number(match[3]) : NaN;
    if (!match || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      unreadable.push(entry.slice(0, 60));
      continue;
    }
    const id = placeId(lat, lon);
    if (seen.has(id) || places.length >= MAX_PLACES) {
      continue;
    }
    seen.add(id);
    const name = (match[1] ?? '').trim().slice(0, 40) || `${round3(lat)}, ${round3(lon)}`;
    places.push({ id, name, lat, lon });
  }
  return { places, unreadable };
}

/**
 * A threshold field: one level for every place ("1.8"), levels per place
 * ("Brest=6.5; Dakar=1.2"), or both (the plain one is the default). Values
 * are in the unit of the configuration, above the datum. Unreadable entries
 * are ignored.
 * @returns {{ all: number|null, byPlace: Record<string, number> }}
 */
export function parseLevels(text) {
  const levels = { all: null, byPlace: {} };
  // A comma is a decimal separator in "1,8": entries are separated by ";",
  // new lines, or a comma followed by a space.
  for (const raw of String(text ?? '').split(/[;\n]+|,\s+/)) {
    const entry = raw.trim();
    if (!entry) {
      continue;
    }
    const match = /^(.+?)\s*[=:]\s*(-?[\d.,]+)$/.exec(entry);
    if (match) {
      const value = parseDecimal(match[2]);
      if (value !== null) {
        levels.byPlace[normalizeName(match[1])] = value;
      }
    } else {
      const value = parseDecimal(entry);
      if (value !== null) {
        levels.all = value;
      }
    }
  }
  return levels;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { places, unreadable } = parseLocations(source.locations);
  return {
    apiKey: String(source.api_key ?? '').trim(),
    places,
    unreadable,
    datum: DATUMS.includes(source.datum) ? source.datum : DEFAULT_CONFIG.datum,
    refreshDays: Number(
      REFRESH_DAYS.includes(String(source.refresh_days))
        ? source.refresh_days
        : DEFAULT_CONFIG.refresh_days,
    ),
    imperial: source.units === 'imperial',
    levelAbove: parseLevels(source.level_above),
    levelBelow: parseLevels(source.level_below),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
