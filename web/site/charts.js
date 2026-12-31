// The page's three charts, drawn as SVG without a library.
import { formatCompact, formatCount, formatPercent } from './format.js';
import { UNITS } from './settings.js';
import { formatDuration, inUnit } from './words.js';

// ---- Pure helpers ---------------------------------------------------------

/** The 1, 2 or 5 times a power of ten that splits `span` into about `count` parts. */
export function tickStep(span, count) {
  if (!(span > 0) || !(count > 0)) return 1;
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const ratio = rough / power;
  const factor = ratio < 1.5 ? 1 : ratio < 3.5 ? 2 : ratio < 7.5 ? 5 : 10;
  return factor * power;
}

/** Round tick values from 0 to `max`, never past `max`. */
export function ticksUpTo(max, count) {
  const step = tickStep(max, count);
  const last = Math.floor(max / step + 1e-9);
  return Array.from({ length: last + 1 }, (_, i) => roundTo(i * step, step));
}

/** Round tick values from 0 to the first one that is at least `max`. */
export function ticksCovering(max, count) {
  if (!(max > 0)) return [0, 1];
  const step = tickStep(max, count);
  const last = Math.ceil(max / step - 1e-9);
  return Array.from({ length: last + 1 }, (_, i) => roundTo(i * step, step));
}

/** One label per tick, all in the same style and with the same decimals. */
export function tickLabels(ticks) {
  const largest = ticks.at(-1);
  if (largest >= 10_000) return ticks.map(formatCompact);
  if (ticks.length < 2) return ticks.map(String);
  const decimals = decimalsOf(ticks[1] - ticks[0]);
  return ticks.map((tick) => (decimals ? tick.toFixed(decimals) : formatCount(tick)));
}

export function linearScale(domainStart, domainEnd, rangeStart, rangeEnd) {
  const span = domainEnd - domainStart || 1;
  return (value) => rangeStart + ((value - domainStart) / span) * (rangeEnd - rangeStart);
}

/** The index in 0..count-1 nearest to `fraction` of the way along. */
export function nearestIndex(fraction, count) {
  return Math.max(0, Math.min(count - 1, Math.round(fraction * (count - 1))));
}

/**
 * The share of all customers still waiting at each edge of the histogram's bins. At 0 that
 * is everyone who had to wait at all; at the last edge, the longest wait, it is nobody.
 */
export function stillWaiting({ waitHistogram, waitedFraction, customers }) {
  const shares = new Float64Array(waitHistogram.length + 1);
  let beyond = 0;
  for (let i = waitHistogram.length - 1; i > 0; i--) {
    beyond += waitHistogram[i];
    shares[i] = beyond / customers;
  }
  shares[0] = waitedFraction;
  return shares;
}

/** Reads evenly spaced `values` over 0..`end` at `x`, between two points on the line that joins them; null past the end. */
export function valueAt(values, end, x) {
  if (x > end) return null;
  const position = (x / end) * (values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(position));
  return values[i] + (values[i + 1] - values[i]) * (position - i);
}

function decimalsOf(step) {
  return Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
}

function roundTo(value, step) {
  return Number(value.toFixed(Math.min(100, decimalsOf(step))));
}

// ---- SVG ------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';

export function svgElement(name, attributes = {}, text) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

const linePath = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

const PLOT_HEIGHT = 210;
const TOP = 30; // room for the y-axis title
const BOTTOM = 46; // room for tick labels and the x-axis title
const TICK_CHARACTER = 7;

/**
 * Keeps one chart drawn inside `host`: redraws when the size changes, and shows
 * a readout for the value under the pointer or, from the keyboard, the value
 * chosen with the arrow keys.
 */
function createPlot(host) {
  let spec = null;
  let frame = null;
  let active = null;

  const canvas = document.createElement('div');
  canvas.className = 'plot-canvas';
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  const spoken = document.createElement('p');
  spoken.className = 'visually-hidden';
  spoken.setAttribute('aria-live', 'polite');
  host.append(canvas, tip, spoken);
  host.tabIndex = 0;
  host.setAttribute('role', 'group');
  host.setAttribute('aria-roledescription', 'chart');

  function draw() {
    const width = host.clientWidth;
    if (!spec || !width) return;
    frame = drawFrame(spec, width);
    spec.marks(frame);
    frame.cursor = svgElement('g', { class: 'cursor' });
    frame.svg.append(frame.cursor);
    canvas.replaceChildren(frame.svg);
    if (active !== null) show(active);
  }

  function show(index, { speak = false } = {}) {
    active = index;
    const x = frame.x(spec.position(index));
    frame.cursor.replaceChildren(...spec.highlight(frame, index));
    const { title, rows } = spec.readout(index);
    const heading = document.createElement('p');
    heading.textContent = title;
    tip.replaceChildren(heading, ...rows.map(tipRow));
    tip.hidden = false;
    const left = x + 14 + tip.offsetWidth > frame.width ? x - 14 - tip.offsetWidth : x + 14;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${TOP}px`;
    if (speak) spoken.textContent = `${title}: ${rows.map((row) => `${row.value} ${row.label}`).join(', ')}`;
  }

  function hide() {
    active = null;
    tip.hidden = true;
    frame?.cursor.replaceChildren();
  }

  host.addEventListener('pointermove', (event) => {
    if (!frame) return;
    const x = event.clientX - host.getBoundingClientRect().left;
    const fraction = (x - frame.left) / (frame.right - frame.left);
    show(spec.indexAt(Math.max(0, Math.min(1, fraction))));
  });
  host.addEventListener('pointerleave', hide);
  host.addEventListener('blur', hide);
  host.addEventListener('keydown', (event) => {
    if (!frame) return;
    const last = spec.count - 1;
    const from = active ?? -1;
    const page = Math.ceil(spec.count / 10);
    const target = {
      ArrowRight: from + 1,
      ArrowLeft: active === null ? last : from - 1,
      PageDown: from + page,
      PageUp: from - page,
      Home: 0,
      End: last,
    }[event.key];
    if (event.key === 'Escape') hide();
    if (target === undefined) return;
    event.preventDefault();
    show(Math.max(0, Math.min(last, target)), { speak: true });
  });
  new ResizeObserver(draw).observe(host);

  return {
    render(next) {
      spec = next;
      host.setAttribute('aria-label', `${next.name}. ${next.summary} Use the arrow keys to read values.`);
      hide();
      draw();
    },
  };
}

function tipRow({ value, label, key }) {
  const row = document.createElement('p');
  if (key) {
    const mark = document.createElement('span');
    mark.className = `tip-key ${key}`;
    row.append(mark);
  }
  const strong = document.createElement('strong');
  strong.textContent = value;
  row.append(strong, ` ${label}`);
  return row;
}

function drawFrame({ xMax, yMax, yPercent, xTitle, yTitle }, width) {
  const yTicks = yPercent ? [0, 0.25, 0.5, 0.75, 1] : ticksCovering(yMax, 4);
  const yLabels = yPercent ? yTicks.map((tick) => `${tick * 100}%`) : tickLabels(yTicks);
  const left = Math.max(...yLabels.map((label) => label.length)) * TICK_CHARACTER + (yPercent ? 16 : 10);
  const right = width - 14;
  const bottom = TOP + PLOT_HEIGHT;
  const x = linearScale(0, xMax, left, right);
  const y = linearScale(0, yTicks.at(-1), bottom, TOP);
  const svg = svgElement('svg', { width, height: bottom + BOTTOM, 'aria-hidden': 'true' });

  yTicks.forEach((tick, i) => {
    svg.append(
      svgElement('line', { class: tick === 0 ? 'baseline' : 'grid', x1: left, x2: right, y1: y(tick), y2: y(tick) }),
      svgElement('text', { class: 'tick', x: left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, yLabels[i]),
    );
  });
  const xTicks = ticksUpTo(xMax, Math.max(2, Math.floor((right - left) / 80)));
  tickLabels(xTicks).forEach((label, i) => {
    // A label centred on the last tick would run off the edge.
    const overflow = x(xTicks[i]) + (label.length * TICK_CHARACTER) / 2 > width;
    svg.append(
      svgElement('line', { class: 'baseline', x1: x(xTicks[i]), x2: x(xTicks[i]), y1: bottom, y2: bottom + 4 }),
      svgElement(
        'text',
        { class: 'tick', x: overflow ? width : x(xTicks[i]), y: bottom + 18, 'text-anchor': overflow ? 'end' : 'middle' },
        label,
      ),
    );
  });
  svg.append(
    svgElement('text', { class: 'axis-title', x: 0, y: 12 }, yTitle),
    svgElement('text', { class: 'axis-title', x: right, y: bottom + 38, 'text-anchor': 'end' }, xTitle),
  );
  return { svg, width, left, right, top: TOP, bottom, x, y };
}

const crosshair = ({ top, bottom }, x) => svgElement('line', { class: 'crosshair', x1: x, x2: x, y1: top, y2: bottom });
const dot = (x, y, key) => svgElement('circle', { class: `dot ${key}`, cx: x, cy: y, r: 4.5 });

/**
 * Where to write a reference line's label, at the right end of the line: just above
 * or just below both the line and the data there, whichever is closer to the line.
 */
export function referenceLabelY(lineY, labelLeft, points) {
  const heights = [lineY, ...points.filter(([x]) => x >= labelLeft).map(([, y]) => y)];
  const above = Math.min(...heights) - 7;
  const below = Math.max(...heights) + 17;
  return lineY - above <= below - lineY ? above : below;
}

/** A group whose marks are cut off at the edges of the plot. */
function clipped({ svg, left, right, top, bottom }, id) {
  const clip = svgElement('clipPath', { id });
  clip.append(svgElement('rect', { x: left, y: top - 2, width: right - left, height: bottom - top + 4 }));
  const group = svgElement('g', { 'clip-path': `url(#${id})` });
  svg.append(clip, group);
  return group;
}

// ---- The three charts -----------------------------------------------------
//
// Times come in the engine's own numbers, in `unit`; `shown` is the unit of the axis.
// `baseline` is an earlier run in the same unit, or null.

export function waitsSummary(result, unit, shown) {
  const { histogramMax, waitedFraction } = result;
  if (waitedFraction === 0) return 'Nobody waited in this run.';
  const shares = stillWaiting(result);
  const edge = shares.findIndex((share) => share <= 0.1);
  const none = waitedFraction === 1 ? 'Every customer had to wait.' : `${formatPercent(1 - waitedFraction)} of customers did not wait at all.`;
  if (edge === 0) return `${none} The longest wait was ${formatDuration(histogramMax, unit, shown)}.`;
  const by = formatDuration((histogramMax * edge) / (shares.length - 1), unit, shown);
  return `${none} ${formatPercent(shares[edge])} waited ${by} or longer.`;
}

export function createWaitsChart(host) {
  const plot = createPlot(host);
  return (result, { unit, shown, baseline, earlierName }) => {
    const shares = stillWaiting(result);
    const earlier = baseline && stillWaiting(baseline);
    const count = shares.length;
    const end = inUnit(result.histogramMax, unit, shown);
    const earlierEnd = baseline && inUnit(baseline.histogramMax, unit, shown);
    const waitAt = (i) => (end * i) / (count - 1);
    plot.render({
      name: 'Share of customers still waiting, by time since joining the line',
      summary: waitsSummary(result, unit, shown),
      xMax: end,
      yPercent: true,
      xTitle: `Time since joining the line (${UNITS[shown].short})`,
      yTitle: 'Share of customers still waiting',
      count,
      position: waitAt,
      indexAt: (fraction) => nearestIndex(fraction, count),
      marks(frame) {
        const { svg, x, y, left, right, bottom } = frame;
        const line = linePath(Array.from(shares, (share, i) => [x(waitAt(i)), y(share)]));
        svg.append(svgElement('path', { class: 'area waiting', d: `${line}L${right} ${bottom}L${left} ${bottom}Z` }));
        if (earlier) {
          const points = Array.from(earlier, (share, i) => [x((earlierEnd * i) / (count - 1)), y(share)]);
          clipped(frame, 'waits-clip').append(svgElement('path', { class: 'line earlier', d: linePath(points) }));
        }
        svg.append(svgElement('path', { class: 'line waiting', d: line }));
      },
      highlight(frame, i) {
        const x = frame.x(waitAt(i));
        return [crosshair(frame, x), dot(x, frame.y(shares[i]), 'waiting')];
      },
      readout(i) {
        const rows = [{ value: formatPercent(shares[i]), label: 'of customers still waiting', key: 'waiting' }];
        if (earlier) {
          rows.push({ value: formatPercent(valueAt(earlier, earlierEnd, waitAt(i)) ?? 0), label: `in ${earlierName}`, key: 'earlier' });
        }
        return { title: `After ${formatDuration(waitAt(i), shown, shown)} in line`, rows };
      },
    });
  };
}

export function inSystemSummary({ inSystem, endTime }, unit, shown) {
  const busiest = indexOfMaximum(inSystem);
  const time = (endTime * busiest) / (inSystem.length - 1);
  return (
    `The most customers seen at once was ${formatCount(inSystem[busiest])}, waiting or being served, ` +
    `after ${formatDuration(time, unit, shown)}. The chart looks at ${inSystem.length} evenly spaced moments, ` +
    'so it can miss a short peak. Arrivals stop with the last customer, so the line always empties at the end.'
  );
}

export function indexOfMaximum(values) {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
  return best;
}

/** Customers in the system: the part below `servers` is being served, the rest waits. */
export function createInSystemChart(host) {
  const plot = createPlot(host);
  return (result, { unit, shown, servers, moment }) => {
    const { inSystem } = result;
    const count = inSystem.length;
    const end = inUnit(result.endTime, unit, shown);
    const timeAt = (i) => (end * i) / (count - 1);
    plot.render({
      name: 'Customers waiting or being served, over simulated time',
      summary: inSystemSummary(result, unit, shown),
      xMax: end,
      yMax: Math.max(servers, ...inSystem),
      xTitle: `Simulated time (${UNITS[shown].short})`,
      yTitle: 'Customers, waiting or being served',
      count,
      position: timeAt,
      indexAt: (fraction) => nearestIndex(fraction, count),
      marks(frame) {
        const { svg, x, y, left, right, top, bottom } = frame;
        const line = linePath(Array.from(inSystem, (n, i) => [x(timeAt(i)), y(n)]));
        const area = `${line}L${right} ${bottom}L${left} ${bottom}Z`;
        const level = y(servers);
        [
          ['waiting', top - 4, level - top + 4],
          ['serving', level, bottom - level + 2],
        ].forEach(([key, from, height]) => {
          const clip = svgElement('clipPath', { id: `in-system-${key}` });
          clip.append(svgElement('rect', { x: left - 2, y: from, width: right - left + 4, height }));
          const group = svgElement('g', { 'clip-path': `url(#in-system-${key})` });
          group.append(svgElement('path', { class: `area ${key}`, d: area }), svgElement('path', { class: `line thin ${key}`, d: line }));
          svg.append(clip, group);
        });
        const momentX = x(timeAt(moment));
        svg.append(svgElement('line', { class: 'marker', x1: momentX, x2: momentX, y1: top, y2: bottom }), dot(momentX, y(inSystem[moment]), 'moment-dot'));
      },
      highlight(frame, i) {
        const x = frame.x(timeAt(i));
        return [crosshair(frame, x), dot(x, frame.y(inSystem[i]), inSystem[i] > servers ? 'waiting' : 'serving')];
      },
      readout: (i) => ({
        title: `After ${formatDuration(timeAt(i), shown, shown)}`,
        rows: [
          { value: formatCount(Math.max(0, inSystem[i] - servers)), label: 'waiting', key: 'waiting' },
          { value: formatCount(Math.min(servers, inSystem[i])), label: 'being served', key: 'serving' },
        ],
      }),
    });
  };
}

export function runningMeanSummary({ runningMeanWait, customers }, steadyMeanWait, unit) {
  const last = runningMeanWait.at(-1);
  const measured = `Each point is the average wait of all customers up to that one. After ${formatCount(customers)} customers it is ${formatDuration(last, unit)}`;
  if (steadyMeanWait === null) return `${measured}. In an overloaded queue it never settles.`;
  return `${measured}; in theory it settles at ${formatDuration(steadyMeanWait, unit)}.`;
}

/** Whether both runs' averages can share one scale without flattening this run's line. */
export function shareScale(result, baseline) {
  return Math.max(...baseline.runningMeanWait) <= 2.5 * Math.max(...result.runningMeanWait);
}

export function createRunningMeanChart(host) {
  const plot = createPlot(host);
  return (result, { unit, shown, baseline, earlierName, steadyMeanWait }) => {
    const { customers } = result;
    const means = result.runningMeanWait.map((mean) => inUnit(mean, unit, shown));
    const steady = steadyMeanWait === null ? null : inUnit(steadyMeanWait, unit, shown);
    const count = means.length;
    const customersAt = (i, total = customers) => Math.ceil((total * (i + 1)) / count);
    const own = Math.max(...means, (steady ?? 0) * 1.15); // headroom keeps the label inside the plot
    const earlier = baseline && shareScale(result, baseline) && {
      means: baseline.runningMeanWait.map((mean) => inUnit(mean, unit, shown)),
      customers: baseline.customers,
    };
    plot.render({
      name: 'The average wait as customers add up',
      summary: runningMeanSummary(result, steadyMeanWait, unit),
      xMax: customers,
      yMax: earlier ? Math.max(own, ...earlier.means) : own,
      xTitle: 'Customers counted so far',
      yTitle: `Average wait (${UNITS[shown].short})`,
      count,
      position: (i) => customersAt(i),
      indexAt: (fraction) => Math.max(0, Math.min(count - 1, Math.round(fraction * count) - 1)),
      marks(frame) {
        const { svg, x, y } = frame;
        const points = Array.from(means, (mean, i) => [x(customersAt(i)), y(mean)]);
        const line = [svgElement('path', { class: 'line waiting', d: linePath(points) }), dot(...points.at(-1), 'waiting')];
        if (earlier) {
          const before = Array.from(earlier.means, (mean, i) => [x(customersAt(i, earlier.customers)), y(mean)]);
          clipped(frame, 'means-clip').append(svgElement('path', { class: 'line earlier', d: linePath(before) }));
        }
        if (steady === null) {
          svg.append(...line);
          return;
        }
        const level = y(steady);
        const label = `In theory ${formatDuration(steadyMeanWait, unit)}`;
        const labelRight = frame.right - 10;
        const labelY = referenceLabelY(level, labelRight - label.length * TICK_CHARACTER, points);
        svg.append(
          svgElement('line', { class: 'reference', x1: frame.left, x2: frame.right, y1: level, y2: level }),
          ...line,
          svgElement('text', { class: 'reference-label', x: labelRight, y: labelY, 'text-anchor': 'end' }, label),
        );
      },
      highlight(frame, i) {
        const x = frame.x(customersAt(i));
        return [crosshair(frame, x), dot(x, frame.y(means[i]), 'waiting')];
      },
      readout(i) {
        const rows = [{ value: formatDuration(means[i], shown), label: 'average wait', key: 'waiting' }];
        if (earlier && customersAt(i) <= earlier.customers) {
          const j = Math.max(0, Math.round((customersAt(i) / earlier.customers) * count) - 1);
          rows.push({ value: formatDuration(earlier.means[j], shown), label: `in ${earlierName}`, key: 'earlier' });
        }
        if (steady !== null) rows.push({ value: formatDuration(steady, shown), label: 'in theory' });
        return { title: `First ${formatCount(customersAt(i))} customers`, rows };
      },
    });
  };
}
