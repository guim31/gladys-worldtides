// -----------------------------------------------------------------------------
// Tide arithmetic, pure functions on the high and low tides of WorldTides,
// `{ at, height, type: 'H' | 'L' }` (epoch milliseconds, metres above the
// datum). The level in between is the cosine interpolation of the tide tables:
// exact at the high and low tides, a few centimetres off in between. Asking
// WorldTides for the heights too would cost a second credit per request.
// -----------------------------------------------------------------------------

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const TIDE_TYPES = { H: 'high', L: 'low' };

/** The level between two extremes (the curve of a semi-diurnal tide). */
export function cosineLevel(previous, next, at) {
  const phase = (Math.PI * (at - previous.at)) / (next.at - previous.at);
  return (
    (previous.height + next.height) / 2 + ((previous.height - next.height) / 2) * Math.cos(phase)
  );
}

/** Index of the first extreme after `at` (strictly), or -1. */
const nextIndex = (extremes, at) => extremes.findIndex((tide) => tide.at > at);

/** The level at `at`; null when the extremes do not surround that instant. */
export function levelAt(extremes = [], at) {
  const index = nextIndex(extremes, at);
  if (index <= 0) {
    return null;
  }
  return cosineLevel(extremes[index - 1], extremes[index], at);
}

/** The next tide after `at`, of a type ('H', 'L') or of any; null if unknown. */
export function nextTide(extremes = [], at, type = null) {
  return extremes.find((tide) => tide.at > at && (type === null || tide.type === type)) ?? null;
}

/** The last tide at or before `at`; null if unknown. */
export function previousTide(extremes = [], at) {
  return extremes.findLast((tide) => tide.at <= at) ?? null;
}

/** 'rising' before a high tide, 'falling' before a low tide, null if unknown. */
export function trendAt(extremes = [], at) {
  const next = nextTide(extremes, at);
  if (!next) {
    return null;
  }
  return next.type === 'H' ? 'rising' : 'falling';
}

/**
 * The tidal range of the next high tide: its height minus the height of the
 * low tide just before it. Null when one of them is not known.
 */
export function rangeAt(extremes = [], at) {
  const index = extremes.findIndex((tide) => tide.at > at && tide.type === 'H');
  if (index <= 0 || extremes[index - 1].type !== 'L') {
    return null;
  }
  return extremes[index].height - extremes[index - 1].height;
}

/** Whole minutes from `from` to `to`, rounded (0 at the minute of the tide). */
export const minutesBetween = (from, to) => Math.max(0, Math.round((to - from) / MINUTE));

/**
 * The instants the level crosses `level`: upwards (`direction` 'above') or
 * downwards ('below'), solved exactly on the cosine curve between each pair of
 * extremes (monotonic on each half cycle).
 * @returns {number[]} epoch milliseconds, sorted
 */
export function crossings(extremes = [], level, direction) {
  const found = [];
  for (let i = 1; i < extremes.length; i += 1) {
    const a = extremes[i - 1];
    const b = extremes[i];
    const crosses =
      direction === 'above'
        ? a.height < level && level <= b.height
        : a.height > level && level >= b.height;
    if (!crosses || b.at <= a.at) {
      continue;
    }
    const middle = (a.height + b.height) / 2;
    const amplitude = (a.height - b.height) / 2;
    const ratio = Math.min(1, Math.max(-1, (level - middle) / amplitude));
    const fraction = Math.acos(ratio) / Math.PI;
    found.push(Math.round(a.at + fraction * (b.at - a.at)));
  }
  return found;
}

/** The level every `stepMs` from `from` to `to`, for a chart (gaps left out). */
export function series(extremes, from, to, stepMs = 12 * MINUTE) {
  const points = [];
  for (let at = from; at <= to; at += stepMs) {
    const height = levelAt(extremes, at);
    if (height !== null) {
      points.push({ at, height });
    }
  }
  return points;
}
