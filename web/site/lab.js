// The page: reads the settings, asks the worker for a run, shows the result.
import {
  createHistogram,
  createInSystemChart,
  createRunningMeanChart,
  histogramSummary,
  indexOfMaximum,
  inSystemSummary,
  runningMeanSummary,
} from './charts.js';
import { formatCount, formatMilliseconds, formatPercent, formatQuantity } from './format.js';
import { drawLane } from './lane.js';
import { erlangC, hasSteadyState, trafficIntensity } from './theory.js';

const PRESETS = [
  { name: 'Quiet clinic', servers: 2, arrivalRate: 1, serviceRate: 1 },
  { name: 'Busy call centre', servers: 8, arrivalRate: 14, serviceRate: 2 },
  { name: 'Overloaded', servers: 3, arrivalRate: 4, serviceRate: 1.2 },
];
const DEBOUNCE_MS = 150;
const BUSY_AFTER_MS = 200; // shorter runs finish without a flicker
const PLAY_FRAME_MS = 60;

const FIELDS = {
  servers: { whole: true, name: 'servers' },
  arrivalRate: { whole: false, name: 'an arrival rate' },
  serviceRate: { whole: false, name: 'a service rate' },
  seed: { whole: true, name: 'a seed' },
};

const byId = (id) => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };

// ---- Settings -------------------------------------------------------------

function problemWith(field) {
  const input = byId(field);
  const { whole, name } = FIELDS[field];
  const value = input.valueAsNumber;
  const inRange = value >= Number(input.min) && value <= Number(input.max);
  if (inRange && (!whole || Number.isSafeInteger(value))) return null;
  const kind = whole ? 'a whole number' : 'a number';
  return `Enter ${name} as ${kind} from ${formatLimit(input.min)} to ${formatLimit(input.max)}.`;
}

const formatLimit = (limit) => new Intl.NumberFormat('en').format(Number(limit));

/** The settings as an engine model, or null while one of them is not usable. */
function readModel() {
  let usable = true;
  for (const field of Object.keys(FIELDS)) {
    const problem = problemWith(field);
    byId(field).setAttribute('aria-invalid', String(problem !== null));
    byId(`${field}-error`).hidden = problem === null;
    setText(`${field}-error`, problem ?? '');
    if (problem) usable = false;
  }
  if (!usable) return null;
  return {
    servers: byId('servers').valueAsNumber,
    arrivalRate: byId('arrivalRate').valueAsNumber,
    serviceRate: byId('serviceRate').valueAsNumber,
    customers: Number(document.querySelector('input[name="customers"]:checked').value),
    seed: byId('seed').valueAsNumber,
  };
}

function showLoad(model) {
  const rho = model && trafficIntensity(model);
  const steady = model && hasSteadyState(model);
  setText('rho', model ? rho.toFixed(3) : '–');
  byId('rho-bar').style.width = model ? `${Math.min(100, rho * 100)}%` : '0';
  byId('rho-bar').classList.toggle('over', Boolean(model) && !steady);
  byId('overload').hidden = !model || steady;
  // Written only on a change, so that a screen reader hears it once.
  const notice = !model || steady
    ? ''
    : 'Customers arrive at least as fast as the servers can serve them, so the line grows without bound. The results describe a queue that never settles.';
  if (byId('overload').textContent !== notice) setText('overload', notice);
}

function showPresets(model) {
  byId('presets').querySelectorAll('button').forEach((button, i) => {
    const { servers, arrivalRate, serviceRate } = PRESETS[i];
    const chosen = model?.servers === servers && model.arrivalRate === arrivalRate && model.serviceRate === serviceRate;
    button.setAttribute('aria-pressed', String(Boolean(chosen)));
  });
}

function setField(field, value) {
  byId(field).value = value;
  const slider = byId(`${field}-range`);
  if (slider) slider.value = value;
}

function connectControls() {
  for (const preset of PRESETS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = preset.name;
    button.addEventListener('click', () => {
      for (const field of ['servers', 'arrivalRate', 'serviceRate']) setField(field, preset[field]);
      settingsChanged();
    });
    byId('presets').append(button);
  }
  for (const button of document.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => {
      const { min, max, valueAsNumber } = byId('servers');
      const next = (Number.isFinite(valueAsNumber) ? Math.round(valueAsNumber) : 1) + Number(button.dataset.step);
      setField('servers', Math.max(Number(min), Math.min(Number(max), next)));
      settingsChanged();
    });
  }
  byId('new-seed').addEventListener('click', () => {
    setField('seed', Math.floor(Math.random() * 1_000_000));
    settingsChanged();
  });
  byId('controls').addEventListener('input', ({ target }) => {
    if (target.type === 'range') byId(target.id.replace('-range', '')).value = target.value;
    else if (byId(`${target.id}-range`) && target.value) byId(`${target.id}-range`).value = target.value;
    settingsChanged();
  });
  byId('controls').addEventListener('submit', (event) => event.preventDefault());
}

let debounce;

function settingsChanged() {
  const model = readModel();
  showLoad(model);
  showPresets(model);
  stopPlaying();
  clearTimeout(debounce);
  runner.cancel();
  byId('results').classList.add('stale');
  if (model) debounce = setTimeout(() => runner.request(model), DEBOUNCE_MS);
  else stopBusy();
}

// ---- Runs -----------------------------------------------------------------

/**
 * Sends models to the worker one at a time. Only the newest request matters: it
 * waits for the run in progress, whose result is then dropped.
 */
function createRunner({ onStart, onResult, onError }) {
  let worker = null;
  let running = null;
  let waiting = null;
  let lastId = 0;

  function start(model) {
    worker ??= startWorker();
    running = { id: ++lastId, model, wanted: true };
    onStart(model);
    worker.postMessage({ id: running.id, model });
  }

  function finish(report) {
    const { wanted } = running;
    running = null;
    if (waiting) {
      const model = waiting;
      waiting = null;
      start(model);
    } else if (wanted) {
      report();
    }
  }

  function startWorker() {
    const started = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    started.addEventListener('message', ({ data }) => {
      if (data.id !== running?.id) return;
      const { model } = running;
      finish(() => (data.error === undefined ? onResult(data.result, model) : onError(data.error)));
    });
    started.addEventListener('error', (event) => {
      event.preventDefault();
      started.terminate();
      worker = null;
      if (running) finish(() => onError(event.message || 'its files could not be loaded'));
    });
    return started;
  }

  return {
    request(model) {
      if (running) {
        waiting = model;
        onStart(model);
      } else {
        start(model);
      }
    },
    cancel() {
      waiting = null;
      if (running) running.wanted = false;
    },
  };
}

let busyTimer;

function showBusy({ customers }) {
  clearTimeout(busyTimer);
  byId('results').setAttribute('aria-busy', 'true');
  busyTimer = setTimeout(() => {
    byId('progress').classList.add('running');
    setText('speed', `Simulating ${formatCount(customers)} customers.`);
  }, BUSY_AFTER_MS);
}

function stopBusy() {
  clearTimeout(busyTimer);
  byId('progress').classList.remove('running');
  byId('results').setAttribute('aria-busy', 'false');
}

function showError(message) {
  stopBusy();
  byId('results').hidden = true;
  byId('run-error').hidden = false;
  setText('run-error', `The simulation did not run: ${message.replace(/\.$/, '')}. Change a setting to try again.`);
  current = null;
  byId('lane').replaceChildren();
  setText('moment-caption', 'No run to show.');
  setText('moment-time', '');
  byId('moment').disabled = true;
  byId('play').disabled = true;
}

// ---- Results --------------------------------------------------------------

const charts = {
  histogram: createHistogram(byId('histogram')),
  inSystem: createInSystemChart(byId('in-system')),
  runningMean: createRunningMeanChart(byId('running-mean')),
};

let current = null; // the run on display: { result, model, theory, moment, scrubbed }

function showResult(result, model) {
  stopBusy();
  byId('results').classList.remove('stale');
  const theory = erlangC(model);
  current = { result, model, theory, moment: indexOfMaximum(result.inSystem), scrubbed: false };
  byId('run-error').hidden = true;
  byId('results').hidden = false;
  byId('mock-note').hidden = !result.mock;
  showVerdict(result);
  showNumbers(result, theory);
  showCharts();
  byId('moment').max = result.inSystem.length - 1;
  byId('moment').disabled = false;
  byId('play').disabled = false;
  showMoment(current.moment);
}

function showVerdict({ customers, wakes, ms, oracleMismatches }) {
  const passed = oracleMismatches === 0;
  const verdict = byId('verdict');
  verdict.className = `verdict ${passed ? 'pass' : 'fail'}`;
  const text = document.createElement('span');
  text.textContent = passed
    ? `All ${formatCount(customers)} waiting times equal the exact Kiefer-Wolfowitz recursion`
    : `Check failed: ${formatCount(oracleMismatches)} of ${formatCount(customers)} waiting times differ from the exact Kiefer-Wolfowitz recursion`;
  verdict.replaceChildren(verdictIcon(passed), text);
  setText('speed', `${formatCount(customers)} customers, ${formatCount(wakes)} wakes, simulated and checked in ${formatMilliseconds(ms)} ms`);
}

function verdictIcon(passed) {
  const template = document.createElement('template');
  const mark = passed ? 'm7 12.5 3.5 3.5L17 9' : 'm8 8 8 8m0-8-8 8';
  template.innerHTML =
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="${mark}"/></svg>`;
  return template.content;
}

function showNumbers(result, theory) {
  setText('mean-wait', formatQuantity(result.meanWait));
  setText('waited', formatPercent(result.waitedFraction));
  setText('system-time', formatQuantity(result.meanSystemTime));
  setText('utilisation', formatPercent(result.utilisation));
  setText('max-wait', formatQuantity(result.maxWait));

  const steady = (format, value) => (theory.steady ? `Theory: ${format(value)}` : '');
  setText('mean-wait-theory', theory.steady ? steady(formatQuantity, theory.meanWait) : 'No steady state');
  setText('waited-theory', steady(formatPercent, theory.probabilityOfWaiting));
  setText('system-time-theory', steady(formatQuantity, theory.meanSystemTime));
  setText('utilisation-theory', steady(formatPercent, theory.utilisation));
  setText(
    'caveat',
    theory.steady
      ? 'Times are in time units. “Theory” is the M/M/c steady state (Erlang C): the average over an endless run. A finite run that starts empty differs from it, less so with more customers.'
      : 'Times are in time units. With ρ at or above 1 there is no steady state to compare with, and more customers make these waits longer.',
  );
}

function showCharts() {
  const { result, theory } = current;
  const steadyMeanWait = theory.steady ? theory.meanWait : null;
  charts.histogram(result);
  charts.runningMean(result, steadyMeanWait);
  setText('histogram-summary', histogramSummary(result));
  setText('in-system-summary', inSystemSummary(result));
  setText('running-mean-summary', runningMeanSummary(result, steadyMeanWait));
  for (const details of document.querySelectorAll('.chart details')) fillTable(details);
}

const TABLES = {
  'in-system-figure': ({ result: { inSystem, endTime }, model: { servers } }) => ({
    headings: ['Time', 'Waiting', 'Being served'],
    rows: Array.from(inSystem, (n, i) => [
      formatQuantity((endTime * i) / (inSystem.length - 1)),
      formatCount(Math.max(0, n - servers)),
      formatCount(Math.min(n, servers)),
    ]),
  }),
  'histogram-figure': ({ result: { waitHistogram, histogramMax } }) => ({
    headings: ['Wait from', 'to', 'Customers'],
    rows: Array.from(waitHistogram, (n, i) => [
      formatQuantity((histogramMax * i) / waitHistogram.length),
      formatQuantity((histogramMax * (i + 1)) / waitHistogram.length),
      formatCount(n),
    ]),
  }),
  'running-mean-figure': ({ result: { runningMeanWait, customers } }) => ({
    headings: ['First customers', 'Mean wait'],
    rows: Array.from(runningMeanWait, (mean, i) => [
      formatCount(Math.ceil((customers * (i + 1)) / runningMeanWait.length)),
      formatQuantity(mean),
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

// ---- The line at one moment -----------------------------------------------

function showMoment(index) {
  if (!current) return;
  current.moment = index;
  const { result, model: { servers } } = current;
  const inSystem = result.inSystem[index];
  const serving = Math.min(servers, inSystem);
  const waiting = inSystem - serving;
  const time = (result.endTime * index) / (result.inSystem.length - 1);
  const hidden = drawLane(byId('lane'), { servers, inSystem });

  const line = waiting === 0 ? 'Nobody is waiting' : `${formatCount(waiting)} ${waiting === 1 ? 'customer is' : 'customers are'} waiting`;
  const beyond = hidden > 0 ? ` (${formatCount(hidden)} more than fit in the picture)` : '';
  const caption = `${line}${beyond}; ${serving} of ${servers} ${servers === 1 ? 'server' : 'servers'} busy.`;
  setText('moment-caption', caption);
  setText('moment-time', `Time ${formatQuantity(time)} of ${formatQuantity(result.endTime)}`);
  byId('moment').value = index;
  byId('moment').setAttribute('aria-valuetext', `Time ${formatQuantity(time)}. ${caption}`);
  charts.inSystem(result, servers, index);
}

let playing = null;

function stopPlaying() {
  clearInterval(playing);
  playing = null;
  setText('play', 'Play the run');
}

function connectMoment() {
  byId('moment').addEventListener('input', ({ target }) => {
    stopPlaying();
    current.scrubbed = true;
    showMoment(target.valueAsNumber);
  });
  // Playing is motion; the slider shows the same moments one at a time.
  const stillness = matchMedia('(prefers-reduced-motion: reduce)');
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

// ---- Start ----------------------------------------------------------------

const runner = createRunner({ onStart: showBusy, onResult: showResult, onError: showError });
connectControls();
connectMoment();
for (const details of document.querySelectorAll('.chart details')) {
  details.addEventListener('toggle', () => fillTable(details));
}
settingsChanged();
