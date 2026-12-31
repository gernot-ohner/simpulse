// Number formatting shared by the page and its charts.

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export const formatCount = (value) => whole.format(value);
export const formatCompact = (value) => compact.format(value);

/** A measured quantity, with about three significant digits. */
export function formatQuantity(value) {
  if (!Number.isFinite(value)) return '–';
  const size = Math.abs(value);
  if (size === 0) return '0';
  if (size < 0.0001) return value.toExponential(1);
  if (size < 0.1) return value.toFixed(4);
  if (size < 1) return value.toFixed(3);
  if (size < 100) return value.toFixed(2);
  if (size < 1000) return value.toFixed(1);
  return whole.format(value);
}

/** A share of a whole. Only exactly none and exactly all read as 0% and 100%. */
export function formatPercent(fraction) {
  if (fraction > 0 && fraction < 0.0005) return '<0.1%';
  if (fraction < 1 && fraction >= 0.9995) return '>99.9%';
  return `${(fraction * 100).toFixed(1)}%`;
}

export function formatMilliseconds(ms) {
  return ms < 10 ? ms.toFixed(1) : whole.format(ms);
}
