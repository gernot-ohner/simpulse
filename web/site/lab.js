// The page: reads the settings, asks the worker for a run, shows the result.
import {
  createInSystemChart,
  createRunningMeanChart,
  createWaitsChart,
  indexOfMaximum,
  inSystemSummary,
  runningMeanSummary,
  shareScale,
  stillWaiting,
  waitsSummary,
} from './charts.js';
import { formatCount, formatMilliseconds, formatPercent } from './format.js';
import { drawLane } from './lane.js';
import { createRunner } from './runner.js';
import {
  everyToRate,
  LIMITS,
  nearestStop,
  opensAtLab,
  parseState,
  PICTURED_MONTH,
  RATE_STOPS,
  rateToEvery,
  scenarioOf,
  SCENARIOS,
  serviceStops,
  stateToQuery,
  unitPower,
  UNITS,
} from './settings.js';
import { erlangC, hasSteadyState, smallestStableServers, staffing, trafficIntensity } from './theory.js';
import { changeIn, differenceWords, durationUnit, formatDuration, inUnit, OTHER_SETTINGS, overloadSentence, resultSentence } from './words.js';

const RUN_EVERY_MS = 80; // during a drag, runs start this often
const BUSY_AFTER_MS = 200; // shorter runs finish without a flicker
const QUIET_MS = 300; // the address changes, and a screen reader speaks, once the settings rest
const RETRY_MS = 5000; // after the browser refused to write the address
const PLAY_FRAME_MS = 60;
const CONFIRM_MS = 2500;
const stillness = matchMedia('(prefers-reduced-motion: reduce)');

const byId = (id) => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };
/** A sentence whose numbers stay on the same line as their units. */
const setSentence = (id, text) => setText(id, text.replace(/(\d) (?=(?:s|min|h)\b)/g, '$1\u00a0'));
const machines = (count) => `${count} ${count === 1 ? 'machine' : 'machines'}`;

/** Calls `run` once, `ms` after the last call. */
function afterQuiet(ms, run) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
}

// ---- State ----------------------------------------------------------------

const link = parseState(location.search);
const settings = link.settings; // always usable; an unusable entry stays in `errors` only
const errors = new Map(); // from a field to what is wrong with what was typed there

// The run on the screen: { result, model, unit, moment, scrubbed }. The unit is the one its
// times are to be read in.
let current = null;
// The run it is compared with: { result, model, power }, see settings.js. One that came with
// a link has no result until it ran.
let baseline = link.baseline;
let pinned = link.pinned; // a pinned baseline stays; otherwise it is the run before this one
let linkedMoment = link.moment; // for the first run only
let changing = false; // a drag or an entry in progress counts as one change
let anotherQueue = false; // a scenario was chosen and has not run yet

const asModel = ({ servers, arrivalRate, serviceRate, customers, seed }) => ({ servers, arrivalRate, serviceRate, customers, seed });
const asBaseline = ({ result, model, unit }) => ({ result, model, power: unitPower(unit) });

/** The baseline with its times and rates in `unit`. */
function baselineIn(unit) {
  const { result, model, power } = baseline;
  const steps = power - unitPower(unit);
  const factor = 60 ** Math.abs(steps);
  const time = (value) => (steps > 0 ? value * factor : value / factor);
  const rate = (value) => (steps > 0 ? value / factor : value * factor);
  return {
    model: { ...model, arrivalRate: rate(model.arrivalRate), serviceRate: rate(model.serviceRate) },
    result: {
      ...result,
      meanWait: time(result.meanWait),
      maxWait: time(result.maxWait),
      meanSystemTime: time(result.meanSystemTime),
      histogramMax: time(result.histogramMax),
      endTime: time(result.endTime),
      runningMeanWait: result.runningMeanWait.map(time),
    },
  };
}

// ---- The address ----------------------------------------------------------

/** The address of the page as it is now. */
function address() {
  const chosen = current?.scrubbed ? current.moment : null;
  const moment = current ? chosen : linkedMoment;
  return new URL(stateToQuery({ settings, baseline, pinned, moment }) + location.hash, location.href).href;
}

/** Writes the address now, and returns it. */
function flushAddress() {
  const url = address();
  try {
    if (url !== location.href) history.replaceState(null, '', url);
  } catch {
    writeAddressLater(); // Safari allows 100 writes in 30 seconds
  }
  if (!byId('link-fallback').hidden) byId('link-text').value = url;
  return url;
}

const writeAddress = afterQuiet(QUIET_MS, flushAddress);
const writeAddressLater = afterQuiet(RETRY_MS, flushAddress);

// ---- Changing the settings ------------------------------------------------

/**
 * Takes new settings and runs them. The run shown before the change becomes the baseline;
 * with `ongoing`, further changes belong to the same one until `changeEnded`.
 */
function change(patch, { ongoing = false, field = null } = {}) {
  if (!changing && !pinned && !anotherQueue && current) baseline = asBaseline(current);
  changing = ongoing;
  Object.assign(settings, patch);
  showSettings(field);
  schedule();
}

function changeEnded() {
  changing = false;
  showSettings(); // tidies what was typed: "120 s" becomes "2 min"
}

function reject(field, message, input) {
  errors.set(field, { message, input });
  showSettings(input);
  schedule();
  announce();
}

function chooseScenario(scenario) {
  errors.clear();
  cancelRun();
  // Another scenario is another queue, so the run before it says nothing about a change.
  if (!pinned) baseline = null;
  anotherQueue = true;
  change(scenario.settings);
}

/** A new name for the same numbers: nothing has to run again. */
function relabel(unit) {
  const from = settings.unit;
  settings.unit = unit;
  if (current?.unit === from) current = { ...current, unit };
  if (baseline) baseline = { ...baseline, power: baseline.power + unitPower(unit) - unitPower(from) };
  showSettings();
  showRun();
  writeAddress();
}

let nextRun = null;

function schedule() {
  stopPlaying();
  byId('results').classList.add('stale');
  byId('board').classList.add('stale');
  if (errors.size > 0) {
    clearTimeout(nextRun);
    nextRun = null;
    cancelRun();
    stopBusy();
    if (current) showVerdict(current.result);
    return;
  }
  // The chosen moment is one of the run before the change.
  linkedMoment = null;
  if (current) current.scrubbed = false;
  writeAddress();
  nextRun ??= setTimeout(() => {
    nextRun = null;
    run();
  }, RUN_EVERY_MS);
}

let linkedModel = null; // of the baseline of a link, while it runs
let baselineFailed = false; // it did not run; perhaps the settings do

/** Runs the settings, after the baseline of a link if that has not run yet. */
function run() {
  if (linkedModel) return; // its end starts the next run
  if (baseline && !baseline.result && !baselineFailed) {
    linkedModel = baseline.model;
    runner.request(linkedModel);
  } else {
    runner.request(asModel(settings));
  }
}

/** Drops the result of the run in progress, unless it is the baseline of a link. */
function cancelRun() {
  if (!linkedModel) runner.cancel();
}

/** After the baseline of a link ran, or with no result when it did not. */
function linkedRunEnded(result) {
  // Meanwhile the visitor may have chosen another scenario, which has no baseline.
  if (baseline?.model === linkedModel) {
    if (result) baseline = { ...baseline, result };
    else baselineFailed = true;
  }
  linkedModel = null;
  if (errors.size === 0 && nextRun === null) run();
}

// ---- Controls -------------------------------------------------------------

const limit = (value) => new Intl.NumberFormat('en', { useGrouping: value < 1e6 ? 'auto' : false }).format(value);
const shortNumber = (value) => String(Number(value.toPrecision(4)));

const everyText = (rate) => {
  const { value, unit } = rateToEvery(rate, settings.unit);
  return `${Number(value.toPrecision(3))} ${UNITS[unit].short}`;
};

/** Shows the settings in every control but `typing`, the one the visitor is typing in. */
function showSettings(typing = null) {
  const { unit } = settings;
  const show = (id, value) => {
    const failed = [...errors.values()].some(({ input }) => input === id);
    if (id !== typing && !failed) byId(id).value = value;
  };
  show('servers', settings.servers);
  show('seed', settings.seed);
  show('unit', unit);
  for (const name of ['arrival', 'service']) {
    const rate = settings[`${name}Rate`];
    show(`${name}Rate`, shortNumber(rate));
    setText(`${name}Rate-unit`, UNITS[unit].per);
    if (typing === `${name}Every`) continue; // its unit must not change while it is typed in
    const every = rateToEvery(rate, unit);
    show(`${name}Every`, shortNumber(every.value));
    setText(`${name}Every-unit`, UNITS[every.unit].short);
    byId(`${name}Every`).dataset.unit = every.unit;
  }
  // Out loud, "per hour" alone would not say what is counted.
  byId('arrivalRate').setAttribute('aria-label', `Jobs that arrive ${UNITS[unit].per}`);
  byId('arrivalEvery').setAttribute('aria-label', `One job every so many ${UNITS[byId('arrivalEvery').dataset.unit].word}s`);
  byId('serviceEvery').setAttribute('aria-label', `Time to run one job, in ${UNITS[byId('serviceEvery').dataset.unit].word}s`);
  byId('serviceRate').setAttribute('aria-label', `Jobs one machine can run ${UNITS[unit].per}`);
  showSlider('arrivals-range', RATE_STOPS, settings.arrivalRate, `A job every ${everyText(settings.arrivalRate)}`);
  showSlider('service-range', serviceStops(unit), 1 / settings.serviceRate, everyText(settings.serviceRate));
  for (const radio of document.getElementsByName('customers')) radio.checked = Number(radio.value) === settings.customers;

  for (const field of ['servers', 'arrivals', 'service', 'seed']) {
    const error = errors.get(field);
    byId(`${field}-error`).hidden = !error;
    setText(`${field}-error`, error?.message ?? '');
    for (const input of byId('controls').querySelectorAll(`[aria-describedby~="${field}-error"]`)) {
      input.setAttribute('aria-invalid', String(error?.input === input.id));
    }
  }
  showScenario();
  showLoad();
  showStaffing();
}

function showSlider(id, stops, value, text) {
  const slider = byId(id);
  slider.max = stops.length - 1;
  slider.value = nearestStop(stops, value);
  slider.setAttribute('aria-valuetext', text);
  fillTrack(slider);
}

const fillTrack = (slider) => slider.style.setProperty('--filled', `${(100 * slider.value) / slider.max}%`);

function showScenario() {
  const chosen = errors.size ? undefined : scenarioOf(settings);
  byId('presets').querySelectorAll('button').forEach((button, i) => {
    button.setAttribute('aria-pressed', String(SCENARIOS[i] === chosen));
  });
  setText('scenario-about', chosen ? `${chosen.about}.` : 'Your own settings.');
}

function showLoad() {
  const load = trafficIntensity(settings);
  const steady = hasSteadyState(settings);
  setText('load', load < 10 ? `${Math.round(load * 100)}%` : 'over 1,000%');
  byId('load-bar').style.width = `${Math.min(100, load * 100)}%`;
  byId('load-bar').classList.toggle('over', !steady);
  setText(
    'load-about',
    `The work that arrives, as a share of what ${machines(settings.servers)} can handle. ` +
      `Queueing theory calls the load traffic intensity, ρ\u00a0=\u00a0${load < 10 ? load.toFixed(3) : formatCount(load)}.`,
  );

  byId('overload').hidden = steady;
  if (steady) return;
  const enough = smallestStableServers(settings);
  const possible = enough <= LIMITS.servers.max;
  const text = overloadSentence(settings, settings.unit);
  setText('overload-text', possible ? text : `${text} Even ${LIMITS.servers.max} machines, the most this page has, would not keep up.`);
  byId('overload-fix').hidden = !possible;
  byId('overload-fix').dataset.servers = enough;
  setText('overload-fix', `Use ${machines(enough)}`);
}

/** Reads a number field and either changes the settings or says what is wrong. */
function readField(id) {
  const value = byId(id).valueAsNumber;
  const within = ({ min, max }, number = value) => number >= min && number <= max;
  const accept = (field, patch) => {
    errors.delete(field);
    change(patch, { ongoing: true, field: id });
  };
  if (id === 'servers' || id === 'seed') {
    const { min, max } = LIMITS[id];
    const name = id === 'servers' ? 'number of machines' : 'number';
    if (Number.isSafeInteger(value) && within(LIMITS[id])) accept(id, { [id]: value });
    else reject(id, `Enter a whole ${name} from ${limit(min)} to ${limit(max)}.`, id);
    return;
  }
  const isArrival = id.startsWith('arrival');
  const field = isArrival ? 'arrivals' : 'service';
  const { min, max } = LIMITS.rate;
  if (id.endsWith('Rate')) {
    if (within(LIMITS.rate)) accept(field, { [id]: value });
    else reject(field, `Enter a rate from ${min} to ${max} ${UNITS[settings.unit].per}.`, id);
    return;
  }
  const everyUnit = byId(id).dataset.unit;
  // By ratio, so that rounding does not refuse the limits themselves.
  const rate = everyToRate(value, everyUnit, settings.unit);
  if (value > 0 && rate >= min * (1 - 1e-9) && rate <= max * (1 + 1e-9)) {
    accept(field, { [isArrival ? 'arrivalRate' : 'serviceRate']: Math.max(min, Math.min(max, rate)) });
  } else {
    const inShown = (units) => limit(Number(inUnit(units, settings.unit, everyUnit).toPrecision(6)));
    reject(field, `Enter a time from ${inShown(min)} to ${inShown(max)} ${UNITS[everyUnit].short}.`, id);
  }
}

function readSlider({ id, valueAsNumber }) {
  if (id === 'arrivals-range') {
    errors.delete('arrivals');
    change({ arrivalRate: RATE_STOPS[valueAsNumber] }, { ongoing: true });
  } else {
    errors.delete('service');
    // By way of the interval that is shown, so that a link can carry it as a short text.
    const { value, unit } = rateToEvery(1 / serviceStops(settings.unit)[valueAsNumber], settings.unit);
    change({ serviceRate: everyToRate(value, unit, settings.unit) }, { ongoing: true });
  }
}

function setServers(count) {
  errors.delete('servers');
  change({ servers: Math.max(LIMITS.servers.min, Math.min(LIMITS.servers.max, count)) });
}

function connectControls() {
  for (const scenario of SCENARIOS) {
    const button = document.createElement('button');
    button.type = 'button';
    const name = document.createElement('strong');
    name.textContent = scenario.name;
    const about = document.createElement('span');
    about.textContent = scenario.about;
    button.append(name, ' ', about);
    button.addEventListener('click', () => chooseScenario(scenario));
    byId('presets').append(button);
  }
  for (const id of ['servers', 'seed']) Object.assign(byId(id), LIMITS[id]);
  for (const button of document.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => setServers(settings.servers + Number(button.dataset.step)));
  }
  byId('new-seed').addEventListener('click', () => {
    errors.delete('seed');
    change({ seed: Math.floor(Math.random() * 1_000_000) });
  });
  byId('overload-fix').addEventListener('click', ({ target }) => {
    setServers(Number(target.dataset.servers));
    byId('servers').focus({ preventScroll: true }); // the button is gone now
  });
  byId('staffing').addEventListener('click', ({ target }) => {
    const button = target.closest('button');
    if (button) setServers(Number(button.dataset.servers));
  });
  byId('unit').addEventListener('change', ({ target }) => relabel(target.value));
  byId('controls').addEventListener('input', ({ target }) => {
    if (target.type === 'range') readSlider(target);
    else if (target.type === 'number') readField(target.id);
    else if (target.name === 'customers') change({ customers: Number(target.value) });
  });
  byId('controls').addEventListener('change', ({ target }) => {
    if (target.type === 'range' || target.type === 'number') changeEnded();
  });
  byId('controls').addEventListener('submit', (event) => event.preventDefault());
}

// ---- Sharing --------------------------------------------------------------

const resetCopy = afterQuiet(CONFIRM_MS, () => setText('copy-link', 'Copy link'));

async function copyLink() {
  const url = flushAddress();
  try {
    await navigator.clipboard.writeText(url);
    byId('link-fallback').hidden = true;
    setText('copy-link', 'Link copied');
    setText('announce', 'Link copied');
    resetCopy();
  } catch {
    byId('link-fallback').hidden = false;
    byId('link-text').value = url;
    byId('link-text').select();
  }
}

// ---- Progress and failure -------------------------------------------------

let busyTimer;

function showBusy({ customers }) {
  clearTimeout(busyTimer);
  byId('results').setAttribute('aria-busy', 'true');
  busyTimer = setTimeout(() => {
    byId('progress').classList.add('running');
    setText('checked', `Simulating ${formatCount(customers)} jobs…`);
    byId('checked').className = 'checked';
  }, BUSY_AFTER_MS);
}

function stopBusy() {
  clearTimeout(busyTimer);
  byId('progress').classList.remove('running');
  byId('results').setAttribute('aria-busy', 'false');
}

function showError(message) {
  if (linkedModel) return linkedRunEnded();
  stopBusy();
  current = null;
  // The baseline of a link stays, to be tried again with the next change or a reload.
  baselineFailed = false;
  if (!pinned && baseline?.result) baseline = null;
  byId('results').hidden = true;
  byId('run-error').hidden = false;
  setText('run-error', `The simulation did not run: ${message.replace(/\.$/, '')}. Change a setting, or reload the page, to try again.`);
  for (const id of ['mean-wait', 'waited', 'utilisation']) {
    setText(id, '–');
    setText(`${id}-change`, '');
  }
  setText('compared', '');
  setText('checked', 'The simulation did not run');
  byId('checked').className = 'checked fail';
  writeAddress();
}

// ---- Results --------------------------------------------------------------

const charts = {
  waits: createWaitsChart(byId('waits')),
  inSystem: createInSystemChart(byId('in-system')),
  runningMean: createRunningMeanChart(byId('running-mean')),
};

function showResult(result, model) {
  if (linkedModel) return linkedRunEnded(result);
  stopBusy();
  if (baselineFailed) dropLinkedBaseline();
  anotherQueue = false;
  current = {
    result,
    model,
    unit: settings.unit,
    moment: linkedMoment ?? indexOfMaximum(result.inSystem),
    scrubbed: linkedMoment !== null,
  };
  linkedMoment = null;
  if (nextRun === null) {
    byId('results').classList.remove('stale');
    byId('board').classList.remove('stale');
  }
  byId('run-error').hidden = true;
  byId('results').hidden = false;
  byId('mock-note').hidden = !result.mock;
  byId('moment').max = result.inSystem.length - 1;
  byId('moment').disabled = false;
  byId('play').disabled = false;
  showRun();
  announce();
  writeAddress();
}

/** Shows the current run, compared with the baseline if that is another one. */
function showRun() {
  if (!current) return;
  const { result, model, unit } = current;
  const theory = erlangC(model);
  const before = baseline && baselineIn(unit);
  const difference = before && differenceWords(before.model, model, unit);
  const compared = difference ? before : null;
  showBoard(result, compared, difference);
  setText('sentence', resultSentence(result, unit, theory.steady));
  showComparison(compared, difference);
  showVerdict(result);
  showStaffing();
  showNumbers(result, theory, compared);
  showCharts(theory, compared, difference);
  showMoment(current.moment);
}

const duration = (value) => formatDuration(value, current.unit);

function showBoard(result, before, difference) {
  const cells = [
    ['mean-wait', 'meanWait', duration],
    ['waited', 'waitedFraction', formatPercent],
    ['utilisation', 'utilisation', formatPercent],
  ];
  for (const [id, field, format] of cells) {
    setText(id, format(result[field]));
    const cell = byId(`${id}-change`);
    cell.replaceChildren();
    if (!before) continue;
    // A difference between two shares is in points, not per cent.
    const { arrow, size, word } = changeIn(result[field], before.result[field], format);
    const mark = document.createElement('span');
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = arrow;
    cell.append(mark, `${arrow && ' '}${word && format === formatPercent ? size.replace('%', ' points') : size}`);
    if (word) cell.append(hiddenText(` ${word}`));
  }
  setText('compared', before ? difference : '');
}

function hiddenText(text) {
  const span = document.createElement('span');
  span.className = 'visually-hidden';
  span.textContent = text;
  return span;
}

/** The run that this one is compared with, by the same name everywhere. */
const earlierName = () => (pinned ? 'the pinned run' : 'the run before');
const earlierHeading = () => (pinned ? 'Pinned run' : 'Run before');
const inBrackets = (difference) => (difference === OTHER_SETTINGS ? '' : ` (${difference})`);

function showComparison(before, difference) {
  let text = 'Change a setting to compare with this run, or pin it to keep comparing with it.';
  if (pinned && !before) {
    text = 'This run is pinned. Every change is now compared with it.';
  } else if (before) {
    const { size, word } = changeIn(current.result.meanWait, before.result.meanWait, duration);
    const source = `in ${earlierName()}${inBrackets(difference)}`;
    text = word
      ? `The average wait is ${size} ${word === 'less' ? 'shorter' : 'longer'} than ${source}.`
      : `The average wait is the same as ${source}.`;
  }
  setText('difference', text);
  byId('pin').disabled = pinned && !before;
  byId('clear-baseline').hidden = !pinned && !before;
}

function connectComparison() {
  byId('pin').addEventListener('click', () => {
    baseline = asBaseline(current);
    pinned = true;
    showRun();
    writeAddress();
    byId('clear-baseline').focus({ preventScroll: true }); // "Pin this run" is off now
  });
  byId('clear-baseline').addEventListener('click', () => {
    baseline = null;
    pinned = false;
    showRun();
    writeAddress();
    byId('pin').focus({ preventScroll: true });
  });
}

/** The board's short form says so when the results are not those of the settings on the page. */
function showVerdict({ customers, wakes, ms, oracleMismatches }) {
  const passed = oracleMismatches === 0;
  const verdict = byId('verdict');
  verdict.className = `verdict ${passed ? 'pass' : 'fail'}`;
  const text = document.createElement('span');
  text.textContent = passed
    ? `All ${formatCount(customers)} simulated waiting times equal an exact calculation`
    : `Check failed: ${formatCount(oracleMismatches)} of ${formatCount(customers)} simulated waiting times differ from the exact calculation`;
  verdict.replaceChildren(verdictIcon(passed), text);
  setText('speed', `Your browser took ${formatMilliseconds(ms)} ms to simulate ${formatCount(customers)} jobs (${formatCount(wakes)} steps) and check them.`);
  if (errors.size > 0) {
    byId('checked').className = 'checked';
    setText('checked', 'Still showing the last run');
    return;
  }
  const short = document.createElement('span');
  short.textContent = passed ? `${formatCount(customers)} waits checked` : 'Check failed';
  byId('checked').className = `checked ${passed ? 'pass' : 'fail'}`;
  byId('checked').replaceChildren(verdictIcon(passed), short);
}

function verdictIcon(passed) {
  const template = document.createElement('template');
  const mark = passed ? 'm7 12.5 3.5 3.5L17 9' : 'm8 8 8 8m0-8-8 8';
  template.innerHTML =
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="${mark}"/></svg>`;
  return template.content;
}

function tableRow(heading, values) {
  const row = document.createElement('tr');
  const head = document.createElement('th');
  head.scope = 'row';
  head.append(heading);
  row.append(head, ...values.map((value) => {
    const cell = document.createElement('td');
    cell.textContent = value;
    return cell;
  }));
  return row;
}

/** Theory for the settings, as they change; the simulated value follows with its run. */
function showStaffing() {
  const { unit } = settings;
  const body = byId('staffing').tBodies[0];
  const focused = body.contains(document.activeElement) ? document.activeElement.dataset.servers : null;
  const rows = staffing(settings, LIMITS.servers.max);
  const simulated = current && current.unit === unit && current.model.servers === settings.servers;
  // One unit down the column, so that a shorter wait never has the larger number.
  const shown = rows.length ? durationUnit(rows[0].meanWait, unit) : unit;
  const keepsUp = rows.some((row) => row.current);
  setSentence(
    'staffing-about',
    rows.length
      ? `For a job every ${everyText(settings.arrivalRate)}, each taking ${everyText(settings.serviceRate)} to run` +
          `${keepsUp ? '' : `, ${machines(settings.servers)} cannot keep up`}. Choose a row to simulate it.`
      : `More than ${LIMITS.servers.max}, the most this page can simulate. See the note under “Load”.`,
  );
  byId('staffing').classList.toggle('not-run', !keepsUp);
  byId('staffing').hidden = rows.length === 0;
  body.replaceChildren(...rows.map((row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.servers = row.servers;
    button.textContent = machines(row.servers);
    button.setAttribute('aria-pressed', String(row.current));
    const line = tableRow(button, [
      formatDuration(row.meanWait, unit, shown),
      formatPercent(row.probabilityOfWaiting),
      row.current ? (simulated ? formatDuration(current.result.meanWait, unit, shown) : '–') : '',
    ]);
    line.classList.toggle('current', row.current);
    return line;
  }));
  if (focused) (body.querySelector(`[data-servers="${focused}"]`) ?? body.querySelector('button'))?.focus({ preventScroll: true });
}

function showNumbers(result, theory, before) {
  const rows = [
    ['Average wait for a machine', 'meanWait', duration, theory.meanWait],
    ['Jobs that had to wait', 'waitedFraction', formatPercent, theory.probabilityOfWaiting],
    ['Average lead time, arrival to finish', 'meanSystemTime', duration, theory.meanSystemTime],
    ['Time machines were running', 'utilisation', formatPercent, theory.utilisation],
    ['Longest wait for a machine', 'maxWait', duration],
  ];
  setText(
    'numbers-about',
    'Both averages include the jobs that did not have to wait. ' +
      (theory.steady ? 'Theory sets no limit to the longest wait.' : 'An overloaded queue never settles, so theory has no values for it.'),
  );
  setText('numbers-earlier', earlierHeading());
  byId('numbers-table').classList.toggle('alone', !before);
  byId('numbers').replaceChildren(...rows.map(([name, field, format, expected]) =>
    tableRow(name, [
      format(result[field]),
      expected === undefined ? '–' : format(expected),
      before ? format(before.result[field]) : '–',
    ])));
}

function showCharts(theory, before, difference) {
  const { result, unit } = current;
  const steadyMeanWait = theory.steady ? theory.meanWait : null;
  // One unit for both charts of waits, so that they can be read together.
  const shown = durationUnit(result.meanWait, unit);
  const earlier = before?.result ?? null;
  charts.waits(result, { unit, shown, baseline: earlier, earlierName: earlierName() });
  charts.runningMean(result, { unit, shown, baseline: earlier, earlierName: earlierName(), steadyMeanWait });
  setSentence('waits-summary', waitsSummary(result, unit, shown));
  setSentence('in-system-summary', inSystemSummary(result, unit, clockUnit()));
  setSentence('running-mean-summary', runningMeanSummary(result, steadyMeanWait, unit));
  const offScale = earlier && !shareScale(result, earlier);
  const name = before ? `${earlierHeading()}${inBrackets(difference)}` : '';
  setText('waits-earlier', name);
  setText('running-mean-earlier', offScale ? `${earlierHeading()}: ${duration(earlier.meanWait)}, above this scale` : name);
  for (const key of document.querySelectorAll('.earlier-key')) key.hidden = !before;
  for (const details of document.querySelectorAll('.chart details')) fillTable(details);
}

const clockUnit = () => durationUnit(current.result.endTime, current.unit);

const TABLES = {
  'in-system-figure': ({ result: { inSystem, endTime }, model: { servers }, unit }) => ({
    headings: ['Simulated time', 'Jobs waiting', 'Jobs running'],
    rows: Array.from(inSystem, (n, i) => [
      formatDuration((endTime * i) / (inSystem.length - 1), unit, clockUnit()),
      formatCount(Math.max(0, n - servers)),
      formatCount(Math.min(n, servers)),
    ]),
  }),
  'waits-figure': ({ result, unit }) => ({
    headings: ['Time since joining the queue', 'Jobs still waiting'],
    rows: Array.from(stillWaiting(result), (share, i, all = result.waitHistogram.length) => [
      formatDuration((result.histogramMax * i) / all, unit, durationUnit(result.meanWait, unit)),
      formatPercent(share),
    ]),
  }),
  'running-mean-figure': ({ result: { runningMeanWait, customers }, unit }) => ({
    headings: ['Jobs counted so far', 'Their average wait'],
    rows: Array.from(runningMeanWait, (mean, i) => [
      formatCount(Math.ceil((customers * (i + 1)) / runningMeanWait.length)),
      formatDuration(mean, unit),
    ]),
  }),
};

/** Builds a chart's table, only while it is open. */
function fillTable(details) {
  if (!details.open || !current) return;
  const figure = details.closest('figure');
  const { headings, rows } = TABLES[figure.id](current);
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const heading of headings) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = heading;
    head.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) line.insertCell().textContent = value;
  }
  const box = details.querySelector('.table');
  box.tabIndex = 0;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', `${figure.querySelector('h2').textContent}, table`);
  box.replaceChildren(table);
}

/** Spoken once the runs rest, not for every step of a drag. */
const announce = afterQuiet(QUIET_MS, () => {
  if (errors.size) return setText('announce', [...errors.values()].map(({ message }) => message).join(' '));
  if (!current) return;
  setText('announce', `${byId('sentence').textContent} ${baseline ? byId('difference').textContent : ''} ${byId('verdict').textContent}.`);
});

// ---- The queue at one moment -----------------------------------------------

function showMoment(index) {
  if (!current) return;
  current.moment = index;
  const { result, model, unit } = current;
  const inSystem = result.inSystem[index];
  const serving = Math.min(model.servers, inSystem);
  const waiting = inSystem - serving;
  const shown = clockUnit();
  const time = formatDuration((result.endTime * index) / (result.inSystem.length - 1), unit, shown);
  const hidden = drawLane(byId('lane'), { servers: model.servers, inSystem });

  const line = waiting === 0 ? 'No job is waiting' : `${formatCount(waiting)} ${waiting === 1 ? 'job is' : 'jobs are'} waiting`;
  const beyond = hidden > 0 ? ` (${formatCount(hidden)} more than fit in the picture)` : '';
  const busiest = index === indexOfMaximum(result.inSystem) ? 'The busiest moment. ' : '';
  const caption = `${busiest}${line}${beyond}, and ${busyWords(serving, model.servers)}.`;
  setText('moment-caption', caption);
  setText('moment-time', `After ${time} of ${formatDuration(result.endTime, unit, shown)}`);
  byId('moment').value = index;
  byId('moment').setAttribute('aria-valuetext', `After ${time}. ${caption}`);
  fillTrack(byId('moment'));
  charts.inSystem(result, { unit, shown, servers: model.servers, moment: index });
}

function busyWords(serving, all) {
  if (all === 1) return `the machine is ${serving ? 'running' : 'free'}`;
  if (serving === all) return `all ${all} machines are running`;
  return `${serving || 'none'} of the ${all} machines ${serving > 1 ? 'are' : 'is'} running`;
}

let playing = null;

function stopPlaying() {
  if (playing) writeAddress(); // not for every frame
  clearInterval(playing);
  playing = null;
  setText('play', 'Play the run');
}

function connectMoment() {
  byId('moment').addEventListener('input', ({ target }) => {
    stopPlaying();
    current.scrubbed = true;
    showMoment(target.valueAsNumber);
    writeAddress();
  });
  // Playing is motion; the slider shows the same moments one at a time.
  const offerPlaying = () => {
    if (stillness.matches) stopPlaying();
    byId('play').hidden = stillness.matches;
  };
  stillness.addEventListener('change', offerPlaying);
  offerPlaying();
  byId('play').addEventListener('click', () => {
    if (playing) return stopPlaying();
    const last = current.result.inSystem.length - 1;
    // Resume where the visitor left off; otherwise start at the beginning.
    if (current.moment === last || !current.scrubbed) showMoment(0);
    current.scrubbed = true;
    setText('play', 'Pause');
    playing = setInterval(() => {
      showMoment(current.moment + 1);
      if (current.moment === last) stopPlaying();
    }, PLAY_FRAME_MS);
  });
  new ResizeObserver(() => {
    if (current) drawLane(byId('lane'), { servers: current.model.servers, inSystem: current.result.inSystem[current.moment] });
  }).observe(byId('lane'));
}

// ---- The introduction ------------------------------------------------------

/** Brings a part of the page to the top of the window. */
const goTo = (part, behavior) => part.scrollIntoView({ behavior, block: 'start' });

// The links of the introduction leave the address alone: it holds the state of the lab.
for (const link of document.querySelectorAll(':is(.first, .story) a[href^="#"]')) {
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // a new tab or window
    event.preventDefault();
    const part = document.querySelector(link.getAttribute('href'));
    part.focus({ preventScroll: true });
    goTo(part, stillness.matches ? 'instant' : 'smooth');
  });
}

/** Only the page of a public repository has a command to copy: see web/go-public.mjs. */
function connectCommand() {
  const button = byId('copy-command');
  const reset = afterQuiet(CONFIRM_MS, () => { button.textContent = 'Copy'; });
  button?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(byId('command').textContent);
      button.textContent = 'Copied';
      setText('announce', 'Command copied');
      reset();
    } catch {
      getSelection().selectAllChildren(byId('command')); // to be copied by hand
    }
  });
}

const MONTH_WIDTH = 260; // the picture is drawn this wide and scaled to its place
const IN_SIGHT = 0.2; // the share of it that has to be on screen for it to move

/** Runs the month in the picture on the engine, once for each number of machines, in a worker of its own. */
function runMonth(counts) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const results = [];
    const end = (settle, value) => {
      worker.terminate();
      settle(value);
    };
    worker.addEventListener('message', ({ data: { id, result, error } }) => {
      if (error !== undefined || result.mock || result.oracleMismatches > 0) return end(reject, error);
      results[id] = result;
      if (results.filter(Boolean).length === counts.length) end(resolve, results);
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      end(reject, event.message);
    });
    counts.forEach((servers, id) => {
      const { unit: _unit, ...model } = PICTURED_MONTH;
      worker.postMessage({ id, model: { ...model, servers } });
    });
  });
}

/**
 * The file has a still picture of the month, recorded from the engine, and it stays when the
 * engine or the motion is not to be had. Otherwise the month is run and played once while it
 * is on screen, and rests at its longest queue again.
 */
function connectMonth() {
  const hosts = [...document.querySelectorAll('.month .lane')];
  const button = byId('play-month');
  let results = null;
  let onScreen = false;
  let playing = false;
  let hour = 0; // of the simulated month
  let shownAt = 0; // when the last frame was drawn
  let frame = null;

  const step = () => results[0].endTime / (results[0].inSystem.length - 1);
  const show = (text) => {
    hosts.forEach((host, i) => {
      const { inSystem, endTime } = results[i];
      const last = inSystem.length - 1;
      const point = Math.min(last, Math.round((hour / endTime) * last));
      drawLane(host, { servers: Number(host.dataset.machines), inSystem: inSystem[point] }, MONTH_WIDTH);
    });
    setText('month-moment', `${text} ${formatDuration(hour, PICTURED_MONTH.unit, PICTURED_MONTH.unit)}`);
  };
  const showLongest = () => {
    hour = indexOfMaximum(results[0].inSystem) * step();
    show('The longest queue, after');
  };

  // Asks for frames only while there is something to move.
  const advance = (now) => {
    frame = null;
    if (!playing || !onScreen) return;
    if (now - shownAt >= PLAY_FRAME_MS) {
      shownAt = now;
      hour += step();
      if (hour > Math.max(...results.map(({ endTime }) => endTime))) {
        setPlaying(false);
        showLongest();
        hour = 0;
        return;
      }
      show('After');
    }
    frame = requestAnimationFrame(advance);
  };
  const setPlaying = (on) => {
    playing = on;
    button.textContent = on ? 'Pause' : 'Play the month';
    if (on) frame ??= requestAnimationFrame(advance);
  };
  const offerPlaying = () => {
    button.hidden = !results || stillness.matches;
    if (results && stillness.matches) {
      setPlaying(false);
      showLongest();
      hour = 0;
    }
  };
  const start = async () => {
    try {
      results = await runMonth(hosts.map((host) => Number(host.dataset.machines)));
    } catch {
      return; // the recorded picture stays; the lab says what is wrong
    }
    setText('month-source', 'Run in your browser just now.');
    offerPlaying();
    if (!stillness.matches) setPlaying(true);
  };

  button.addEventListener('click', () => setPlaying(!playing));
  stillness.addEventListener('change', offerPlaying);
  let asked = false;
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).intersectionRatio >= IN_SIGHT;
    if (!onScreen) return;
    if (!asked) start();
    asked = true;
    if (playing) setPlaying(true);
  }, { threshold: IN_SIGHT }).observe(document.querySelector('.month'));
}

// ---- Start ----------------------------------------------------------------

const runner = createRunner({ onStart: showBusy, onResult: showResult, onError: showError });
connectControls();
connectComparison();
connectMoment();
byId('copy-link').addEventListener('click', copyLink);
for (const details of document.querySelectorAll('.chart details')) {
  details.addEventListener('toggle', () => fillTable(details));
}

/** Adds to what the page says about the link it was opened with. */
function noteOnLink(text) {
  const note = byId('link-note');
  note.textContent = note.hidden ? text : `${note.textContent} ${text}`;
  note.hidden = false;
}
const noteNoBaseline = () => noteOnLink('The run this link compares with cannot be used, so there is no comparison.');

function dropLinkedBaseline() {
  baselineFailed = false;
  if (!baseline) return;
  baseline = null;
  pinned = false;
  noteNoBaseline();
}

const isBaseline = (name) => name === 'pinned' || name === 'before';
const replaced = link.problems.filter((name) => !isBaseline(name));
if (replaced.length > 0) {
  // The link's own parameter names mean nothing to a visitor.
  const plain = { servers: 'machines', served: 'time per job', per: 'time unit', customers: 'jobs' };
  noteOnLink(`This link had settings the page cannot use (${replaced.map((name) => plain[name] ?? name).join(', ')}). They were replaced; check the settings below.`);
}
if (link.problems.some(isBaseline)) noteNoBaseline();
showSettings();
// Someone who shares a result shares the lab. A reload, or Back, stays where it was, and a
// link to a part of the page goes to that part; the browser does both.
const opened = performance.getEntriesByType('navigation')[0]?.type ?? 'navigate';
if (opened === 'navigate' && !location.hash && opensAtLab(location.search)) goTo(byId('lab'), 'instant');
document.documentElement.classList.remove('opening');
flushAddress();
run();
connectMonth();
connectCommand();
