// The settings of the page: their limits, the scenarios, the stops of the sliders, and
// how the state of the page travels in its address. No DOM here.

/** Time units. The engine has none: a unit only says how to read and enter its numbers. */
export const UNITS = {
  s: { word: 'second', short: 's', per: 'per sec', seconds: 1 },
  min: { word: 'minute', short: 'min', per: 'per min', seconds: 60 },
  h: { word: 'hour', short: 'h', per: 'per hour', seconds: 3600 },
};
const SMALLEST_FIRST = ['s', 'min', 'h'];

/** The length of a unit as a power of 60 seconds. */
export const unitPower = (unit) => SMALLEST_FIRST.indexOf(unit);

export const SIZES = [1000, 10_000, 100_000, 1_000_000];

/** The same limits hold for both rates, so an interval also lies from 0.01 to 100 units. */
export const LIMITS = {
  servers: { min: 1, max: 30 },
  rate: { min: 0.01, max: 100 },
  seed: { min: 0, max: Number.MAX_SAFE_INTEGER },
};

/** The moments of a run that the page can show: the points of the engine's trajectories. */
export const MOMENTS = { min: 0, max: 239 };

export const SCENARIOS = [
  {
    id: 'mills',
    name: 'Milling cell',
    about: '3\u00a0mills, a job every hour, 2.5\u00a0h per job',
    settings: { servers: 3, arrivalRate: 1, serviceRate: 0.4, unit: 'h' },
  },
  {
    id: 'cmm',
    name: 'CMM inspection',
    about: '2\u00a0CMMs, a job every 5\u00a0min, 8\u00a0min per job',
    settings: { servers: 2, arrivalRate: 0.2, serviceRate: 0.125, unit: 'min' },
  },
  {
    id: 'lathes',
    name: 'Turning shop',
    about: '10\u00a0lathes, a job every 15\u00a0min, 2\u00a0h per job',
    settings: { servers: 10, arrivalRate: 4, serviceRate: 0.5, unit: 'h' },
  },
  {
    id: 'saw',
    name: 'Overloaded saw',
    about: '1\u00a0saw, a job every 12\u00a0min, 15\u00a0min per job',
    settings: { servers: 1, arrivalRate: 5, serviceRate: 4, unit: 'h' },
  },
];

/**
 * The scenarios the page had before it was about a machine shop. Links that name them are
 * still about, so the names keep their numbers; the page neither offers nor writes them.
 */
const FORMER_SCENARIOS = new Map([
  ['clinic', { servers: 3, arrivalRate: 10, serviceRate: 4, unit: 'h' }],
  ['checkout', { servers: 4, arrivalRate: 1.5, serviceRate: 0.5, unit: 'min' }],
  ['callcentre', { servers: 10, arrivalRate: 2, serviceRate: 0.25, unit: 'min' }],
  ['overloaded', { servers: 2, arrivalRate: 0.5, serviceRate: 0.2, unit: 'min' }],
]);
const FORMER_DEFAULT = 'clinic';

const FIRST_RUN = { customers: 10_000, seed: 1 };
export const DEFAULTS = { ...SCENARIOS[0].settings, ...FIRST_RUN };

/**
 * The month in the picture of the introduction: the milling cell on three shifts, for 20 days
 * of 24 hours at a job an hour. The seed is one whose average waits, with 3 and with 4 mills,
 * are close to those of the long run and in the middle half of all such months.
 */
export const PICTURED_MONTH = { ...SCENARIOS[0].settings, customers: 480, seed: 897 };

/** The scenario that these settings are, or undefined once one of them was changed. */
export const scenarioOf = (settings) =>
  SCENARIOS.find((scenario) => Object.entries(scenario.settings).every(([key, value]) => settings[key] === value));

const clamp = (value, { min, max }) => Math.max(min, Math.min(max, value));

// ---- Rates and intervals --------------------------------------------------

// Hides the last digits of a quotient such as 60 / 2.2.
const tidy = (value) => Number(value.toPrecision(12));

/** "2.5 per minute" as "every 24 s": the interval in the largest unit, up to `unit`, in which it is at least 1. */
export function rateToEvery(rate, unit) {
  const seconds = UNITS[unit].seconds / rate;
  const subunits = SMALLEST_FIRST.slice(0, SMALLEST_FIRST.indexOf(unit) + 1).reverse();
  const chosen = subunits.find((name) => tidy(seconds / UNITS[name].seconds) >= 1) ?? 's';
  return { value: tidy(seconds / UNITS[chosen].seconds), unit: chosen };
}

/** "Every 24 s" as a rate per `unit`. */
export function everyToRate(value, everyUnit, unit) {
  return UNITS[unit].seconds / UNITS[everyUnit].seconds / value;
}

// ---- Slider stops ---------------------------------------------------------

// The sliders are logarithmic: a step changes the value by about the same share anywhere
// on the track, and every stop is a round number.
const DECADE = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.5, 2.8, 3, 3.2, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9];
const SIXTY = [1, 1.2, 1.5, 1.8, 2, 2.2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 25, 27, 30, 33, 36, 40, 45, 50, 55];

export const RATE_STOPS = [
  ...[0.01, 0.1, 1, 10].flatMap((power) => DECADE.map((digits) => tidy(digits * power))),
  LIMITS.rate.max,
];

/** Service times, in `unit`, that are round in the unit in which they are shown. */
export function serviceStops(unit) {
  const { seconds } = UNITS[unit];
  const smaller = SMALLEST_FIRST.slice(0, SMALLEST_FIRST.indexOf(unit));
  return [
    ...RATE_STOPS.filter((stop) => stop < 1),
    ...smaller.flatMap((name) => SIXTY.map((value) => value * UNITS[name].seconds)),
    ...RATE_STOPS.filter((stop) => stop >= 1).map((stop) => stop * seconds),
  ]
    .map((stop) => tidy(stop / seconds))
    .filter((stop) => stop >= LIMITS.rate.min);
}

/** The index of the stop nearest to `value`, by ratio. */
export function nearestStop(stops, value) {
  let best = 0;
  stops.forEach((stop, i) => {
    if (Math.abs(Math.log(stop / value)) < Math.abs(Math.log(stops[best] / value))) best = i;
  });
  return best;
}

// ---- The address ----------------------------------------------------------
//
// The state of the page is
//   settings  what the controls say
//   baseline  the run it is compared with, { model, power }, or null. `power` is the length
//             of the time unit of the model's rates as a power of 60 seconds: a baseline that
//             was renamed along with settings in another unit can have one without a name.
//   pinned    whether the visitor chose that baseline; otherwise it is the run before
//   moment    the point of the run that the visitor chose to look at, or null
//
// The settings have a parameter each and are always all there. Every other piece of state is
// one parameter, present only when there is something to say. A run is written as what
// differs from the settings: `pinned=servers:3,seed:7`, or `pinned=this`.

/**
 * A rate as text that reads back as exactly the same number: "2.5", or as a quotient when
 * it was entered as an interval, "60/35" for one every 35 s at a rate per minute.
 */
function rateText(rate) {
  if (Number(rate.toPrecision(6)) === rate) return String(rate);
  for (const factor of [1, 60, 3600]) {
    const interval = Number((factor / rate).toPrecision(6));
    if (factor / interval === rate) return `${factor}/${interval}`;
  }
  return String(rate);
}

/** A unit as its word or, without one, as its length in seconds. */
function powerText(power) {
  const unit = SMALLEST_FIRST[power];
  if (unit) return UNITS[unit].word;
  return power > 0 ? String(60 ** power) : `1/${60 ** -power}`;
}

const modelTexts = (model, power) => [
  ['servers', String(model.servers)],
  ['arrivals', rateText(model.arrivalRate)],
  ['served', rateText(model.serviceRate)],
  ['per', powerText(power)],
  ['customers', String(model.customers)],
  ['seed', String(model.seed)],
];

const settingsTexts = (settings) => modelTexts(settings, unitPower(settings.unit));

const SAME = 'this';

function baselineText({ model, power }, settings) {
  const shown = new Map(settingsTexts(settings));
  const differing = modelTexts(model, power).filter(([name, text]) => shown.get(name) !== text);
  return differing.map((pair) => pair.join(':')).join(',') || SAME;
}

// Slashes, colons and commas may stand in a query as they are, and are easier to read so.
const escape = (text) => encodeURIComponent(text).replace(/%2F|%3A|%2C/g, decodeURIComponent);

const parameter = ([name, text]) => `${name}=${escape(text)}`;

/** The settings alone as a query. */
export function toQuery(settings) {
  const scenario = scenarioOf(settings);
  const pairs = [...(scenario ? [['scenario', scenario.id]] : []), ...settingsTexts(settings)];
  return `?${pairs.map(parameter).join('&')}`;
}

/** The state of the page as the query of its address. The same state gives the same text. */
export function stateToQuery({ settings, baseline, pinned, moment }) {
  const pairs = [];
  if (baseline) {
    const text = baselineText(baseline, settings);
    // A run before that is the same run again is no comparison.
    if (pinned || text !== SAME) pairs.push([pinned ? 'pinned' : 'before', text]);
  }
  if (moment !== null) pairs.push(['moment', String(moment)]);
  return [toQuery(settings), ...pairs.map(parameter)].join('&');
}

const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;

function readNumber(text) {
  const parts = text.split('/');
  if (parts.length > 2 || !parts.every((part) => NUMBER.test(part))) return NaN;
  return parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(text);
}

const nearestSize = (count) =>
  SIZES.reduce((best, size) => (Math.abs(Math.log(size / count)) < Math.abs(Math.log(best / count)) ? size : best));

// A reader turns text into { value, exact }: the nearest usable value, if there is one, and
// whether that is what the text said.
const numeric = (allowed) => (text) => {
  const number = readNumber(text);
  if (!Number.isFinite(number)) return { exact: false };
  const value = allowed(number);
  return { value, exact: value === number };
};
const whole = (limits) => numeric((number) => clamp(Math.round(number), limits));

function readUnit(text) {
  const unit = SMALLEST_FIRST.find((name) => UNITS[name].word === text);
  return { value: unit, exact: unit !== undefined };
}

function readPower(text) {
  const { value: unit, exact } = readUnit(text);
  if (exact) return { value: unitPower(unit), exact };
  const power = Math.round(Math.log(readNumber(text)) / Math.log(60));
  return { value: power, exact: Number.isFinite(power) && powerText(power) === text };
}

// From a parameter to the field it sets and its reader.
const READERS = [
  ['servers', 'servers', whole(LIMITS.servers)],
  ['arrivals', 'arrivalRate', numeric((number) => clamp(number, LIMITS.rate))],
  ['served', 'serviceRate', numeric((number) => clamp(number, LIMITS.rate))],
  ['per', 'unit', readUnit],
  ['customers', 'customers', numeric((number) => nearestSize(Math.max(1, number)))],
  ['seed', 'seed', whole(LIMITS.seed)],
];

/** Reads what `baselineText` wrote. A baseline is taken as it is or, when any of it is unusable, not at all. */
function readBaseline(text, settings) {
  const texts = new Map(settingsTexts(settings));
  if (text !== SAME) {
    const pairs = text.split(',').map((pair) => pair.split(':'));
    const names = new Set(pairs.map(([name]) => name));
    if (names.size < pairs.length || !pairs.every((pair) => pair.length === 2 && texts.has(pair[0]))) return null;
    for (const [name, value] of pairs) texts.set(name, value);
  }
  const model = {};
  let power;
  for (const [name, field, read] of READERS) {
    const { value, exact } = (name === 'per' ? readPower : read)(texts.get(name));
    if (!exact) return null;
    if (name === 'per') power = value;
    else model[field] = value;
  }
  return { model, power };
}

/**
 * Reads the settings in a query. Every setting in the answer is usable: one that is missing
 * is the scenario's or the default, one out of range is the nearest allowed, and `problems`
 * names the parameters that were replaced.
 */
export function parseQuery(query) {
  const parameters = new URLSearchParams(query);
  const settings = { ...DEFAULTS };
  const problems = [];

  if (parameters.has('scenario')) {
    const id = parameters.get('scenario');
    const chosen = SCENARIOS.find((scenario) => scenario.id === id)?.settings ?? FORMER_SCENARIOS.get(id);
    if (chosen) Object.assign(settings, chosen);
    else problems.push('scenario');
  }
  for (const [name, field, read] of READERS) {
    const text = parameters.get(name);
    if (text === null) continue;
    const { value, exact } = read(text);
    if (value !== undefined) settings[field] = value;
    if (!exact) problems.push(name);
  }
  return { settings, problems };
}

/**
 * Reads the state of the page from the query of its address, with `problems` as in
 * `parseQuery`. An unusable baseline is left out, and named among the problems.
 */
export function parseState(query) {
  const parameters = new URLSearchParams(query);
  const { settings, problems } = parseQuery(query);
  const state = { settings, baseline: null, pinned: false, moment: null, problems };

  const name = ['pinned', 'before'].find((kind) => parameters.has(kind));
  if (name) {
    const baseline = readBaseline(parameters.get(name), settings);
    const pinned = name === 'pinned';
    if (!baseline) problems.push(name);
    else if (pinned || baselineText(baseline, settings) !== SAME) Object.assign(state, { baseline, pinned });
  }
  if (parameters.has('moment')) {
    const { value = null, exact } = whole(MOMENTS)(parameters.get('moment'));
    state.moment = value;
    if (!exact) problems.push('moment');
  }
  return state;
}

/**
 * Whether a link with this query opens at the lab and not at the introduction: it does when
 * it carries anything but the defaults, or something the lab has to say it replaced. The
 * page writes its state into the address, so an address with the former defaults is that of
 * someone who had only opened the page, and it opens where it always did.
 */
export function opensAtLab(query) {
  const { problems, ...state } = parseState(query);
  if (problems.length > 0) return true;
  const formerDefault = new URLSearchParams(query).get('scenario') === FORMER_DEFAULT;
  const defaults = formerDefault ? { ...FORMER_SCENARIOS.get(FORMER_DEFAULT), ...FIRST_RUN } : DEFAULTS;
  return stateToQuery(state) !== toQuery(defaults);
}
