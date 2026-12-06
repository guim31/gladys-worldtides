// -----------------------------------------------------------------------------
// The configuration fields as users type them.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PLACES,
  normalizeConfig,
  parseLevels,
  parseLocations,
  placeId,
} from '../src/config.js';

test('places: named or not, one per line or separated by ";"', () => {
  const { places, unreadable } = parseLocations(
    'Saint-Malo: 48.64, -2.03\nDakar = 14.67 -17.43; -33.86,151.21\n\nnowhere; 95, 10',
  );
  assert.deepEqual(places, [
    { id: '48.640_-2.030', name: 'Saint-Malo', lat: 48.64, lon: -2.03 },
    { id: '14.670_-17.430', name: 'Dakar', lat: 14.67, lon: -17.43 },
    { id: '-33.860_151.210', name: '-33.860, 151.210', lat: -33.86, lon: 151.21 },
  ]);
  assert.deepEqual(unreadable, ['nowhere', '95, 10']);
});

test('places: duplicates once, five at most', () => {
  const lines = Array.from({ length: 8 }, (_, i) => `P${i}: 10.${i}, 20`);
  lines.push('Again: 10.0, 20.0004');
  const { places } = parseLocations(lines.join('\n'));
  assert.equal(places.length, MAX_PLACES);
  assert.equal(placeId(-0.0001, 0.0004), '0.000_0.000');
});

test('thresholds: one for every place, one per place, decimal comma', () => {
  assert.deepEqual(parseLevels('4,5; Saint-Malo=11, Dakar: 1.2'), {
    all: 4.5,
    byPlace: { 'saint malo': 11, dakar: 1.2 },
  });
  assert.deepEqual(parseLevels(''), { all: null, byPlace: {} });
  assert.deepEqual(parseLevels('high'), { all: null, byPlace: {} });
});

test('normalization: defaults and unknown values', () => {
  const config = normalizeConfig({ api_key: '  abc ', datum: 'XYZ', refresh_days: '9' });
  assert.equal(config.apiKey, 'abc');
  assert.equal(config.datum, 'CD');
  assert.equal(config.refreshDays, 1);
  assert.equal(config.language, 'fr');
  assert.equal(config.imperial, false);
  assert.deepEqual(normalizeConfig(null).places, []);
  assert.equal(normalizeConfig({ refresh_days: '4', datum: 'MSL' }).refreshDays, 4);
});
