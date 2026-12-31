// The picture at the top of the page: one roped line folding towards the servers.
import { svgElement } from './charts.js';

const ROWS = 3;
const ROW_GAP = 28;
const TURN = ROW_GAP / 2;
const DOT_SPACING = 16;
const DOT_RADIUS = 5.5;
const EDGE = 11; // half the rope lane's width
const SERVER_SIZE = 20;
const HEIGHT = ROW_GAP * (ROWS - 1) + 2 * EDGE;

const rowY = (row) => EDGE + row * ROW_GAP;

/**
 * The point `distance` along the line, measured back from its head. The head is
 * at the right end of the bottom row, beside the servers; the line runs left,
 * turns up, runs right, turns up again and ends at the left of the top row.
 */
export function pointInLine(distance, length) {
  const start = EDGE + TURN;
  const bottomRow = length - EDGE - start;
  const middleRow = length - 2 * start;
  const turn = Math.PI * TURN;
  let d = distance;
  if (d <= bottomRow) return [length - EDGE - d, rowY(2)];
  d -= bottomRow;
  if (d <= turn) {
    const angle = d / TURN;
    return [start - TURN * Math.sin(angle), rowY(2) - TURN * (1 - Math.cos(angle))];
  }
  d -= turn;
  if (d <= middleRow) return [start + d, rowY(1)];
  d -= middleRow;
  if (d <= turn) {
    const angle = d / TURN;
    return [length - start + TURN * Math.sin(angle), rowY(1) - TURN * (1 - Math.cos(angle))];
  }
  d -= turn;
  return [length - start - d, rowY(0)];
}

/** How many customers fit in a line drawn `length` pixels wide. */
export function lineCapacity(length) {
  const start = EDGE + TURN;
  const total = 2 * (length - EDGE - start) + (length - 2 * start) + 2 * Math.PI * TURN;
  return Math.floor(total / DOT_SPACING) + 1;
}

/** Draws the line and the servers; returns how many waiting customers did not fit. */
export function drawLane(host, { servers, inSystem }) {
  const width = host.clientWidth;
  if (!width) return 0;
  const serving = Math.min(servers, inSystem);
  const waiting = inSystem - serving;
  const columns = Math.ceil(servers / ROWS);
  const serversWidth = columns * ROW_GAP;
  const length = width - serversWidth - 14;
  const svg = svgElement('svg', { width, height: HEIGHT, 'aria-hidden': 'true' });

  const start = EDGE + TURN;
  svg.append(
    svgElement('path', {
      class: 'rope',
      'stroke-width': 2 * EDGE,
      d:
        `M${length - EDGE} ${rowY(2)}H${start}a${TURN} ${TURN} 0 0 1 0 ${-ROW_GAP}` +
        `H${length - start}a${TURN} ${TURN} 0 0 0 0 ${-ROW_GAP}H${EDGE}`,
    }),
  );
  const drawn = Math.min(waiting, lineCapacity(length));
  for (let i = 0; i < drawn; i++) {
    const [cx, cy] = pointInLine(i * DOT_SPACING, length);
    svg.append(svgElement('circle', { class: 'person', cx, cy, r: DOT_RADIUS }));
  }
  for (let i = 0; i < servers; i++) {
    const x = length + 14 + Math.floor(i / ROWS) * ROW_GAP + (ROW_GAP - SERVER_SIZE) / 2;
    const y = rowY(ROWS - 1 - (i % ROWS)) - SERVER_SIZE / 2;
    svg.append(
      svgElement('rect', { class: i < serving ? 'server busy' : 'server', x, y, width: SERVER_SIZE, height: SERVER_SIZE, rx: 3 }),
    );
  }
  host.replaceChildren(svg);
  return waiting - drawn;
}
