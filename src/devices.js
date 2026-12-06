// -----------------------------------------------------------------------------
// The Gladys devices: one per followed place, named "Tide <place>" ("Marée
// Brest"). Same features and names as the NOAA Tides integration, plus the
// tidal range:
//   - level              level-sensor/liquid-depth: water level now (interpolated)
//   - trend              text: rising / falling
//   - next_tide          text: "High tide at 5:39 PM (1.80 m)"
//   - next_high_in       duration/integer, minutes to the next high tide
//   - next_high_height   level-sensor/liquid-depth
//   - next_low_in        duration/integer, minutes to the next low tide
//   - next_low_height    level-sensor/liquid-depth
//   - tide_range         level-sensor/liquid-depth: next high tide minus the
//                        low tide before it
// Heights are above the datum of the configuration, in metres or feet. The
// states follow the unit of the feature as created in Gladys (src/monitor.js).
//
// Published with should_poll: false: the container refreshes the states every
// minute itself. The platform id is the place's coordinates rounded to 3
// decimals (src/config.js placeId): WorldTides has no id for a point.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';
import { FEET_PER_METRE, sentence } from './messages.js';

export const DEVICE_TYPE = 'place';
export const FEATURE_KEYS = {
  LEVEL: 'level',
  TREND: 'trend',
  NEXT_TIDE: 'next_tide',
  NEXT_HIGH_IN: 'next_high_in',
  NEXT_HIGH_HEIGHT: 'next_high_height',
  NEXT_LOW_IN: 'next_low_in',
  NEXT_LOW_HEIGHT: 'next_low_height',
  TIDE_RANGE: 'tide_range',
};

// Display bounds, in metres: heights above MSL go down to about -9 m, above
// the chart datum up to about +17 m (Bay of Fundy).
const HEIGHT_METRES = [-10, 20];
const RANGE_METRES = [0, 20];
// A tide comes back every 12 h 25 min; a diurnal place may have one a day.
const MAX_MINUTES = 1500;

export const NAMES = {
  en: {
    level: 'Water level',
    trend: 'Tide',
    next_tide: 'Next tide',
    next_high_in: 'Next high tide in',
    next_high_height: 'Next high tide height',
    next_low_in: 'Next low tide in',
    next_low_height: 'Next low tide height',
    tide_range: 'Tidal range',
  },
  fr: {
    level: "Hauteur d'eau",
    trend: 'Marée',
    next_tide: 'Prochaine marée',
    next_high_in: 'Prochaine pleine mer dans',
    next_high_height: 'Hauteur de la prochaine pleine mer',
    next_low_in: 'Prochaine basse mer dans',
    next_low_height: 'Hauteur de la prochaine basse mer',
    tide_range: 'Marnage',
  },
  de: {
    level: 'Wasserstand',
    trend: 'Gezeit',
    next_tide: 'Nächste Gezeit',
    next_high_in: 'Nächstes Hochwasser in',
    next_high_height: 'Höhe des nächsten Hochwassers',
    next_low_in: 'Nächstes Niedrigwasser in',
    next_low_height: 'Höhe des nächsten Niedrigwassers',
    tide_range: 'Tidenhub',
  },
  es: {
    level: 'Nivel del agua',
    trend: 'Marea',
    next_tide: 'Próxima marea',
    next_high_in: 'Próxima pleamar dentro de',
    next_high_height: 'Altura de la próxima pleamar',
    next_low_in: 'Próxima bajamar dentro de',
    next_low_height: 'Altura de la próxima bajamar',
    tide_range: 'Carrera de marea',
  },
};

/** External ids of a place device and of its features. */
export function placeIds(gladys, id) {
  const ids = gladys.externalIds(DEVICE_TYPE, id);
  return {
    device: ids.device,
    ...Object.fromEntries(Object.values(FEATURE_KEYS).map((key) => [key, ids.feature(key)])),
  };
}

/** The place id of a device or feature external id (null if not a place). */
export function placeIdOf(gladys, externalId) {
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  return externalId.slice(prefix.length).split(':')[0] || null;
}

/** The name of a place device: "Marée Brest". */
export const deviceName = (place, language) =>
  sentence('deviceName', language, { place: place.name });

const sensor = (name, externalId, category, type, extra) => ({
  name,
  external_id: externalId,
  category,
  type,
  read_only: true,
  has_feedback: false,
  ...extra,
});

/**
 * The discovery payload of a place.
 * @param {object} gladys
 * @param {{ id, name, lat, lon }} place see src/config.js parseLocations
 * @param {{ language: string, imperial: boolean, datum: string }} options
 */
export function buildDevice(
  gladys,
  place,
  { language = 'fr', imperial = false, datum = 'CD' } = {},
) {
  const ids = placeIds(gladys, place.id);
  const names = NAMES[language] ?? NAMES.fr;
  const factor = imperial ? FEET_PER_METRE : 1;
  const height = (key, bounds, keepHistory) =>
    sensor(names[key], ids[key], C.LEVEL_SENSOR, TYPES.LEVEL_SENSOR.LIQUID_DEPTH, {
      unit: imperial ? UNITS.FEET : UNITS.M,
      keep_history: keepHistory,
      min: Math.floor(bounds[0] * factor),
      max: Math.ceil(bounds[1] * factor),
    });
  const countdown = (key) =>
    sensor(names[key], ids[key], C.DURATION, TYPES.DURATION.INTEGER, {
      unit: UNITS.MINUTES,
      keep_history: false,
      min: 0,
      max: MAX_MINUTES,
    });
  const text = (key) =>
    sensor(names[key], ids[key], C.TEXT, TYPES.TEXT.TEXT, { keep_history: false, min: 0, max: 0 });

  return {
    name: deviceName(place, language),
    external_id: ids.device,
    model: 'WorldTides',
    should_poll: false,
    params: [
      { name: 'LATITUDE', value: String(place.lat) },
      { name: 'LONGITUDE', value: String(place.lon) },
      { name: 'DATUM', value: datum },
    ],
    features: [
      height(FEATURE_KEYS.LEVEL, HEIGHT_METRES, true),
      text(FEATURE_KEYS.TREND),
      text(FEATURE_KEYS.NEXT_TIDE),
      countdown(FEATURE_KEYS.NEXT_HIGH_IN),
      height(FEATURE_KEYS.NEXT_HIGH_HEIGHT, HEIGHT_METRES, false),
      countdown(FEATURE_KEYS.NEXT_LOW_IN),
      height(FEATURE_KEYS.NEXT_LOW_HEIGHT, HEIGHT_METRES, false),
      height(FEATURE_KEYS.TIDE_RANGE, RANGE_METRES, true),
    ],
  };
}
