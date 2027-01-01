// The picture of the queue: customers in their places in a queue, and the servers beside them.
import { svgElement } from './charts.js';

const HEIGHT = 78;

const QUEUE_ROWS = 4;
const PLACE = HEIGHT / QUEUE_ROWS; // the side of one customer's place
const CUSTOMER_SIZE = 12;

const SERVER_ROWS = 4;
const SERVER_PLACE = HEIGHT / SERVER_ROWS;
const SERVER_SHARE = 0.78; // of the place, so that the servers do not touch
const TABLE_SHARE = 0.4; // the customer on a server, as a share of the server
const MOST_WIDTH_FOR_SERVERS = 0.4; // many servers are drawn smaller, to leave room for the queue
const AISLE = 14; // between the queue and the servers

/** How many customers have a place in a queue drawn `length` wide. */
export const queueCapacity = (length) => QUEUE_ROWS * Math.floor(length / PLACE);

/**
 * The middle of the place of customer `i`, counted from the one whose turn is next. The places
 * fill in columns, from the servers at the right end backwards, each from the top down.
 */
export function placeInQueue(i, length) {
  return [length - (Math.floor(i / QUEUE_ROWS) + 0.5) * PLACE, ((i % QUEUE_ROWS) + 0.5) * PLACE];
}

const square = (name, x, y, size) => svgElement('rect', { class: name, x: tidy(x - size / 2), y: tidy(y - size / 2), width: tidy(size), height: tidy(size) });
const tidy = (value) => Number(value.toFixed(2));

/**
 * Draws the queue and the servers; returns how many waiting customers did not fit. The picture is
 * as wide as its host or, given a `scaledFrom`, drawn that wide and then scaled to the host
 * as a whole.
 */
export function drawLane(host, { servers, inSystem }, scaledFrom = null) {
  const width = scaledFrom ?? host.clientWidth;
  if (!width) return 0;
  const running = Math.min(servers, inSystem);
  const waiting = inSystem - running;
  const columns = Math.ceil(servers / SERVER_ROWS);
  const place = Math.min(SERVER_PLACE, (width * MOST_WIDTH_FOR_SERVERS) / columns);
  const size = place * SERVER_SHARE;
  const length = width - columns * place - AISLE;
  const extent = scaledFrom ? { viewBox: `0 0 ${width} ${HEIGHT}` } : { width, height: HEIGHT };
  const svg = svgElement('svg', { ...extent, 'aria-hidden': 'true' });

  // Every place has a mark in its middle, so that a free one can be seen.
  const capacity = queueCapacity(length);
  const marks = Array.from({ length: capacity }, (_, i) => {
    const [x, y] = placeInQueue(i, length);
    return `M${tidy(x - 2)} ${tidy(y)}h4m-2 -2v4`;
  });
  svg.append(svgElement('path', { class: 'places', d: marks.join('') }));
  const drawn = Math.min(waiting, capacity);
  for (let i = 0; i < drawn; i++) svg.append(square('customer', ...placeInQueue(i, length), CUSTOMER_SIZE));
  for (let i = 0; i < servers; i++) {
    const x = length + AISLE + (Math.floor(i / SERVER_ROWS) + 0.5) * place;
    const y = ((i % SERVER_ROWS) + 0.5) * SERVER_PLACE;
    svg.append(square(i < running ? 'server running' : 'server', x, y, size));
    if (i < running) svg.append(square('on-table', x, y, size * TABLE_SHARE));
  }
  host.replaceChildren(svg);
  return waiting - drawn;
}
