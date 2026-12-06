// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `next_tides`, for one
// place (the setting, else the first created one):
//   - heading: the place name in Gladys and the trend; caption: the source and
//     the datum of the heights;
//   - live tiles bound to the device features: water level and tidal range;
//   - chart: the level from 2 hours ago to 22 hours ahead (interpolated), the
//     high and low tides as annotations ("5:39 PM 1.80"), a "now" marker;
//   - status: the next four tides, and the next crossings of the thresholds;
//   - a button to worldtides.info (the source, as its terms ask).
// The chart, the tides, the thresholds and the button can be hidden (setting
// `hide`). Budget: 2 texts, 2 tiles, 1 chart, 1 status, 1 button (7 components).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { placeIdOf, placeIds } from './devices.js';
import {
  formatDayTime,
  formatNumber,
  formatHeight,
  formatTime,
  heightUnit,
  tideName,
  toUnit,
  trendName,
} from './messages.js';
import { WIDGET_KEY } from './monitor.js';
import { HOUR, MINUTE, crossings, series } from './tides.js';
import { SITE } from './worldtides.js';

export const TTL_SECONDS = 300;
export const HIDE_OPTIONS = ['chart', 'tides', 'thresholds', 'link'];
const MAX_TIDES = 4;
const MAX_STATUS_TEXT = 40;
const MAX_ANNOTATION = 16;

export const TEXT = {
  empty: {
    en: 'No place followed yet: fill in the configuration of the WorldTides integration, then create the devices in the Discover tab.',
    fr: "Aucun lieu suivi pour l'instant : remplissez la configuration de l'intégration WorldTides, puis créez les appareils dans l'onglet Découverte.",
    de: 'Noch kein Ort verfolgt: Fülle die Konfiguration der Integration WorldTides aus und lege dann die Geräte im Tab „Entdecken“ an.',
    es: 'Aún no se sigue ningún lugar: rellene la configuración de la integración WorldTides y, después, cree los dispositivos en la pestaña Descubrir.',
  },
  gone: {
    en: 'This place is no longer followed.',
    fr: "Ce lieu n'est plus suivi.",
    de: 'Dieser Ort wird nicht mehr verfolgt.',
    es: 'Este lugar ya no se sigue.',
  },
  waiting: {
    en: 'Waiting for the WorldTides predictions.',
    fr: 'En attente des prédictions de WorldTides.',
    de: 'Warte auf die Vorhersagen von WorldTides.',
    es: 'Esperando las predicciones de WorldTides.',
  },
  level: { en: 'Level', fr: 'Hauteur', de: 'Stand', es: 'Nivel' },
  range: { en: 'Range', fr: 'Marnage', de: 'Tidenhub', es: 'Carrera' },
  curve: {
    en: 'Water level',
    fr: "Hauteur d'eau",
    de: 'Wasserstand',
    es: 'Nivel del agua',
  },
  above: {
    en: 'Above',
    fr: 'Au-dessus de',
    de: 'Über',
    es: 'Por encima de',
  },
  below: {
    en: 'Below',
    fr: 'Sous',
    de: 'Unter',
    es: 'Por debajo de',
  },
  source: {
    en: 'WorldTides · heights above {datum}',
    fr: 'WorldTides · hauteurs au-dessus de {datum}',
    de: 'WorldTides · Höhen über {datum}',
    es: 'WorldTides · alturas sobre {datum}',
  },
  site: {
    en: 'WorldTides',
    fr: 'WorldTides',
    de: 'WorldTides',
    es: 'WorldTides',
  },
};

const t = (entry, language) => entry[language] ?? entry.en;
const clip = (value, max = MAX_STATUS_TEXT) =>
  value.length <= max ? value : `${value.slice(0, max - 1)}…`;

/** The name the user gave the device in Gladys, else the place name. */
function nameOf(monitor, id, place) {
  const ids = placeIds(monitor.gladys, id);
  const device = (monitor.gladys.devices ?? []).find((d) => d.external_id === ids.device);
  return device?.name || place.name;
}

function placeContent(monitor, id, language, hidden) {
  const now = monitor.now();
  const imperial = monitor.config.imperial;
  const view = monitor.view(id, now);
  const ids = placeIds(monitor.gladys, id);
  const created = new Set(
    (monitor.devices.get(id)?.features ?? []).map((feature) => feature.external_id),
  );
  const name = nameOf(monitor, id, view.place);
  const heading = view.trend ? `${name} · ${trendName(view.trend, language)}` : name;
  const components = [
    { type: 'text', variant: 'heading', text: clip(heading) },
    {
      type: 'text',
      variant: 'caption',
      text: t(TEXT.source, language).replace('{datum}', view.datum),
    },
  ];
  for (const [key, label] of [
    ['level', TEXT.level],
    ['tide_range', TEXT.range],
  ]) {
    if (created.has(ids[key])) {
      components.push({ type: 'value', label: t(label, language), device_feature: ids[key] });
    }
  }
  const from = now - 2 * HOUR;
  const to = now + 22 * HOUR;
  const points = hidden.has('chart') ? [] : series(view.extremes, from, to, 12 * MINUTE);
  if (points.length > 1) {
    components.push({
      type: 'chart',
      chart_type: 'area',
      title: t(TEXT.curve, language),
      unit: heightUnit(imperial),
      series: [
        {
          name: t(TEXT.curve, language),
          points: points.map((point) => ({
            t: new Date(point.at).toISOString(),
            v: toUnit(point.height, imperial),
          })),
        },
      ],
      annotations: view.extremes
        .filter((tide) => tide.at >= from && tide.at <= to)
        .slice(0, 8)
        .map((tide) => ({
          t: new Date(tide.at).toISOString(),
          value: toUnit(tide.height, imperial),
          // The chart carries the unit: "10:39 PM -1.25" fits the 16 characters.
          label: clip(
            `${formatTime(tide.at, language)} ${formatNumber(toUnit(tide.height, imperial), language)}`,
            MAX_ANNOTATION,
          ),
          color: tide.type === 'H' ? WIDGET_COLORS.PRIMARY : WIDGET_COLORS.INFO,
        })),
      now_marker: true,
    });
  }
  const items = [];
  if (!hidden.has('tides')) {
    items.push(
      ...view.extremes
        .filter((tide) => tide.at > now)
        .slice(0, MAX_TIDES)
        .map((tide) => ({
          label: tideName(tide.type, language),
          value: clip(
            `${formatDayTime(tide.at, language)} · ${formatHeight(tide.height, language, imperial)}`,
          ),
          icon: tide.type === 'H' ? 'arrow-up' : 'arrow-down',
          color: WIDGET_COLORS.NEUTRAL,
        })),
    );
  }
  if (!hidden.has('thresholds') && view.place) {
    for (const direction of ['above', 'below']) {
      const metres = monitor.threshold(view.place, direction);
      if (metres === null) {
        continue;
      }
      const next = crossings(view.extremes, metres, direction).find((at) => at > now);
      const level = formatHeight(metres, language, imperial);
      items.push({
        label: `${t(TEXT[direction], language)} ${level}`,
        value: next ? clip(formatDayTime(next, language)) : '–',
        icon: direction === 'above' ? 'trending-up' : 'trending-down',
        color: next && next - now <= 6 * HOUR ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
      });
    }
  }
  if (items.length > 0) {
    components.push({ type: 'status', items });
  } else if (view.extremes.length === 0) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.waiting, language) });
    components.splice(1, 1);
  }
  if (!hidden.has('link')) {
    components.push({
      type: 'button',
      label: t(TEXT.site, language),
      icon: 'external-link',
      link: { url: SITE },
    });
  }
  return components;
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(monitor, { settings, language = 'en' } = {}) {
      const lang = TEXT.empty[language] ? language : 'en';
      const body = (entry) => [{ type: 'text', variant: 'body', text: t(entry, lang) }];
      const chosen = typeof settings?.location === 'string' ? settings.location : null;
      const hidden = new Set(Array.isArray(settings?.hide) ? settings.hide : []);
      const created = monitor.created();
      let id = null;
      if (chosen) {
        id = placeIdOf(monitor.gladys, chosen);
        if (!id || !created.some((place) => place.id === id)) {
          return { ttl_seconds: TTL_SECONDS, components: body(TEXT.gone) };
        }
      } else if (created.length > 0) {
        id = created[0].id;
      } else {
        return { ttl_seconds: TTL_SECONDS, components: body(TEXT.empty) };
      }
      return { ttl_seconds: TTL_SECONDS, components: placeContent(monitor, id, lang, hidden) };
    },
  },
};
