// The page's three charts, drawn as SVG without a library.
import { formatCompact, formatCount, formatPercent, formatQuantity } from './format.js';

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

function drawFrame({ xMax, yMax, xTitle, yTitle }, width) {
  const yTicks = ticksCovering(yMax, 4);
  const yLabels = tickLabels(yTicks);
  const left = Math.max(...yLabels.map((label) => label.length)) * TICK_CHARACTER + 10;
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
  const xTicks = ticksUpTo(xMax, Math.max(2, Math.floor((right - left) / 105)));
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

// ---- The three charts -----------------------------------------------------

export function histogramSummary({ waitHistogram, histogramMax, customers, waitedFraction }) {
  const width = histogramMax / waitHistogram.length;
  let seen = 0;
  let bins = 0;
  while (bins < waitHistogram.length && seen < 0.9 * customers) seen += waitHistogram[bins++];
  const most = `${formatPercent(seen / customers)} of customers waited no longer than ${formatQuantity(bins * width)}.`;
  if (waitedFraction === 1) return `${most} Every customer had to wait.`;
  return `${most} The first bar includes the ${formatPercent(1 - waitedFraction)} who did not wait at all.`;
}

export function createHistogram(host) {
  const plot = createPlot(host);
  return (result) => {
    const { waitHistogram, histogramMax, customers } = result;
    const count = waitHistogram.length;
    const binWidth = histogramMax / count;
    const bar = (frame, i) => {
      const slotLeft = frame.x(i * binWidth);
      const slot = frame.x((i + 1) * binWidth) - slotLeft;
      const width = Math.min(24, slot - 2);
      const left = slotLeft + (slot - width) / 2;
      const height = frame.bottom - frame.y(waitHistogram[i]);
      const r = Math.min(4, width / 2, height);
      return (
        `M${left} ${frame.bottom}v${-(height - r)}q0 ${-r} ${r} ${-r}` +
        `h${width - 2 * r}q${r} 0 ${r} ${r}v${height - r}z`
      );
    };
    plot.render({
      name: 'Histogram of waiting times',
      summary: histogramSummary(result),
      xMax: histogramMax,
      yMax: Math.max(...waitHistogram),
      xTitle: 'Wait (time units)',
      yTitle: 'Customers',
      count,
      position: (i) => (i + 0.5) * binWidth,
      indexAt: (fraction) => Math.min(count - 1, Math.floor(fraction * count)),
      marks(frame) {
        for (let i = 0; i < count; i++) {
          if (waitHistogram[i] > 0) frame.svg.append(svgElement('path', { class: 'bar waiting', d: bar(frame, i) }));
        }
      },
      highlight(frame, i) {
        const left = frame.x(i * binWidth);
        const band = svgElement('rect', {
          class: 'band-highlight',
          x: left,
          y: frame.top,
          width: frame.x((i + 1) * binWidth) - left,
          height: frame.bottom - frame.top,
        });
        return [band];
      },
      readout: (i) => ({
        title: `Wait ${formatQuantity(i * binWidth)} to ${formatQuantity((i + 1) * binWidth)}`,
        rows: [{ value: formatCount(waitHistogram[i]), label: `customers (${formatPercent(waitHistogram[i] / customers)})` }],
      }),
    });
  };
}

export function inSystemSummary({ inSystem, endTime }) {
  const busiest = indexOfMaximum(inSystem);
  const time = (endTime * busiest) / (inSystem.length - 1);
  return (
    `Read at ${inSystem.length} evenly spaced times. The most seen was ` +
    `${formatCount(inSystem[busiest])}, at time ${formatQuantity(time)}.`
  );
}

export function indexOfMaximum(values) {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[best]) best = i;
  return best;
}

let clipCount = 0;

/** Customers in the system: the part below `servers` is being served, the rest waits. */
export function createInSystemChart(host) {
  const plot = createPlot(host);
  const clipId = `in-service-${++clipCount}`;
  return (result, servers, moment) => {
    const { inSystem, endTime } = result;
    const count = inSystem.length;
    const timeAt = (i) => (endTime * i) / (count - 1);
    plot.render({
      name: 'Customers in the system over simulated time',
      summary: inSystemSummary(result),
      xMax: endTime,
      yMax: Math.max(servers, ...inSystem),
      xTitle: 'Simulated time (time units)',
      yTitle: 'Customers in the system',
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
          const clip = svgElement('clipPath', { id: `${clipId}-${key}` });
          clip.append(svgElement('rect', { x: left - 2, y: from, width: right - left + 4, height }));
          const group = svgElement('g', { 'clip-path': `url(#${clipId}-${key})` });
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
        title: `Time ${formatQuantity(timeAt(i))}`,
        rows: [
          { value: formatCount(Math.max(0, inSystem[i] - servers)), label: 'waiting', key: 'waiting' },
          { value: formatCount(Math.min(servers, inSystem[i])), label: 'being served', key: 'serving' },
        ],
      }),
    });
  };
}

export function runningMeanSummary({ runningMeanWait, customers }, steadyMeanWait) {
  const last = runningMeanWait.at(-1);
  const measured = `After ${formatCount(customers)} customers the mean wait is ${formatQuantity(last)}`;
  if (steadyMeanWait === null) return `${measured}. There is no steady state for it to settle at.`;
  return `${measured}; the Erlang C steady state is ${formatQuantity(steadyMeanWait)}.`;
}

export function createRunningMeanChart(host) {
  const plot = createPlot(host);
  return (result, steadyMeanWait) => {
    const { runningMeanWait, customers } = result;
    const count = runningMeanWait.length;
    const customersAt = (i) => Math.ceil((customers * (i + 1)) / count);
    plot.render({
      name: 'Running mean wait',
      summary: runningMeanSummary(result, steadyMeanWait),
      xMax: customers,
      // Headroom keeps the reference label inside the plot.
      yMax: Math.max(...runningMeanWait, (steadyMeanWait ?? 0) * 1.15),
      xTitle: 'Customers counted so far',
      yTitle: 'Mean wait (time units)',
      count,
      position: customersAt,
      indexAt: (fraction) => Math.max(0, Math.min(count - 1, Math.round(fraction * count) - 1)),
      marks(frame) {
        const { svg, x, y } = frame;
        const points = Array.from(runningMeanWait, (mean, i) => [x(customersAt(i)), y(mean)]);
        const line = [svgElement('path', { class: 'line waiting', d: linePath(points) }), dot(...points.at(-1), 'waiting')];
        if (steadyMeanWait === null) {
          svg.append(...line);
          return;
        }
        const level = y(steadyMeanWait);
        const label = `Erlang C ${formatQuantity(steadyMeanWait)}`;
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
        return [crosshair(frame, x), dot(x, frame.y(runningMeanWait[i]), 'waiting')];
      },
      readout: (i) => ({
        title: `First ${formatCount(customersAt(i))} customers`,
        rows: [
          { value: formatQuantity(runningMeanWait[i]), label: 'mean wait', key: 'waiting' },
          ...(steadyMeanWait === null ? [] : [{ value: formatQuantity(steadyMeanWait), label: 'Erlang C' }]),
        ],
      }),
    });
  };
}
