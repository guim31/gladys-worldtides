// -----------------------------------------------------------------------------
// The `next_tides` widget: valid for the core (SDK validator, budget), bound to
// features the device really has, its hiding setting, and its empty and
// "gone" states.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { HIDE_OPTIONS } from '../src/widgets.js';
import {
  BASE_CONFIG,
  BREST,
  DAKAR,
  KEY,
  create,
  createWorld,
  placeLine,
  tick,
} from './helpers/world.js';

const get = async (world, settings = {}, language = 'en') => {
  const ack = await world.fake.widgetGet('next_tides', { settings, language });
  assert.equal(ack.success, true);
  return ack.data.content;
};
const ofType = (content, type) => content.components.filter((c) => c.type === type);
const TWO_PLACES = {
  ...BASE_CONFIG,
  locations: [BREST, DAKAR].map(placeLine).join('; '),
  level_above: '6',
  level_below: 'Brest=2',
};

for (const language of ['en', 'fr', 'de', 'es']) {
  test(`a place: tiles, curve with its tides, next tides, thresholds, within the budget (${language})`, async (t) => {
    const world = await createWorld({ config: TWO_PLACES });
    t.after(() => world.app.stop());
    const device = await create(world, BREST);
    const content = await get(world, { location: device.external_id }, language);
    assert.deepEqual(validateWidgetContent(content), []);
    assert.ok(content.components.length <= 8);
    assert.ok(ofType(content, 'text').length <= 2);
    const ids = new Set(device.features.map((feature) => feature.external_id));
    const tiles = ofType(content, 'value');
    assert.equal(tiles.length, 2, 'level and range');
    for (const tile of tiles) {
      assert.ok(ids.has(tile.device_feature), tile.device_feature);
    }
    const [chart] = ofType(content, 'chart');
    assert.ok(chart.series[0].points.length > 100 && chart.series[0].points.length <= 300);
    assert.ok(chart.annotations.length >= 3 && chart.annotations.length <= 8);
    assert.ok(chart.annotations.every((a) => a.label.length <= 16));
    assert.equal(chart.now_marker, true);
    const [status] = ofType(content, 'status');
    assert.equal(status.items.length, 6, 'four tides and two thresholds');
    assert.ok(status.items.every((item) => item.value.length <= 40 && item.label.length <= 40));
    const [button] = ofType(content, 'button');
    assert.equal(button.link.url, 'https://www.worldtides.info');
  });
}

test('the name given in Gladys, and the parts the user hides', async (t) => {
  const world = await createWorld({ config: TWO_PLACES });
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  world.gladys.devices.find((d) => d.external_id === device.external_id).name = 'Port';
  const content = await get(world, { location: device.external_id, hide: HIDE_OPTIONS });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text, /^Port · /);
  assert.deepEqual(
    content.components.map((c) => c.type),
    ['text', 'text', 'value', 'value'],
  );
  const noTides = await get(world, { location: device.external_id, hide: ['tides'] });
  assert.equal(ofType(noTides, 'status')[0].items.length, 2);
});

test('without a setting: the first created place; a place with one threshold', async (t) => {
  const world = await createWorld({ config: TWO_PLACES });
  t.after(() => world.app.stop());
  const empty = await get(world);
  assert.match(empty.components[0].text, /No place followed yet/);
  await create(world, DAKAR);
  assert.ok(world.fake.widgetRefreshes.includes('next_tides'), 'refreshed at creation');
  const content = await get(world, {}, 'fr');
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text, /^Marée Dakar/);
  assert.equal(content.components[1].text, 'WorldTides · hauteurs au-dessus de MSL');
  const items = ofType(content, 'status')[0].items;
  assert.equal(items.length, 5, 'no lower threshold for Dakar');
  assert.equal(items[4].label, 'Au-dessus de 6,00 m');
  assert.equal(items[4].value, '–', 'never reached at Dakar');
});

test('waiting for the first predictions', async (t) => {
  const world = await createWorld({ config: { api_key: KEY, locations: placeLine(BREST) } });
  t.after(() => world.app.stop());
  world.api.down = 'network';
  await create(world, BREST);
  const content = await get(world);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.ok(content.components.some((c) => c.text === 'Waiting for the WorldTides predictions.'));
});

test('a place no longer followed', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const device = await create(world, BREST);
  await world.fake.configUpdated({ ...BASE_CONFIG, locations: placeLine(DAKAR) });
  await tick(world, 1);
  const content = await get(world, { location: device.external_id });
  assert.equal(content.components[0].text, 'This place is no longer followed.');
});
