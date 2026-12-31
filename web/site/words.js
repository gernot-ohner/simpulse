// The page's results in words: durations in units a person would use, and sentences.
import { formatCount } from './format.js';
import { rateToEvery, UNITS } from './settings.js';
import { growthRate } from './theory.js';

const LARGEST_FIRST = ['h', 'min', 's'];

/** Converts a duration between time units. */
export const inUnit = (value, from, to) => (value * UNITS[from].seconds) / UNITS[to].seconds;

/** The unit to state a duration in: smaller below 1, larger from 120 up. */
export function durationUnit(value, unit) {
  if (!(value > 0)) return unit;
  const from = LARGEST_FIRST.indexOf(unit);
  const amount = (name) => inUnit(value, unit, name);
  if (value < 1) return LARGEST_FIRST.slice(from).find((name) => amount(name) >= 1) ?? 's';
  if (value < 120) return unit;
  return LARGEST_FIRST.slice(0, from).reverse().find((name) => amount(name) < 120) ?? 'h';
}

/** A duration with about three significant digits and its unit: "21.8 min". */
export function formatDuration(value, unit, shown = durationUnit(value, unit)) {
  return `${formatAmount(inUnit(value, unit, shown))} ${UNITS[shown].short}`;
}

function formatAmount(amount) {
  if (!Number.isFinite(amount)) return '–';
  if (amount === 0) return '0';
  if (amount < 0.01) return '<0.01';
  if (amount < 10) return amount.toFixed(2);
  if (amount < 100) return amount.toFixed(1);
  return formatCount(amount);
}

/** A duration for a sentence, with two significant digits: "22 min". */
function roughDuration(value, unit) {
  const shown = durationUnit(value, unit);
  const amount = inUnit(value, unit, shown);
  if (amount < 0.1) return 'less than 0.1 s';
  return `${amount < 10 ? Number(amount.toFixed(1)) : formatCount(amount)} ${UNITS[shown].short}`;
}

const plural = (count, noun) => `${count < 10 ? count : formatCount(count)} ${noun}${count === 1 ? '' : 's'}`;

export function resultSentence({ meanWait, waitedFraction }, unit, steady) {
  if (waitedFraction === 0) return 'No job had to wait: a machine was always free.';
  const wait = roughDuration(meanWait, unit);
  const average = `Jobs waited ${wait} on average.`;
  if (!steady) return `${average} The queue never settles, so a longer run gives a longer average wait.`;
  const percent = Math.round(waitedFraction * 100);
  if (waitedFraction === 1) return `${average} Every job had to wait.`;
  if (percent === 100) return `${average} Almost every job had to wait.`;
  const share = waitedFraction < 0.01 ? 'Fewer than 1%' : `${percent}%`;
  return `${average} ${share} had to wait.`;
}

/** How `now` differs from `before`, as it is shown: `format` decides what counts as equal. */
export function changeIn(now, before, format) {
  if (format(now) === format(before)) return { arrow: '', size: 'No change', word: '' };
  const [arrow, word] = now < before ? ['▼', 'less'] : ['▲', 'more'];
  return { arrow, size: format(Math.abs(now - before)), word };
}

/** What a run is called when more than one of its settings differs. */
export const OTHER_SETTINGS = 'the earlier settings';

/** What `before` had that `now` has not, or null when the two models are the same. */
export function differenceWords(before, now, unit) {
  const fields = ['servers', 'arrivalRate', 'serviceRate', 'customers', 'seed'].filter((field) => before[field] !== now[field]);
  if (fields.length === 0) return null;
  if (fields.length > 1) return OTHER_SETTINGS;
  const every = (rate) => {
    const { value, unit: shown } = rateToEvery(rate, unit);
    return `${Number(value.toPrecision(3))} ${UNITS[shown].short}`;
  };
  return {
    servers: () => plural(before.servers, 'machine'),
    arrivalRate: () => `a job every ${every(before.arrivalRate)}`,
    serviceRate: () => `jobs taking ${every(before.serviceRate)}`,
    customers: () => plural(before.customers, 'job'),
    seed: () => `seed ${before.seed}`,
  }[fields[0]]();
}

/** Why an overloaded queue never settles, and how fast it grows. */
export function overloadSentence(model, unit) {
  const machines = plural(model.servers, 'machine');
  const growth = growthRate(model);
  if (growth === 0) {
    return `Jobs arrive exactly as fast as ${machines} can run them, so there is never time to catch up and the queue does not settle.`;
  }
  // Per the smallest unit, from this one up, in which at least one job is added.
  const units = LARGEST_FIRST.slice(0, LARGEST_FIRST.indexOf(unit) + 1).reverse();
  const perUnit = (name) => (growth * UNITS[name].seconds) / UNITS[unit].seconds;
  const shown = units.find((name) => perUnit(name) >= 1 - 1e-9) ?? 'h';
  const amount = perUnit(shown);
  const rounded = amount < 10 ? Number(amount.toPrecision(2)) : Math.round(amount);
  return (
    `Jobs arrive faster than ${machines} can run them, so the queue grows by about ` +
    `${plural(rounded, 'job')} per ${UNITS[shown].word} and never settles.`
  );
}
