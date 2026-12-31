// Tests for the page. Run: node web/site/page.test.mjs
//
// The unit tests need only node. The browser tests drive a headless Chrome over
// its debugging protocol; without Chrome they are skipped, and the run says so.
//   CHROME=path     use this Chrome
//   CHROME_FLAGS    extra flags for it, separated by spaces (CI passes --no-sandbox)
//   LAB_SHOTS=dir   also save screenshots into this directory
import { releasePage } from '../release.mjs';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { inSystemSummary, linearScale, nearestIndex, referenceLabelY, runningMeanSummary, stillWaiting, tickLabels, ticksCovering, ticksUpTo, tickStep, valueAt, waitsSummary } from './charts.js';
import { formatPercent } from './format.js';
import { placeInQueue, queueCapacity } from './lane.js';
import { BINS, loadEngine, POINTS } from './mock-engine.js';
import {
  DEFAULTS, everyToRate, LIMITS, MOMENTS, nearestStop, parseQuery, parseState, RATE_STOPS, rateToEvery, SCENARIOS, serviceStops,
  SIZES, stateToQuery, toQuery, unitPower,
} from './settings.js';
import * as settingsModule from './settings.js';
import { erlangC, growthRate, hasSteadyState, smallestStableServers, staffing } from './theory.js';
import { changeIn, differenceWords, durationUnit, formatDuration, inUnit, overloadSentence, resultSentence } from './words.js';

const SITE = fileURLToPath(new URL('.', import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.LAB_SHOTS;

// The page has two states: today's, and the one for a public repository, which
// web/go-public.mjs makes. Both are tested, the second on a copy of the site.
const node = async (script, ...args) => (await promisify(execFile)(process.execPath, [join(SITE, '..', script), ...args])).stdout.trim();
const PUBLIC_SITE = await mkdtemp(join(tmpdir(), 'lab-public-'));
await cp(SITE, PUBLIC_SITE, { recursive: true });
async function preparePublicCopy() {
  const path = join(PUBLIC_SITE, 'index.html');
  const { after } = await releasePage(await readFile(path, 'utf8'));
  await writeFile(path, after);
}
const isPublic = (await node('go-public.mjs', '--check')) === 'public';

const tests = [];
const test = (name, options, run = options) => {
  if (options.skip) console.log(`skip  ${name}`);
  else tests.push({ name, run });
};
const near = (actual, expected, tolerance = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
const sum = (values) => values.reduce((total, value) => total + value, 0);

// ---- Theory ---------------------------------------------------------------

test('the page states the size of the engine file as it is', async () => {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const bytes = (await readFile(join(here, 'lab.wasm'))).length;
  const html = await readFile(join(here, 'index.html'), 'utf8');
  const stated = [...html.matchAll(/(\d+)(?:&nbsp;| )KB/g)].map(([, size]) => Number(size));
  assert.ok(stated.length > 0, 'the page no longer states the size');
  for (const size of stated) assert.equal(size, Math.round(bytes / 1000));
});

test('Erlang C: M/M/1 at half load', () => {
  const theory = erlangC({ servers: 1, arrivalRate: 1, serviceRate: 2 });
  assert.equal(theory.steady, true);
  near(theory.probabilityOfWaiting, 0.5);
  near(theory.meanWait, 0.5 / (2 - 1));
  near(theory.meanSystemTime, 1);
});

test('Erlang C: M/M/2 with both rates 1', () => {
  const theory = erlangC({ servers: 2, arrivalRate: 1, serviceRate: 1 });
  near(theory.probabilityOfWaiting, 1 / 3);
  near(theory.meanWait, 1 / 3);
});

test('Erlang C: no steady state at or above full load', () => {
  assert.equal(erlangC({ servers: 1, arrivalRate: 1, serviceRate: 1 }).steady, false);
  assert.equal(erlangC({ servers: 3, arrivalRate: 4, serviceRate: 1.2 }).steady, false);
  // 3 * 0.1 exceeds 0.3 in floating point; this is still full load.
  assert.equal(hasSteadyState({ servers: 3, arrivalRate: 0.3, serviceRate: 0.1 }), false);
  assert.equal(hasSteadyState({ servers: 1, arrivalRate: 19.9, serviceRate: 20 }), true);
});

test('the smallest number of servers that keeps up', () => {
  assert.equal(smallestStableServers({ arrivalRate: 0.5, serviceRate: 0.2 }), 3);
  assert.equal(smallestStableServers({ arrivalRate: 3, serviceRate: 1 }), 4, 'full load does not keep up');
  assert.equal(smallestStableServers({ arrivalRate: 0.3, serviceRate: 0.1 }), 4);
  assert.equal(smallestStableServers({ arrivalRate: 0.01, serviceRate: 100 }), 1);
});

test('the line grows by arrivals minus capacity', () => {
  near(growthRate({ servers: 2, arrivalRate: 0.5, serviceRate: 0.2 }), 0.1);
  assert.equal(growthRate({ servers: 3, arrivalRate: 0.3, serviceRate: 0.1 }), 0, 'full load, whatever the rounding');
  assert.equal(growthRate({ servers: 3, arrivalRate: 3, serviceRate: 1 }), 0);
});

test('staffing: one server fewer to two more, only those that keep up', () => {
  const rows = (servers, arrivalRate, serviceRate) => staffing({ servers, arrivalRate, serviceRate }, 30);
  const counts = (list) => list.map((row) => row.servers);
  assert.deepEqual(counts(rows(5, 2.5, 1)), [4, 5, 6, 7]);
  assert.deepEqual(counts(rows(3, 2.5, 1)), [3, 4, 5]);
  assert.deepEqual(counts(rows(1, 0.5, 1)), [1, 2, 3]);
  assert.deepEqual(counts(rows(2, 0.5, 0.2)), [3, 4, 5], 'overloaded: starts at the first that keeps up');
  assert.deepEqual(counts(rows(30, 2.5, 1)), [29, 30]);
  assert.deepEqual(counts(rows(3, 100, 0.01)), []);
  const [current] = rows(3, 2.5, 1);
  assert.equal(current.current, true);
  assert.equal(current.meanWait, erlangC({ servers: 3, arrivalRate: 2.5, serviceRate: 1 }).meanWait);
});

// ---- Settings -------------------------------------------------------------

test('rates and intervals convert into each other', () => {
  assert.deepEqual(rateToEvery(2.5, 'min'), { value: 24, unit: 's' });
  assert.deepEqual(rateToEvery(10, 'h'), { value: 6, unit: 'min' });
  assert.deepEqual(rateToEvery(0.5, 'min'), { value: 2, unit: 'min' });
  assert.deepEqual(rateToEvery(4, 's'), { value: 0.25, unit: 's' });
  assert.equal(everyToRate(24, 's', 'min'), 2.5);
  assert.equal(everyToRate(15, 'min', 'h'), 4);
  assert.equal(everyToRate(2, 'min', 'min'), 0.5);
});

test('slider stops: rising, in range, and every scenario sits on one', () => {
  for (const stops of [RATE_STOPS, ...['s', 'min', 'h'].map(serviceStops)]) {
    assert.ok(stops.length > 60);
    near(stops[0], LIMITS.rate.min, 1e-9);
    near(stops.at(-1), LIMITS.rate.max, 1e-9);
    stops.slice(1).forEach((stop, i) => assert.ok(stop > stops[i] && stop / stops[i] < 1.6, `${stops[i]} to ${stop}`));
  }
  for (const { settings } of SCENARIOS) {
    near(RATE_STOPS[nearestStop(RATE_STOPS, settings.arrivalRate)], settings.arrivalRate);
    const stops = serviceStops(settings.unit);
    near(stops[nearestStop(stops, 1 / settings.serviceRate)], 1 / settings.serviceRate);
  }
});

test('the running average says what it is the average of', () => {
  const settled = runningMeanSummary({ runningMeanWait: [1, 2], customers: 2000 }, 3, 'min');
  assert.match(settled, /^Each point is the average wait of all customers up to that one\. After 2,000 customers it is \S+ \S+; in theory it settles at \S+ \S+\.$/);
  const overloaded = runningMeanSummary({ runningMeanWait: [1, 2], customers: 2000 }, null, 'min');
  assert.match(overloaded, /^Each point is the average wait of all customers up to that one\. After 2,000 customers it is \S+ \S+\. In an overloaded queue it never settles\.$/);
});

test('the other chart summaries name what they count', () => {
  const waits = (waitedFraction) => waitsSummary({ waitHistogram: Float64Array.of(70, 21, 9), waitedFraction, customers: 100, histogramMax: 30 }, 'min', 'min');
  assert.equal(waits(0.6), '40.0% of customers did not wait at all. 9.0% waited 20.0 min or longer.');
  assert.equal(waits(1), 'Every customer had to wait. 9.0% waited 20.0 min or longer.');
  assert.match(inSystemSummary({ inSystem: [0, 5, 0], endTime: 10 }, 'min', 'min'), /^At its busiest, the chart shows 5 customers, waiting or in service, after 5\.00 min\. /);
});

test('a scenario says whose time its service time is', () => {
  for (const { id, about } of SCENARIOS) {
    assert.doesNotMatch(about, /\beach\b/, id);
    assert.match(about, /^\d+\u00a0servers?, a customer every .*, [\d.]+\u00a0(s|min|h) per customer$/, id);
  }
});

test('a scenario describes the settings it has', () => {
  for (const { id, about, settings } of SCENARIOS) {
    const [, servers] = /^(\d+)/.exec(about);
    assert.equal(Number(servers), settings.servers, id);
    const minutes = (text) => {
      if (text === 'hour') return 60;
      const [, amount, unit] = /^([\d.]+)\u00a0(min|h)$/.exec(text);
      return Number(amount) * (unit === 'h' ? 60 : 1);
    };
    const unit = settings.unit === 'h' ? 60 : 1;
    near(minutes(/a customer every ([^,]+),/.exec(about)[1]), unit / settings.arrivalRate, 1e-9);
    near(minutes(/, ([^,]+) per customer$/.exec(about)[1]), unit / settings.serviceRate, 1e-9);
  }
});

test('published queue scenarios keep their settings, comparisons and selected moment', () => {
  for (const [old, next] of [['mills', 'three'], ['cmm', 'two'], ['lathes', 'ten'], ['saw', 'overload']]) {
    for (const suffix of ['', '&servers=8&seed=3&pinned=servers:4&moment=17']) {
      const link = parseState('?scenario=' + old + suffix);
      assert.deepEqual(link, parseState('?scenario=' + next + suffix));
      assert.deepEqual(link.problems, []);
      assert.doesNotMatch(stateToQuery(link), new RegExp('scenario=' + old));
    }
  }
});

test('a link carries the settings exactly', () => {
  assert.equal(toQuery(DEFAULTS), '?scenario=three&servers=3&arrivals=1&served=0.4&per=hour&customers=10000&seed=1');
  const own = { servers: 4, arrivalRate: everyToRate(35, 's', 'min'), serviceRate: everyToRate(7, 'min', 'min'), unit: 'min', customers: 1000, seed: 42 };
  assert.equal(toQuery(own), '?servers=4&arrivals=60/35&served=1/7&per=minute&customers=1000&seed=42');
  for (const settings of [DEFAULTS, own, ...SCENARIOS.map((scenario) => ({ ...DEFAULTS, ...scenario.settings }))]) {
    assert.deepEqual(parseQuery(toQuery(settings)), { settings, problems: [] });
  }
  const odd = { ...own, arrivalRate: 1.2345678901, serviceRate: Math.PI };
  assert.deepEqual(parseQuery(toQuery(odd)).settings, odd);
});

test('a link with missing, unusable or extreme settings still gives usable ones', () => {
  assert.deepEqual(parseQuery(''), { settings: DEFAULTS, problems: [] });
  assert.deepEqual(parseQuery('?utm_source=x').problems, []);
  assert.deepEqual(parseQuery('?scenario=lathes').settings, { ...DEFAULTS, ...SCENARIOS.find(({ id }) => id === 'ten').settings });
  const clamped = parseQuery('?servers=999&arrivals=1e9&served=0.000001&customers=700000&seed=-4');
  assert.deepEqual(clamped.settings, { ...DEFAULTS, servers: LIMITS.servers.max, arrivalRate: 100, serviceRate: 0.01, customers: 1_000_000, seed: 0 });
  assert.deepEqual(clamped.problems, ['servers', 'arrivals', 'served', 'customers', 'seed']);
  const garbage = parseQuery('?scenario=__proto__&servers=NaN&arrivals=<script>&served=1/0&per=constructor&customers=&seed=1e999');
  assert.deepEqual(garbage.settings, DEFAULTS);
  assert.deepEqual(garbage.problems, ['scenario', 'servers', 'arrivals', 'served', 'per', 'customers', 'seed']);
});

// The original scenarios, and links that people were
// sent then: as the page wrote them, and shortened by hand.
const FORMER = {
  clinic: { servers: 3, arrivalRate: 10, serviceRate: 4, unit: 'h' },
  checkout: { servers: 4, arrivalRate: 1.5, serviceRate: 0.5, unit: 'min' },
  callcentre: { servers: 10, arrivalRate: 2, serviceRate: 0.25, unit: 'min' },
  overloaded: { servers: 2, arrivalRate: 0.5, serviceRate: 0.2, unit: 'min' },
};
const FORMER_DEFAULT = '?scenario=clinic&servers=3&arrivals=10&served=4&per=hour&customers=10000&seed=1';

test('a link with the name of a former scenario still has the numbers it had, and no complaint', () => {
  assert.deepEqual(SCENARIOS.filter(({ id }) => id in FORMER), [], 'a name that means two things');
  for (const [name, numbers] of Object.entries(FORMER)) {
    const settings = { ...DEFAULTS, ...numbers };
    assert.deepEqual(parseQuery(`?scenario=${name}`), { settings, problems: [] }, name);
    const written = toQuery(settings);
    assert.doesNotMatch(written, /scenario/, 'the page does not write the name any more');
    assert.deepEqual(parseQuery(`?scenario=${name}&${written.slice(1)}`), { settings, problems: [] }, name);
    assert.equal(parseQuery(`?scenario=${name}&servers=7`).settings.servers, 7);
  }
});

// ---- The whole state ------------------------------------------------------

const modelOf = ({ unit: _unit, ...rest }) => rest;
const DEFAULT_QUERY = '?scenario=three&servers=3&arrivals=1&served=0.4&per=hour&customers=10000&seed=1';
const plain = (settings) => ({ settings, baseline: null, pinned: false, moment: null });
const hours = (patch) => ({ model: { ...modelOf(DEFAULTS), ...patch }, power: unitPower('h') });

test('the address names the baseline by what differs from the settings', () => {
  const settings = { ...DEFAULTS, servers: 4 };
  const query = '?servers=4&arrivals=1&served=0.4&per=hour&customers=10000&seed=1';
  const cases = [
    [plain(DEFAULTS), DEFAULT_QUERY],
    [{ ...plain(settings), baseline: hours() }, `${query}&before=servers:3`],
    [{ ...plain(settings), baseline: hours(), pinned: true }, `${query}&pinned=servers:3`],
    [{ ...plain(settings), baseline: hours({ servers: 4 }), pinned: true }, `${query}&pinned=this`],
    [{ ...plain(settings), baseline: hours({ arrivalRate: 60 / 7, seed: 9 }), pinned: true, moment: 120 }, `${query}&pinned=servers:3,arrivals:60/7,seed:9&moment=120`],
    [{ ...plain(settings), baseline: { ...hours(), power: 1 }, pinned: true }, `${query}&pinned=servers:3,per:minute`],
    // A baseline renamed along with settings in another unit can end up in a unit without a name.
    [{ ...plain(settings), baseline: { ...hours(), power: 3 }, pinned: true }, `${query}&pinned=servers:3,per:216000`],
    [{ ...plain(settings), baseline: { ...hours(), power: -1 }, pinned: true }, `${query}&pinned=servers:3,per:1/60`],
  ];
  for (const [state, expected] of cases) {
    assert.equal(stateToQuery(state), expected);
    assert.deepEqual(parseState(expected), { ...state, problems: [] });
  }
  // The run before that is the same run again compares nothing, on the page as in the address.
  assert.equal(stateToQuery({ ...plain(DEFAULTS), baseline: hours() }), DEFAULT_QUERY);
  assert.deepEqual(parseState(`${DEFAULT_QUERY}&before=this`), { ...plain(DEFAULTS), problems: [] });
});

/** Repeatable random numbers. */
function randomFrom(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const whole = (min, max) => min + Math.floor(next() * (max - min + 1));
  return { next, whole, pick: (list) => list[whole(0, list.length - 1)] };
}

test('any state survives the way through the address, and always has the same one', () => {
  const { next, whole, pick } = randomFrom(20261230);
  const rate = () => pick([
    () => pick(RATE_STOPS),
    () => Math.max(0.01, Math.min(100, pick([1, 60, 3600]) / whole(1, 400))),
    () => 10 ** (next() * 4 - 2),
    () => pick([0.01, 100]),
  ])();
  const settingsAnyhow = () => (next() < 0.2 ? { ...DEFAULTS, ...pick(SCENARIOS).settings } : {
    servers: whole(1, 30), arrivalRate: rate(), serviceRate: rate(), unit: pick(['s', 'min', 'h']),
    customers: pick(SIZES), seed: pick([0, 1, whole(0, 1e6), Number.MAX_SAFE_INTEGER]),
  });
  let compared = 0;
  for (let i = 0; i < 5000; i++) {
    const settings = settingsAnyhow();
    const pinned = next() < 0.4;
    // Often one change away from the settings, as on the page.
    const other = next() < 0.5 ? settingsAnyhow() : { ...settings, [pick(['servers', 'seed'])]: whole(1, 30) };
    const same = Object.keys(settings).every((key) => settings[key] === other[key]);
    const wanted = pinned || (next() < 0.6 && !same);
    const power = next() < 0.2 ? whole(-14, 16) : unitPower(other.unit);
    const state = {
      settings,
      baseline: wanted ? { model: modelOf(other), power } : null,
      pinned,
      moment: next() < 0.3 ? whole(MOMENTS.min, MOMENTS.max) : null,
    };
    if (wanted) compared++;
    const query = stateToQuery(state);
    assert.deepEqual(parseState(query), { ...state, problems: [] }, query);
    assert.equal(stateToQuery(parseState(query)), query);
    assert.match(query, /^\?[\w=&.:,/%-]+$/, 'only characters that every program keeps in a link');
  }
  assert.ok(compared > 1500, `${compared} states with a baseline`);
});

test('a link from before baselines were in the address means what it meant', () => {
  const { pick, next } = randomFrom(7);
  const values = {
    scenario: ['clinic', 'checkout', 'callcentre', 'overloaded', 'mills', 'nonsense'],
    servers: ['1', '4', '30', '31', '2.5', '-1', '', 'x'],
    arrivals: ['10', '60/35', '1e1', '0', '1/0', '1000', '0.5'],
    served: ['4', '60/7', '3.14159', '1/2/3'],
    per: ['second', 'minute', 'hour', 'day'],
    customers: ['1000', '5000', '1000000', '-3'],
    seed: ['1', '9007199254740991', '1.5', 'NaN'],
    utm_source: ['mail'],
  };
  for (let i = 0; i < 2000; i++) {
    const query = `?${Object.entries(values).filter(() => next() < 0.6).map(([name, list]) => `${name}=${pick(list)}`).join('&')}`;
    const { settings, problems } = parseQuery(query);
    assert.deepEqual(parseState(query), { ...plain(settings), problems }, query);
  }
});

test('an unusable baseline in a link is left out and named, the settings stay', () => {
  const unusable = [
    '', 'that', 'servers', 'servers:', 'servers:99', 'servers:2.5', 'servers:3,', ',servers:3', 'servers:3,servers:4', 'arrivals:0', 'arrivals:1/0',
    'served:1e9', 'per:day', 'per:61', 'per:0', 'per:-60', 'customers:5000', 'seed:-1', 'scenario:mills', 'constructor:1', '__proto__:1', '<script>:1', 'servers:3:4',
  ];
  for (const name of ['pinned', 'before']) {
    for (const value of unusable) {
      const query = `${DEFAULT_QUERY}&${name}=${encodeURIComponent(value)}`;
      assert.deepEqual(parseState(query), { ...plain(DEFAULTS), problems: [name] }, query);
    }
  }
});

test('the moment of a link: a point of the run', () => {
  assert.deepEqual(MOMENTS, { min: 0, max: POINTS - 1 });
  for (const [text, moment, problems] of [['0', 0, []], ['239', 239, []], ['240', 239, ['moment']], ['-1', 0, ['moment']], ['1.4', 1, ['moment']], ['x', null, ['moment']]]) {
    assert.deepEqual(parseState(`?moment=${text}`), { ...plain(DEFAULTS), moment, problems }, text);
  }
});

// ---- The introduction ------------------------------------------------------

test('a link opens at the lab when it carries more than the defaults', () => {
  const atLab = settingsModule.opensAtLab;
  // The address of the page was the former default for whoever opened it and changed nothing.
  for (const query of ['', DEFAULT_QUERY, '?scenario=mills', '?scenario=clinic', FORMER_DEFAULT, '?utm_source=mail', `${DEFAULT_QUERY}&before=this`]) {
    assert.equal(atLab(query), false, query);
  }
  const more = ['?servers=4', '?seed=2', '?customers=1000', '?per=minute', '?scenario=cmm', '?scenario=checkout', FORMER_DEFAULT.replace('scenario=clinic&', ''), FORMER_DEFAULT.replace('servers=3', 'servers=4'), `${FORMER_DEFAULT}&pinned=this`, '?pinned=this', '?pinned=servers:4', '?before=servers:4', '?moment=0'];
  // Those the page cannot use as well: the lab says what was replaced.
  for (const query of [...more, '?servers=x', '?pinned=nonsense']) assert.equal(atLab(query), true, query);
});

const html = await readFile(join(SITE, 'index.html'), 'utf8');
/** The text of the first element that `opening` starts, up to `closing`. */
const textOf = (opening, closing) => {
  const from = html.indexOf(opening);
  assert.ok(from >= 0, `no ${opening}`);
  return html.slice(from, html.indexOf(closing, from)).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
};

test('every number in the introduction is checked against the example, the benchmark or a replay', async () => {
  const story = textOf('<div class="wrap story"', '<section class="band" id="lab"');
  const facts = [/5,000 random models/, /a million customers/i, /0\.13 s/, /5\.5 s/, /42 times faster/, /SimPy 4\.1\.2/,
    /0 differences/, /124 recorded SimPy programs/, /2,000 times with different seeds/, /below 1\.5 h/, /above 5\.3 h/,
    /480 customers/, /84%/, /With [34] servers/, /3\.34 h/, /31\.0 min/, /1 h/, /2\.5 h/, /897/, /376 h/];
  for (const fact of facts) assert.match(story, fact);
  // Every row of the migration table is independently checked against compiled code below.
  const prose = story.replace(textOf('<table class="mapping"', '</table>'), '');
  assert.doesNotMatch(facts.reduce((text, fact) => text.replaceAll(new RegExp(fact, 'gi'), ''), prose), /\d/);
  const header = textOf('<header', '</header>');
  assert.match(textOf('<h1>', '</h1>'), /Same events\. Faster runs\./);
  assert.match(textOf('<p class="what">', '</p>'), /discrete-event simulation library written in Blood\. It keeps SimPy’s event order/);
  assert.match(header, /million-customer queue 42 times faster/);
  const status = await readFile(join(SITE, '../../docs/status.md'), 'utf8');
  assert.match(status, /SimPy 4\.1\.2/);
  assert.match(status, /5,000 random models on both sides, and none differs/);
  assert.match(status, /124 small SimPy programs/);
  assert.match(status, /eleven distributions/);
  for (const name of ['Resource', 'PriorityResource', 'PreemptiveResource', 'Container', 'Store', 'FilterStore', 'PriorityStore', 'any_of', 'all_of']) {
    assert.ok(status.includes('`' + name + '`') && html.includes('<code>' + name + '</code>'), name);
  }
  assert.match(story, /not a drop-in replacement for SimPy/);
  assert.match(story, /seven SimPy tutorial ports/);
  assert.match(story, /eleven distributions/);
  assert.match(story, /confidence interval for each measure/);
  assert.match(status, /an interval for each measure/);
  assert.match(story, /blood map --sig 'simpulse\.\*'/);
  const guide = await readFile(join(SITE, '../../docs/porting-from-simpy.md'), 'utf8');
  assert.match(guide, /seven examples.*Each prints the same lines as its original/);
});

test('the speed, the comparison and the experiments are as the README has them', async () => {
  // What has been built, by milestone, is in docs/status.md.
  const readme = (await readFile(join(SITE, '../../README.md'), 'utf8')) + (await readFile(join(SITE, '../../docs/status.md'), 'utf8'));
  const story = textOf('<div class="wrap story"', '<section class="band" id="lab"');
  const [, fastest, slowest] = /the event loop took (\d+) to (\d+) ms/.exec(readme);
  const simpy = Number(/([\d,]+) ms in SimPy/.exec(readme)[1].replace(',', ''));
  const [, own, other] = /simpulse ([\d.]+) s\s+SimPy ([\d.]+) s/.exec(story).map(Number);
  for (const ms of [fastest, slowest]) assert.equal((ms / 1000).toFixed(2), String(own));
  assert.equal((simpy / 1000).toFixed(1), String(other));
  // Every place that says how much faster says the same, and no more than was measured.
  const faster = [...html.matchAll(/(\d+)(?:&nbsp;| )times faster/g)].map(([, times]) => Number(times));
  assert.ok(faster.length >= 2, `${faster.length} places`);
  for (const times of faster) {
    assert.equal(times, Math.floor(other / own));
    assert.ok(times <= simpy / slowest);
  }
  const css = await readFile(join(SITE, 'lab.css'), 'utf8');
  assert.ok(css.includes(`calc(100% * ${own} / ${other})`), 'the bars are not to scale');

  assert.match(readme, new RegExp(`runs ${/([\d,]+) random models/.exec(story)[1]} random models on both sides[^.]*none differs`));
  assert.ok(readme.includes(`has ${/(\d+) recorded SimPy programs/.exec(story)[1]} small SimPy programs with their recorded logs, which the design follows`));
  assert.match(story, /all seven of SimPy’s resource types/);
  assert.match(readme, /SimPy's seven resource types/);
  assert.match(story, /identical bit for bit across worker counts/);
  assert.match(readme, /The results are the same, bit for bit, for any number of workers/);
});

// How something was measured is for docs/performance.md and the paper. The page says what is true.
test('claims omit measurement conditions, hedges and unsupported superlatives', async () => {
  const parts = await Promise.all(['install', 'links', 'status', 'guides'].map((name) => readFile(join(SITE, `../when-public/${name}.html`), 'utf8')));
  const text = [html, ...parts].join(' ').replace(/<!--[^]*?-->|<script>[^]*?<\/script>/g, ' ').replace(/<[^>]+>|&nbsp;|\s+/g, ' ').replace(/\s+/g, ' ');
  assert.doesNotMatch(text, /\bApple\b|\bM1\b|\bnative|not in a browser|one computer|one queueing model|other models|will give other/i);
  assert.doesNotMatch(text, /\babout \d|for now|not released|nothing to install|\bdeliberately simple|\bsorry\b|unfortunately|one run at a time|another question/i);
  assert.doesNotMatch(text, /\bfastest\b|\bbest\b|world-class|revolutionary/i, 'a superlative that nobody can check');
});

test('before the switch, no published file has a trace of the repository', { skip: isPublic }, async () => {
  const published = Object.keys(JSON.parse(await node('publish.mjs', 'manifest')));
  assert.ok(published.includes('/index.html') && published.length > 10);
  for (const file of published) {
    assert.doesNotMatch(await readFile(join(SITE, file), 'latin1'), /git ?hub|gernot-|\.git\b|pkg add|v0\.1\.0/i, file);
  }
});

test('the switch for a public repository: once, twice, and half done', async () => {
  const page = join(PUBLIC_SITE, 'index.html');
  assert.equal(await node('go-public.mjs', '--check', PUBLIC_SITE), isPublic ? 'public' : 'private');
  await preparePublicCopy();
  const once = await readFile(page, 'utf8');
  assert.equal(await node('go-public.mjs', '--check', PUBLIC_SITE), 'public');
  await preparePublicCopy();
  assert.equal(await readFile(page, 'utf8'), once);
  assert.doesNotMatch(once, /in preparation/);
  assert.match(once, /Version [\d.]+ is out, open source under the MIT licence\./);
  if (!isPublic) assert.match(html, /The first release is in preparation\./);
  assert.equal(await readFile(join(SITE, 'index.html'), 'utf8'), html, 'the site itself is left alone');
  await writeFile(page, once.replace('>Source</a>', '>Code</a>'));
  await assert.rejects(node('go-public.mjs', '--check', PUBLIC_SITE), /mixed: .*\(links missing or out of date\)/);
  await preparePublicCopy();
  assert.equal(await readFile(page, 'utf8'), once);
});

test('the version to install is the same on the page, in the README and in the package', async () => {
  const read = (path) => readFile(join(SITE, '../..', path), 'utf8');
  const [, version] = /^\s*version: "([\d.]+)"/m.exec(await read('package.blood'));
  const [, toolchain] = /toolchain: "([\d.]+)"/.exec(await read('workspace.blood'));
  const command = /blood pkg add \S+?@v[\d.]+\d/g;
  const install = await read('web/when-public/install.html');
  const text = install.replace(/<[^>]+>/g, '');
  const readme = await read('README.md');
  const [shown, ...others] = text.match(command);
  assert.deepEqual(others, []);
  assert.ok(shown.endsWith(`@v${version}`), shown);
  assert.deepEqual([...new Set(readme.match(command))], [shown]);
  assert.match(await read('web/when-public/status.html'), new RegExp(`Version ${version.replaceAll('.', '\\.')} `));
  assert.ok(install.includes(`needs Blood ${toolchain}.`));
  // How to release moved from the README to docs/maintaining.md. It has the install command for a commit only.
  const maintaining = await read('docs/maintaining.md');
  assert.ok(maintaining.includes(`git tag v${version} && git push origin v${version}`));
  assert.deepEqual([...new Set(maintaining.match(command) ?? [])], []);
  // The whole command, with its flags, is the README's: a flag missing on the page gives a package
  // that `blood check` refuses.
  const onPage = /<code id="command">(.*?)<\/code>/.exec(install)[1].replace(/<[^>]+>/g, '');
  assert.equal(onPage, /^blood pkg add github:\S+@v\S+.*$/m.exec(readme)[0]);
  // The first program is that of docs/concepts.md, "The kernel", which the README had before.
  const program = /<pre tabindex="0"[^>]*><code>([^]*?)<\/code>/.exec(html)[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  const concepts = await read('docs/concepts.md');
  assert.equal(program, concepts.split('```blood\n')[1].split('\n```')[0]);
  const excerpt = /<pre class="excerpt"><code>([^]*?)<\/code>/.exec(html)[1].replace(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  assert.ok(program.includes(excerpt.split('\n').map((line) => '    ' + line).join('\n')));
  const output = /<samp[^>]*>(.*?)<\/samp>/.exec(html)[1].replace(/<[^>]+>/g, '');
  assert.equal(output, concepts.split('<!-- output of: shop.calendar.main -->\n```\n')[1].split('\n')[0]);
  const tags = [...html.matchAll(/<span class="(late|early|middle)">(\d+)<\/span>/g)];
  assert.deepEqual(tags.map(([, , tag]) => tag), [...excerpt.matchAll(/, (\d+)\)\?/g)].map(([, tag]) => tag));
  for (const [, colour, tag] of tags) assert.ok(html.includes('class="' + colour + '">' + (tag / 10) + '.0:' + tag));
});

const { loadEngine: loadReal } = await import('./engine.js');
const real = await loadReal(await readFile(join(SITE, 'lab.wasm')));
const replay = settingsModule.REPLAY_MODEL;

test('the replay in the picture is a run of the engine, and close to the long run', () => {
  const { servers: _servers, ...queue } = SCENARIOS[0].settings;
  for (const [key, value] of Object.entries(queue)) assert.equal(replay[key], value, `the default queue: ${key}`);
  const picture = textOf('<section class="demo"', '</section>');
  const shown = [...picture.matchAll(/With (\d+) servers\s+average wait\s+([\d.]+ (?:min|h))/g)];
  assert.deepEqual(shown.map(([, count]) => Number(count)), [3, 4]);
  const waits = shown.map(([, count, wait]) => {
    const model = { ...replay, servers: Number(count) };
    const result = real.run(model);
    assert.equal(result.oracleMismatches, 0);
    assert.equal(wait, formatDuration(result.meanWait, replay.unit), `${count} servers`);
    const { meanWait } = erlangC(model);
    near(result.meanWait, meanWait, 0.05 * meanWait);
    // The run lasts close to 480 mean interarrival times.
    near(result.endTime, 480, 0.02 * 480);
    return result.meanWait;
  });
  assert.equal(Number(/average wait drops by (\d+)%/.exec(picture)[1]), Math.floor(100 * (1 - waits[1] / waits[0])));
  assert.match(picture, new RegExp(`same ${replay.customers} customers`));
  assert.match(picture, new RegExp(`Mean arrival gap ${formatDuration(1 / replay.arrivalRate, 'h').replace('.00', '')} `));
  assert.match(picture, new RegExp(`Mean service time ${1 / replay.serviceRate} h`));
  assert.match(picture, new RegExp(`Seed ${replay.seed} `));
  // The dimension lines are to one scale: the longer wait has the whole width.
  const lengths = [...html.matchAll(/class="dimension" style="--share: ([\d.]+)"/g)].map(([, share]) => Number(share));
  assert.deepEqual(lengths, waits.map((wait) => Number((wait / Math.max(...waits)).toFixed(3))));
});

test('how much the replays differ is what the engine gives', () => {
  const story = textOf('<div class="wrap story"', '<section class="band" id="lab"');
  const times = Number(/([\d,]+) times with different seeds/.exec(story)[1].replace(',', ''));
  const waitsWith = (servers) => Array.from({ length: times }, (_, seed) => real.run({ ...replay, servers, seed: seed + 1 }).meanWait).sort((a, b) => a - b);
  const waits = waitsWith(3);
  assert.equal(/below ([\d.]+) h\b/.exec(story)[1], waits[times / 10].toFixed(1));
  assert.equal(/above ([\d.]+) h\b/.exec(story)[1], waits[(times * 9) / 10].toFixed(1));
  // The replay in the picture is an ordinary one: in the middle half of them.
  for (const [servers, all] of [[3, waits], [4, waitsWith(4)]]) {
    const { meanWait } = real.run({ ...replay, servers });
    const below = all.filter((wait) => wait < meanWait).length / times;
    assert.ok(below > 0.25 && below < 0.75, `${servers} servers: ${below}`);
  }
});

test('every migration example is a call in the compiled SimPy table', async () => {
  const table = await readFile(join(SITE, '../../docs/simpy-to-simpulse.md'), 'utf8');
  const code = (await Promise.all(['simpy_table', 'machine'].map((name) => readFile(join(SITE, `../../docs/code/${name}_tests.blood`), 'utf8')))).join('\n');
  const rows = [...html.matchAll(/<tr><td><code>(.*?)<\/code><\/td><td><code>(.*?)<\/code><\/td><\/tr>/g)];
  assert.ok(rows.length >= 9);
  for (const [, python, blood] of rows) {
    assert.ok(table.split('\n').some((row) => row.includes('`' + python + '`') && row.includes('`' + blood + '`')), python);
    assert.ok(code.includes(blood), blood);
  }
});

// Include chart text, controls and accessibility labels as well as prose.
const SHOP_WORDS = /\b(machines?|shops?|mills?|milling|lathes?|saws?|CMMs?|jobs?|spindles?|fixtures?|cnc|factory|manufacturing)\b/i;

test('the page says nothing that it no longer means', () => {
  const text = html.replace(/<!--[^]*?-->|<script>[^]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const spoken = [...html.matchAll(/(?:aria-label|content)="([^"]*)"/g)].map(([, label]) => label).join(' ');
  assert.doesNotMatch(text, SHOP_WORDS);
  assert.doesNotMatch(spoken, SHOP_WORDS);
  // The library has them now, and the page is no place for an apology.
  assert.doesNotMatch(text, /not finished|early stage|does not yet have|has no random|no statistics|no experiment/i);
  // The lab has random numbers of its own, not the library's streams.
  assert.doesNotMatch(text, /MRG32k3a/);
  // What the visitor plays with is said in full.
  const about = textOf('<section class="wrap about"', '</section>');
  for (const part of [/first come, first served/, /Any server can serve any customer/, /exponentially distributed/, /M\/M\/c/, /Erlang C/, /Kiefer-Wolfowitz/]) assert.match(about, part);
});

// ---- Words ----------------------------------------------------------------

test('durations use the unit a person would', () => {
  assert.equal(durationUnit(0.35, 'h'), 'min');
  assert.equal(durationUnit(0.001, 'h'), 's');
  assert.equal(durationUnit(300, 'min'), 'h');
  assert.equal(durationUnit(0, 'min'), 'min');
  near(inUnit(0.35, 'h', 'min'), 21, 1e-9);
  assert.equal(formatDuration(0.35, 'h'), '21.0 min');
  assert.equal(formatDuration(1.456, 'min'), '1.46 min');
  assert.equal(formatDuration(0.65, 'min'), '39.0 s');
  assert.equal(formatDuration(2646.9, 'min'), '44.1 h');
  assert.equal(formatDuration(1234.5, 'h'), '1,235 h');
  assert.equal(formatDuration(0, 'min'), '0 min');
  assert.equal(formatDuration(0.004, 's'), '<0.01 s');
});

test('the result as a sentence', () => {
  const sentence = (result, steady = true) => resultSentence(result, 'min', steady);
  assert.equal(sentence({ meanWait: 1.46, waitedFraction: 0.727 }), 'Customers waited 1.5 min on average. 73% had to wait.');
  assert.equal(sentence({ meanWait: 0, waitedFraction: 0 }), 'No customer had to wait. A server was always free.');
  assert.equal(sentence({ meanWait: 0.001, waitedFraction: 0.002 }), 'Customers waited less than 0.1 s on average. Fewer than 1% had to wait.');
  assert.equal(sentence({ meanWait: 3, waitedFraction: 1 }), 'Customers waited 3 min on average. Every customer had to wait.');
  assert.equal(sentence({ meanWait: 2646, waitedFraction: 0.998 }, false), 'Customers waited 44 h on average. The queue never settles, so a longer run gives a longer average wait.');
});

test('a change has a direction, a size and words for it', () => {
  const duration = (value) => formatDuration(value, 'min');
  assert.deepEqual(changeIn(1.5, 4, duration), { arrow: '▼', size: '2.50 min', word: 'less' });
  assert.deepEqual(changeIn(4, 1.5, duration), { arrow: '▲', size: '2.50 min', word: 'more' });
  assert.deepEqual(changeIn(1.5, 1.5, duration), { arrow: '', size: 'No change', word: '' });
});

test('the baseline is named after what differs', () => {
  const base = { servers: 3, arrivalRate: 2.5, serviceRate: 1, customers: 10_000, seed: 1 };
  assert.equal(differenceWords(base, { ...base, servers: 4 }, 'min'), '3 servers');
  assert.equal(differenceWords({ ...base, servers: 1 }, base, 'min'), '1 server');
  assert.equal(differenceWords(base, { ...base, arrivalRate: 3 }, 'min'), 'a customer every 24 s');
  assert.equal(differenceWords(base, { ...base, serviceRate: 3 }, 'min'), 'service time of 1 min');
  assert.equal(differenceWords(base, { ...base, customers: 1000 }, 'min'), '10,000 customers');
  assert.equal(differenceWords(base, { ...base, seed: 2 }, 'min'), 'seed 1');
  assert.equal(differenceWords(base, { ...base, seed: 2, servers: 4 }, 'min'), 'the earlier settings');
  assert.equal(differenceWords(base, { ...base }, 'min'), null);
});

test('an overloaded queue: how fast the line grows', () => {
  assert.equal(
    overloadSentence({ servers: 2, arrivalRate: 0.5, serviceRate: 0.2 }, 'min'),
    'Customers arrive faster than 2 servers can serve them, so the queue grows by about 6 customers per hour and never settles.',
  );
  // Large customers are few: a whole number of them would be none.
  assert.match(overloadSentence({ servers: 1, arrivalRate: 0.5, serviceRate: 0.4 }, 'h'), / grows by about 0\.1 customers per hour /);
  assert.match(overloadSentence({ servers: 1, arrivalRate: 2.5, serviceRate: 1 }, 'h'), / grows by about 1\.5 customers per hour /);
  assert.match(overloadSentence({ servers: 1, arrivalRate: 5, serviceRate: 4 }, 'h'), / grows by about 1 customer per hour /);
  assert.equal(
    overloadSentence({ servers: 1, arrivalRate: 3, serviceRate: 1 }, 's'),
    'Customers arrive faster than 1 server can serve them, so the queue grows by about 2 customers per second and never settles.',
  );
  assert.match(overloadSentence({ servers: 1, arrivalRate: 1, serviceRate: 1 }, 's'), /^Customers arrive exactly as fast as 1 server can serve them, so /);
});

// ---- Mock engine ----------------------------------------------------------

const model = { servers: 3, arrivalRate: 2.5, serviceRate: 1, customers: 20_000, seed: 7 };
const engine = await loadEngine(new URL('./lab.wasm', import.meta.url));

test('mock engine: result shape', () => {
  const result = engine.run(model);
  const numbers = [
    'customers', 'wakes', 'endTime', 'meanWait', 'maxWait', 'waitedFraction', 'meanSystemTime',
    'utilisation', 'oracleMismatches', 'histogramMax', 'ms',
  ];
  for (const field of numbers) assert.ok(Number.isFinite(result[field]), field);
  assert.equal(result.mock, true);
  assert.equal(result.customers, model.customers);
  assert.equal(result.oracleMismatches, 0);
  for (const [field, length] of [['waitHistogram', BINS], ['inSystem', POINTS], ['runningMeanWait', POINTS]]) {
    assert.ok(result[field] instanceof Float64Array, field);
    assert.equal(result[field].length, length, field);
  }
  assert.equal(sum(result.waitHistogram), model.customers);
  assert.equal(result.runningMeanWait.at(-1), result.meanWait);
  assert.equal(result.inSystem.at(-1), 0);
});

test('mock engine: the same seed gives the same result, another seed does not', () => {
  const { ms: _first, ...first } = engine.run(model);
  const { ms: _again, ...again } = engine.run(model);
  assert.deepEqual(again, first);
  assert.notEqual(engine.run({ ...model, seed: 8 }).meanWait, first.meanWait);
  assert.notEqual(engine.run({ ...model, seed: 7 + 2 ** 32 }).meanWait, first.meanWait);
});

test('mock engine: a long run comes close to the steady state', () => {
  const theory = erlangC(model);
  const result = engine.run({ ...model, customers: 1_000_000 });
  assert.equal(result.oracleMismatches, 0);
  near(result.meanWait, theory.meanWait, 0.05 * theory.meanWait);
  near(result.waitedFraction, theory.probabilityOfWaiting, 0.01);
  near(result.utilisation, theory.utilisation, 0.01);
});

test('mock engine: a single customer, fewer customers than points', () => {
  const result = engine.run({ ...model, customers: 1 });
  assert.equal(sum(result.waitHistogram), 1);
  assert.equal(result.maxWait, 0);
  assert.ok(result.histogramMax > 0);
  assert.equal(engine.run({ ...model, customers: 3 }).runningMeanWait.length, POINTS);
});

test('mock engine: refuses unusable input with a readable message', () => {
  assert.throws(() => engine.run({ ...model, servers: 0 }), /servers must be a whole number from 1 to 64/);
  assert.throws(() => engine.run({ ...model, arrivalRate: 0 }), /arrivalRate must be a positive number/);
  assert.throws(() => engine.run({ ...model, seed: -1 }), /seed/);
});

// ---- Chart helpers --------------------------------------------------------

test('ticks: round steps that cover the range', () => {
  assert.equal(tickStep(100, 5), 20);
  assert.equal(tickStep(7, 4), 2);
  assert.equal(tickStep(0, 4), 1);
  assert.deepEqual(ticksUpTo(1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(ticksUpTo(23, 4), [0, 5, 10, 15, 20]);
  assert.deepEqual(ticksCovering(23, 4), [0, 5, 10, 15, 20, 25]);
  assert.deepEqual(ticksCovering(20, 4), [0, 5, 10, 15, 20]);
  assert.deepEqual(ticksCovering(0, 4), [0, 1]);
  for (const max of [0.0003, 0.07, 1.37, 9.9, 480, 12_345, 999_999]) {
    const ticks = ticksCovering(max, 4);
    assert.ok(ticks.at(-1) >= max && ticks.at(-2) < max, `${ticks} for ${max}`);
    assert.ok(ticks.length >= 3 && ticks.length <= 8, `${ticks} for ${max}`);
  }
});

test('tick labels: one style per axis', () => {
  assert.deepEqual(tickLabels([0, 0.5, 1]), ['0.0', '0.5', '1.0']);
  assert.deepEqual(tickLabels([0, 2000, 4000]), ['0', '2,000', '4,000']);
  assert.deepEqual(tickLabels([0, 5000, 10_000]), ['0', '5K', '10K']);
});

test('scales and pointer positions', () => {
  const y = linearScale(0, 10, 200, 0);
  assert.equal(y(0), 200);
  assert.equal(y(10), 0);
  assert.equal(y(2.5), 150);
  assert.equal(linearScale(0, 0, 5, 9)(0), 5);
  assert.equal(nearestIndex(0, 240), 0);
  assert.equal(nearestIndex(1, 240), 239);
  assert.equal(nearestIndex(-3, 240), 0);
});

test('the reference label clears both the line and the data', () => {
  const label = (...heights) => referenceLabelY(100, 200, heights.map((y, i) => [250 + i, y]));
  assert.equal(label(98, 104), 91);
  assert.equal(label(80, 101), 118);
  assert.equal(label(110), 93);
  assert.equal(referenceLabelY(100, 200, [[50, 90]]), 93, 'data left of the label does not matter');
});

test('still waiting: shares derived from the histogram', () => {
  const waitHistogram = new Float64Array(BINS);
  waitHistogram[0] = 50; // 40 of them did not wait at all
  waitHistogram[1] = 30;
  waitHistogram[BINS - 1] = 20;
  const shares = stillWaiting({ waitHistogram, waitedFraction: 0.6, customers: 100 });
  assert.equal(shares.length, BINS + 1);
  assert.deepEqual([shares[0], shares[1], shares[2], shares[BINS - 1], shares[BINS]], [0.6, 0.5, 0.2, 0.2, 0]);
  const real = engine.run(model);
  const derived = stillWaiting(real);
  derived.slice(1).forEach((share, i) => assert.ok(share <= derived[i], `falls at ${i}`));
});

test('reading a curve between its points and past its end', () => {
  assert.equal(valueAt([0, 10, 20], 10, 5), 10);
  assert.equal(valueAt([0, 10, 20], 10, 7.5), 15);
  assert.equal(valueAt([0, 10, 20], 10, 11), null);
});

test('formatting', () => {
  assert.equal(formatPercent(1 / 3), '33.3%');
  assert.equal(formatPercent(1), '100.0%');
  assert.equal(formatPercent(0.99999), '>99.9%');
  assert.equal(formatPercent(0.00001), '<0.1%');
});

test('the drawn queue: a place for every customer, all inside the picture, the next customer beside the servers', () => {
  for (const length of [90, 218, 300, 800]) {
    const places = Array.from({ length: queueCapacity(length) }, (_, i) => placeInQueue(i, length));
    assert.ok(places.length >= 12, `${places.length} places in ${length}`);
    places.forEach(([x, y], i) => {
      assert.ok(x >= 6 && x <= length - 6 && y >= 6 && y <= 72, `customer ${i} at ${x}, ${y}`);
      for (const [otherX, otherY] of places.slice(0, i)) assert.ok(Math.hypot(x - otherX, y - otherY) > 15, `customer ${i} is on another one`);
      if (i > 0) assert.ok(x <= places[i - 1][0], 'whoever came later is not nearer to the servers');
    });
  }
});

// ---- Browser --------------------------------------------------------------

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.wasm': 'application/wasm' };

// Whichever engine worker.js imports, so these tests still hold after the swap.
const engineFile = (await readFile(join(SITE, 'worker.js'), 'utf8')).match(/from '\.\/([\w-]+\.js)'/)[1];

// `/variant/<name>/` is the same site with an engine that misbehaves on purpose.
const altered = (change) => `
  import * as original from '/${engineFile}';
  export const { BINS, POINTS } = original;
  export async function loadEngine() {
    const engine = await original.loadEngine(new URL('/lab.wasm', import.meta.url));
    return { run: (model) => { ${change} } };
  }`;
const VARIANTS = {
  failing: altered(`throw new Error('deliberate failure');`),
  mismatch: altered(`return { ...engine.run(model), oracleMismatches: 1234 };`),
  marked: altered(`return { ...engine.run(model), mock: true };`),
  unmarked: altered(`return { ...engine.run(model), mock: undefined };`),
  refusing: altered(`if (model.seed === 13) throw new Error('not this one'); return engine.run(model);`),
  slow: altered(`const until = Date.now() + 700; while (Date.now() < until); return engine.run(model);`),
  missing: null,
};

function startServer() {
  const server = createServer(async (request, response) => {
    let path = new URL(request.url, 'http://localhost').pathname;
    const variant = path.match(/^\/variant\/(\w+)(\/.*)$/);
    if (variant) path = variant[2];
    const root = path.startsWith('/public/') ? PUBLIC_SITE : SITE;
    path = path.replace(/^\/public\//, '/');
    if (path.endsWith('/')) path += 'index.html';
    try {
      if (path.includes('..')) throw new Error('outside the site');
      const replaced = variant && path === `/${engineFile}`;
      if (replaced && VARIANTS[variant[1]] === null) throw new Error('missing on purpose');
      const body = replaced ? VARIANTS[variant[1]] : await readFile(join(root, path));
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function startChrome() {
  const profile = await mkdtemp(join(tmpdir(), 'lab-chrome-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    ...(process.env.CHROME_FLAGS ?? '').split(' ').filter(Boolean),
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--hide-scrollbars', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  const address = await new Promise((resolve, reject) => {
    let output = '';
    chrome.stderr.on('data', (chunk) => {
      output += chunk;
      const found = output.match(/DevTools listening on (ws:\S+)/);
      if (found) resolve(found[1]);
    });
    chrome.once('exit', () => reject(new Error(`Chrome exited early: ${output}`)));
    setTimeout(() => reject(new Error(`Chrome did not start: ${output}`)), 20_000).unref();
  });
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let lastId = 0;
  const replies = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return listeners.forEach((listener) => listener(message));
    const { resolve, reject } = replies.get(message.id);
    replies.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      replies.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    send,
    listeners,
    async close() {
      await send('Browser.close').catch(() => {});
      await Promise.race([exited, sleep(5000)]);
      chrome.kill('SIGKILL');
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Opens a page in a tab of its own and records its errors and requests. */
async function openPage(chrome, url, { width = 1280, height = 800, dark = false, still = false, scripts = true, before = '' } = {}) {
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => chrome.send(method, params, sessionId);
  const problems = [];
  const requests = [];
  chrome.listeners.add((message) => {
    if (message.sessionId !== sessionId) return;
    const { method, params } = message;
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) problems.push(JSON.stringify(params.args));
    if (method === 'Log.entryAdded' && params.entry.level === 'error') problems.push(`${params.entry.text} ${params.entry.url ?? ''}`);
    if (method === 'Network.requestWillBeSent') requests.push(params.request.url);
  });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await send(`${domain}.enable`);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  await send('Emulation.setScriptExecutionDisabled', { value: !scripts });
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
      { name: 'prefers-reduced-motion', value: still ? 'reduce' : 'no-preference' },
    ],
  });
  if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: before });
  const page = {
    problems,
    requests,
    send,
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async until(expression, what = expression, timeout = 20_000) {
      // An error while evaluating counts as "not yet": while a page loads, the elements a
      // condition reads do not exist. The last such error is reported if the wait runs out.
      const deadline = Date.now() + timeout;
      let lastError = '';
      for (;;) {
        try {
          if (await page.evaluate(`Boolean(${expression})`)) return;
          lastError = '';
        } catch (error) {
          lastError = ` (last error: ${error.message})`;
        }
        if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}${lastError}`);
        await sleep(30);
      }
    },
    value: (id) => page.evaluate(`document.getElementById('${id}').value`),
    text: (id) => page.evaluate(`document.getElementById('${id}').textContent`),
    set: (id, value) =>
      page.evaluate(`(() => { const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`),
    settled: () => page.until(SETTLED, 'a finished run'),
    async key(key) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, ...(key === 'Enter' && { text: '\r', windowsVirtualKeyCode: 13 }) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key });
    },
    async shot(name, clip) {
      if (!SHOTS) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: Boolean(clip), clip });
      await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    },
    close: () => chrome.send('Target.closeTarget', { targetId }),
  };
  await send('Page.navigate', { url });
  return page;
}

const SETTLED = `document.querySelector('#results')?.getAttribute('aria-busy') === 'false' && !document.querySelector('#results').classList.contains('stale')`;
// Everything the page shows that belongs to the settings: all but how long the run took.
const SHOWN = `(() => {
  const all = (selector, read) => [...document.querySelectorAll(selector)].map(read);
  return {
    fields: all('#controls input, #controls select, #moment', (e) => [e.id || e.name + e.value, e.type === 'radio' ? e.checked : e.value]),
    texts: all('#scenario-about, #mean-wait, #waited, #utilisation, .change, #compared, #checked, #load, #sentence, #difference, #verdict, #staffing, #numbers, #moment-caption, #moment-time, .about-figure, #waits-earlier, #running-mean-earlier, #numbers-about, #numbers-earlier', (e) => e.id + ': ' + e.textContent),
    pressed: all('#presets [aria-pressed="true"] strong', (e) => e.textContent),
    buttons: [document.getElementById('pin').disabled, document.getElementById('clear-baseline').hidden, document.getElementById('play').textContent],
    curves: all('.plot path', (e) => e.getAttribute('d')),
    lane: document.getElementById('lane').innerHTML,
  };
})()`;
const ADDRESS_RESTS = 450; // longer than the quiet period of the address
const OVERFLOW = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

// The page names fonts a visitor may not have: its headings are set in a narrow face that
// only some systems carry, and its text in the system's own. This puts every text in one
// of the widest common faces before the page loads, so that a layout which only fits in the
// fonts of the system the tests run on does not pass. (Verdana on macOS and Windows; where
// it is missing, DejaVu Sans is as wide.)
const WIDE_FONT = `{
  const add = () => {
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { font-family: Verdana, "DejaVu Sans", sans-serif !important; }';
    document.documentElement.append(style);
  };
  if (document.documentElement) add();
  else new MutationObserver((_, observer) => { if (document.documentElement) { observer.disconnect(); add(); } }).observe(document, { childList: true });
}`;

let chrome;
let server;
let site;
const browserTests = [];
const browserTest = (name, run) => browserTests.push({ name, run });

async function withPage(path, options, run) {
  const page = await openPage(chrome, site + path, options);
  try {
    await run(page);
  } finally {
    await page.close();
  }
}

/** Opens a page and goes to the lab the way a visitor does: with the control of the introduction. */
const withLab = (path, options, run) =>
  withPage(path, options, async (page) => {
    await page.settled();
    await page.evaluate(`document.querySelector('.try').click()`);
    await page.until(AT_LAB, 'the lab at the top of the window');
    await run(page);
  });
const LAB_TOP = `document.getElementById('lab').getBoundingClientRect().top`;
const AT_LAB = `Math.abs(${LAB_TOP}) < 1`;

// A page that is still loading has none of its elements yet, so a condition that reads one
// throws at first. Waiting has to treat that as "not yet": CI failed once on exactly this.
browserTest('waiting for a condition goes on while the condition cannot be evaluated yet', () =>
  withPage('/', {}, async (page) => {
    await page.evaluate(`window.__looks = 0`);
    await page.until(`++window.__looks > 3 ? true : document.getElementById('no-such-element').hidden`, 'the fourth look');
    assert.equal(await page.evaluate(`window.__looks`), 4);
    await assert.rejects(
      page.until(`document.getElementById('no-such-element').hidden`, 'an element that never comes', 300),
      /timed out waiting for: an element that never comes.*Cannot read properties of null/s,
    );
  }));

browserTest('the page loads, runs and shows every result without errors or outside requests', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    assert.match(await page.text('mean-wait'), /^[\d.,]+ h$/);
    for (const id of ['waited', 'utilisation']) assert.match(await page.text(id), /^[<>]?[\d.]+%$/, id);
    assert.equal(await page.evaluate(`document.querySelectorAll('#numbers tr').length`), 5);
    assert.equal(await page.text('verdict'), 'All 10,000 simulated waiting times equal an exact calculation');
    assert.match(await page.text('speed'), /^Simulated and checked in [\d.,]+ ms: 10,000 customers, [\d,]+ steps\.$/);
    assert.equal(await page.text('checked'), '10,000 waits checked');
    assert.equal(await page.text('sentence'), `Customers waited ${Number(parseFloat(await page.text('mean-wait')).toFixed(1))} h on average. ${Math.round(parseFloat(await page.text('waited')))}% had to wait.`);
    assert.equal(await page.evaluate(`document.querySelectorAll('#waits .line').length`), 1);
    assert.equal(await page.evaluate(`document.querySelectorAll('#in-system .line').length`), 2);
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .line').length`), 1);
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .reference').length`), 1);
    assert.equal(await page.evaluate(`document.getElementById('running-mean-summary').previousElementSibling.textContent`), 'Cumulative average wait');
    for (const id of ['waits-summary', 'in-system-summary', 'running-mean-summary', 'staffing-about']) {
      const text = await page.text(id);
      assert.match(text, /\d\u00a0(s|min|h)\b/, id);
      assert.doesNotMatch(text, /\d (s|min|h)\b/, `${id}: a number can lose its unit at the end of a line`);
    }
    assert.match(await page.text('running-mean-summary'), /^Each point is the average wait of all customers up to that one\. After 10,000 customers it is /);
    assert.equal(await page.evaluate(`document.getElementById('mock-note').hidden`), engineFile !== 'mock-engine.js');
    assert.deepEqual(page.requests.filter((url) => !url.startsWith(site) && !url.startsWith('data:')), []);
    assert.deepEqual(page.problems, []);
  }));

browserTest('changing controls runs again', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const before = await page.text('mean-wait');
    await page.set('servers', 4);
    await page.until(`${SETTLED} && document.getElementById('mean-wait').textContent !== '${before}'`, 'a new mean wait');
    // The slider's stops are round rates on a logarithmic track.
    await page.set('arrivals-range', RATE_STOPS.indexOf(1.2));
    await page.settled();
    assert.equal(await page.value('arrivalRate'), '1.2');
    assert.equal(await page.value('arrivalEvery'), '50');
    assert.equal(await page.text('load'), '75%');
    assert.match(await page.text('load-about'), /ρ.=.0\.750/);
    await page.evaluate(`document.querySelector('input[value="100000"]').click()`);
    await page.settled();
    assert.match(await page.text('verdict'), /^All 100,000 /);
    const seed = await page.evaluate(`document.getElementById('seed').value`);
    await page.evaluate(`document.getElementById('new-seed').click()`);
    await page.settled();
    assert.notEqual(await page.evaluate(`document.getElementById('seed').value`), seed);
    assert.deepEqual(page.problems, []);
  }));

browserTest('an overloaded queue: how fast the line grows, a way out, no theory', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('overload').hidden`), true);
    await page.evaluate(`[...document.querySelectorAll('#presets button')].at(-1).click()`);
    await page.settled();
    assert.equal(await page.text('overload-text'), 'Customers arrive faster than 1 server can serve them, so the queue grows by about 1 customer per hour and never settles.');
    assert.match(await page.text('sentence'), /^Customers waited .* on average\. The queue never settles, so a longer run gives a longer average wait\.$/);
    assert.equal(await page.evaluate(`document.querySelector('#numbers tr td:nth-of-type(2)').textContent`), '–');
    assert.equal(await page.evaluate(`document.querySelectorAll('.reference').length`), 0);
    assert.match(await page.text('numbers-about'), /An overloaded queue never settles, so theory has no values for it\.$/);
    assert.match(await page.text('staffing-about'), /, 1 server cannot keep up\. /);
    assert.equal(await page.evaluate(`document.querySelector('#staffing thead th:nth-child(4)').offsetParent`), null, 'no empty column for a run that no row has');
    assert.match(await page.text('moment-caption'), /more than fit in the picture/);
    assert.equal(await page.text('overload-fix'), 'Use 2 servers');
    await page.evaluate(`document.getElementById('overload-fix').click()`);
    await page.settled();
    assert.equal(await page.value('servers'), '2');
    assert.equal(await page.evaluate(`document.getElementById('overload').hidden`), true);
    assert.equal(await page.evaluate('document.activeElement.id'), 'servers', 'the focus is not lost with the button');
  }));

browserTest('an unusable setting is explained and does not run', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.set('servers', 40);
    assert.equal(await page.text('servers-error'), 'Enter a whole number of servers from 1 to 30.');
    assert.equal(await page.text('checked'), 'Still showing the last run');
    await sleep(400);
    assert.equal(await page.text('announce'), 'Enter a whole number of servers from 1 to 30.', 'the message is spoken');
    assert.equal(await page.evaluate(`document.getElementById('results').classList.contains('stale')`), true);
    await page.set('servers', 5);
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('servers-error').hidden`), true);
    assert.equal(await page.text('checked'), '10,000 waits checked');
  }));

browserTest('a newer request replaces an older one, and the page stays responsive', () =>
  withPage('/variant/slow/', {}, async (page) => {
    await page.until(`document.querySelector('#progress.running')`, 'the busy state');
    await page.evaluate(`window.seen = []; new MutationObserver(() => seen.push(document.getElementById('verdict').textContent)).observe(document.getElementById('verdict'), { childList: true })`);
    await page.evaluate(`document.querySelector('input[value="100000"]').click()`);
    await sleep(250);
    await page.evaluate(`document.querySelector('input[value="1000"]').click()`);
    const started = Date.now();
    await page.evaluate('1');
    assert.ok(Date.now() - started < 300, 'the page answered while the worker was busy');
    await page.settled();
    const seen = await page.evaluate('seen');
    assert.equal(seen.length, 1, seen.join(' | '));
    assert.match(seen[0], /^All 1,000 /);
  }));

browserTest('cause and effect are on screen together, whatever the screen', async () => {
  const controls = ['servers', 'arrivalRate', 'arrivals-range', 'serviceEvery', 'service-range', 'load-bar', 'unit', 'seed', 'new-seed'];
  for (const [width, height] of [[375, 667], [375, 812], [800, 1000], [1280, 720], [1280, 800]]) {
    await withLab('/', { width, height }, async (page) => {
      await page.settled();
      const hidden = await page.evaluate(`(() => {
        const covered = [];
        for (const id of ${JSON.stringify(controls)}) {
          const control = document.getElementById(id);
          control.scrollIntoView({ block: 'center' });
          for (const element of [control, document.getElementById('mean-wait')]) {
            const box = element.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            if (!element.contains(top) && !top?.contains(element)) covered.push(id + ': ' + element.id + ' is not in view');
          }
        }
        return covered;
      })()`);
      assert.deepEqual(hidden, [], `${width}x${height}`);
      const before = await page.text('mean-wait');
      await page.set('service-range', 20);
      await page.settled();
      assert.notEqual(await page.text('mean-wait'), before);
    });
  }
});

browserTest('results follow a drag while it goes on', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const seen = await page.evaluate(`(async () => {
      const slider = document.getElementById('service-range');
      const seen = new Set();
      for (let value = 40; value < 90; value++) {
        slider.value = value;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 20));
        seen.add(document.getElementById('mean-wait').textContent);
      }
      return seen.size;
    })()`);
    assert.ok(seen >= 4, `${seen} different results during the drag`);
    await page.settled();
    // The whole drag is one change: the baseline is the run before it.
    assert.equal(await page.text('compared'), 'service time of 2.5 h');
  }));

browserTest('rates and intervals stay in step, and a unit only relabels', () =>
  withPage('/?servers=3&arrivals=10&served=4&per=hour', {}, async (page) => {
    await page.settled();
    await page.set('arrivalEvery', 5);
    assert.equal(await page.value('arrivalRate'), '12');
    await page.set('serviceRate', 5);
    assert.equal(await page.value('serviceEvery'), '12');
    // While it is typed in, a field keeps its unit; afterwards 120 min reads as 2 h.
    await page.set('arrivalEvery', 120);
    assert.equal(await page.text('arrivalEvery-unit'), 'min');
    await page.evaluate(`document.getElementById('arrivalEvery').dispatchEvent(new Event('change', { bubbles: true }))`);
    assert.deepEqual([await page.value('arrivalEvery'), await page.text('arrivalEvery-unit')], ['2', 'h']);
    await page.set('arrivalEvery', 0);
    assert.equal(await page.text('arrivals-error'), 'Enter a time from 0.01 to 100 h.');
    await page.set('arrivalRate', 12);
    assert.equal(await page.evaluate(`document.getElementById('arrivals-error').hidden`), true);
    await page.settled();

    const speed = await page.text('speed');
    const before = parseFloat(await page.text('mean-wait'));
    await page.evaluate(`(() => { const e = document.getElementById('unit'); e.value = 'min'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await page.evaluate(SETTLED), true, 'no new run');
    assert.equal(await page.text('arrivalRate-unit'), 'per min');
    assert.equal(await page.value('arrivalRate'), '12');
    assert.equal(await page.text('mean-wait'), `${before.toFixed(await page.evaluate(`document.getElementById('mean-wait').textContent.split('.')[1].length - 2`))} s`);
    await sleep(300);
    assert.equal(await page.text('speed'), speed, 'no new run');
  }));

browserTest('a scenario sets everything, its unit included', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.evaluate(`document.querySelectorAll('#presets button')[1].click()`);
    await page.settled();
    assert.deepEqual([await page.value('servers'), await page.value('arrivalEvery'), await page.value('serviceEvery'), await page.value('unit')], ['2', '5', '8', 'min']);
    assert.equal(await page.evaluate(`document.querySelector('#presets [aria-pressed="true"] strong').textContent`), 'Two servers');
    assert.equal(await page.text('compared'), '', 'another queue is not a baseline');
    // Not even when the next change comes before the scenario has run.
    await page.evaluate(`document.querySelectorAll('#presets button')[0].click(); document.querySelector('input[value="100000"]').click()`);
    await page.settled();
    assert.equal(await page.text('compared'), '', 'nor is the queue before the scenario');
    await page.evaluate(`document.querySelectorAll('#presets button')[1].click()`);
    await page.settled();
    await page.set('servers', 5);
    assert.equal(await page.evaluate(`document.querySelectorAll('#presets [aria-pressed="true"]').length`), 0);
  }));

browserTest('the run before is the baseline, until one is pinned, until it is cleared', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const click = async (selector) => {
      await page.evaluate(`document.querySelector('${selector}').click()`);
      await page.settled();
    };
    assert.equal(await page.text('mean-wait-change'), '');
    assert.equal(await page.evaluate(`document.querySelectorAll('.line.earlier').length`), 0);
    const first = await page.text('mean-wait');
    await click('[data-step="1"]');
    assert.match(await page.text('mean-wait-change'), /^▼ [\d.]+ (h|min|s) less$/);
    assert.match(await page.text('waited-change'), /^▼ [\d.]+ points less$/);
    assert.equal(await page.text('compared'), '3 servers');
    assert.match(await page.text('difference'), /^The average wait is [\d.]+ h shorter than in the run before \(3 servers\)\.$/);
    assert.equal(await page.evaluate(`document.querySelectorAll('#waits .line.earlier').length`), 1);
    // A baseline many times higher would leave the plot or flatten this run, so it is only named.
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .line.earlier').length`), 0);
    assert.equal(await page.text('running-mean-earlier'), `Run before: ${first}, above this scale`);
    assert.equal(await page.text('waits-earlier'), 'Run before (3 servers)');
    assert.equal(await page.text('numbers-earlier'), 'Run before');
    assert.equal(await page.evaluate(`document.querySelector('#numbers tr td:nth-of-type(3)').textContent`), first);
    await click('[data-step="1"]');
    assert.equal(await page.text('compared'), '4 servers');

    await click('#pin');
    assert.match(await page.text('difference'), /^This run is pinned/);
    assert.equal(await page.evaluate(`document.getElementById('pin').disabled`), true);
    await click('[data-step="1"]');
    await click('[data-step="1"]');
    assert.equal(await page.text('compared'), '5 servers');
    assert.match(await page.text('difference'), / than in the pinned run \(5 servers\)\.$/);
    assert.equal(await page.text('waits-earlier'), 'Pinned run (5 servers)');
    assert.equal(await page.text('numbers-earlier'), 'Pinned run');
    await click('#clear-baseline');
    assert.equal(await page.text('compared'), '');
    assert.equal(await page.text('mean-wait-change'), '');
    assert.equal(await page.evaluate('document.activeElement.id'), 'pin');
    await click('[data-step="-1"]');
    assert.equal(await page.text('compared'), '7 servers');
    await click('#new-seed');
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .line.earlier').length`), 1);
    assert.equal(await page.text('running-mean-earlier'), 'Run before (seed 1)');
    assert.deepEqual(page.problems, []);
  }));

browserTest('the staffing table shows theory beside the run and sets the servers', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const cells = () => page.evaluate(`[...document.querySelectorAll('#staffing tbody tr')].map((row) => [...row.cells].map((cell) => cell.textContent))`);
    const theory = erlangC({ servers: 3, arrivalRate: 1, serviceRate: 0.4 });
    const rows = await cells();
    assert.deepEqual(rows.map(([count]) => count), ['3 servers', '4 servers', '5 servers']);
    assert.deepEqual(rows[0], ['3 servers', formatDuration(theory.meanWait, 'h'), formatPercent(theory.probabilityOfWaiting), await page.text('mean-wait')]);
    await page.evaluate(`document.querySelector('#staffing [data-servers="4"]').focus()`);
    await page.key('Enter');
    await page.settled();
    assert.equal(await page.value('servers'), '4');
    assert.deepEqual((await cells()).map(([count]) => count), ['3 servers', '4 servers', '5 servers', '6 servers']);
    // The column keeps the unit of its longest wait, hours; the board has the same wait in minutes.
    const [, minutes] = /^([\d.]+) min$/.exec(await page.text('mean-wait'));
    assert.equal(await page.evaluate(`document.querySelector('#staffing .current').cells[3].textContent`), `${(minutes / 60).toFixed(2)} h`);
    assert.equal(await page.evaluate('document.activeElement.dataset.servers'), '4', 'the focus stays on the row');
  }));

browserTest('the address carries the settings, and a link brings them back', async () => {
  let address;
  await withPage('/#about-heading', {}, async (page) => {
    await page.settled();
    await page.set('servers', 4);
    await page.set('serviceEvery', 1.75);
    await page.until(`location.search.includes('served=1/1.75')`);
    address = await page.evaluate('location.search');
    assert.equal(address, '?servers=4&arrivals=1&served=1/1.75&per=hour&customers=10000&seed=1&before=servers:3,served:0.4');
    await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } })`);
    await page.evaluate(`document.getElementById('copy-link').click()`);
    await page.until(`document.getElementById('copy-link').textContent === 'Link copied'`);
    assert.equal(await page.evaluate('copied'), `${site}/${address}#about-heading`);
    assert.equal(await page.evaluate('copied'), await page.evaluate('location.href'));
    assert.equal(await page.text('announce'), 'Link copied');
    // Without the clipboard, the link is shown to be copied by hand.
    await page.evaluate(`navigator.clipboard.writeText = async () => { throw new Error('denied'); }; document.getElementById('copy-link').click()`);
    await page.until(`!document.getElementById('link-fallback').hidden`);
    assert.equal(await page.value('link-text'), `${site}/${address}#about-heading`);
    // The link that is shown keeps up with the page.
    await page.set('servers', 5);
    await page.until(`location.search.includes('servers=5')`);
    assert.equal(await page.value('link-text'), await page.evaluate('location.href'));
  });
  await withPage(`/${address}`, {}, async (page) => {
    await page.settled();
    assert.equal(await page.value('serviceEvery'), '1.75');
    assert.equal(await page.value('servers'), '4');
    assert.equal(await page.evaluate(`document.getElementById('link-note').hidden`), true);
  });
});

// What a first-time visitor reads has to stand on its own. The three states show every kind of text.
browserTest('no text assumes that the reader knows what a number or a word stands for', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const states = {
      default: '0',
      compared: `document.querySelector('[data-step="1"]').click()`,
      pinned: `(document.getElementById('pin').click(), document.querySelector('[data-step="1"]').click())`,
      overloaded: `[...document.querySelectorAll('#presets button')].at(-1).click()`,
    };
    for (const [state, action] of Object.entries(states)) {
      await page.evaluate(action);
      await page.settled();
      const { blocks, headings } = await page.evaluate(`(() => {
        document.querySelectorAll('details').forEach((d) => { d.open = true; });
        const all = [...document.querySelectorAll('h1, h2, p, dt, th, li, summary, legend, label, button, svg text, .tip')];
        const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'));
        return {
          blocks: [...all.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()), ...labels].filter(Boolean),
          headings: [...document.querySelectorAll('h1, h2, dt, th, summary')].map((e) => e.textContent.trim()),
        };
      })()`);
      for (const text of blocks) {
        for (const sentence of text.split(/(?<=\.)\s+/)) {
          // An average is of the wait or of the time, and the sentence has to say so.
          if (/\baverage\b/i.test(sentence)) assert.match(sentence, /average (wait|(lead )?time)|waited .* on average/i, `${state}: the average of what? "${sentence}"`);
        }
        assert.doesNotMatch(text, /\bbaseline\b|\bpts\b|\bwakes\b| — | · /i, `${state}: "${text}"`);
        assert.doesNotMatch(text, SHOP_WORDS, `${state}: "${text}"`);
      }
      for (const heading of headings) {
        assert.doesNotMatch(heading, /Kiefer|Erlang|M\/M|traffic intensity|recursion/, `${state}: a term before its explanation in "${heading}"`);
      }
    }
  }));

browserTest('waits in the staffing table share one unit, so that they can be compared', () =>
  withPage('/?scenario=lathes', {}, async (page) => {
    await page.settled();
    for (const count of [10, 12, 9]) {
      await page.set('servers', count);
      await page.settled();
      const units = await page.evaluate(`[...document.querySelectorAll('#staffing tbody tr')].flatMap((row) => [row.cells[1], row.cells[3]]).map((cell) => cell.textContent.split(' ')[1]).filter(Boolean)`);
      assert.equal(new Set(units).size, 1, `${count} servers: ${units}`);
    }
  }));

browserTest('the average wait stands out on the board, and the column has one right edge', async () => {
  for (const [width, height, wide] of [[375, 812], [800, 1000], [1280, 800], [375, 812, true], [800, 1000, true]]) {
    await withPage('/', { width, height, before: wide ? WIDE_FONT : '' }, async (page) => {
      await page.settled();
      await page.evaluate(`document.querySelector('[data-step="1"]').click()`);
      await page.settled();
      const sizes = await page.evaluate(`['mean-wait', 'waited', 'utilisation'].map((id) => parseFloat(getComputedStyle(document.getElementById(id)).fontSize))`);
      assert.ok(sizes[0] > Math.max(sizes[1], sizes[2]), `${width}: ${sizes}`);
      const edges = await page.evaluate(`['.proof', '#staffing', '#in-system', '#numbers-table'].map((q) => document.querySelector(q).getBoundingClientRect().right)`);
      assert.ok(Math.max(...edges) - Math.min(...edges) < 1, `${width}${wide ? ' in a wide font' : ''}: right edges ${edges}`);
      const slider = await page.evaluate(`document.getElementById('moment').offsetWidth`);
      assert.ok(slider >= 300, `${width}: the moment slider is ${slider} px long`);
    });
  }
});

browserTest('a link with garbage still gives a working page, and says so', () =>
  withPage('/?scenario=%3Cimg%20src=x%20onerror=alert(1)%3E&servers=1e9&arrivals=0/0&served=%00&per=fortnight&customers=-5&seed=NaN', {}, async (page) => {
    await page.settled();
    assert.equal(await page.value('servers'), '30');
    assert.equal(await page.value('arrivalRate'), '1');
    assert.match(await page.text('verdict'), /^All 1,000 /);
    assert.match(await page.text('link-note'), /scenario, servers, arrivals, service time, time unit, customers, seed/);
    assert.deepEqual(page.problems, []);
  }));

const search = (page) => page.evaluate('location.search');

browserTest('a link to a former scenario shows its numbers in the words of the queue, without a complaint', async () => {
  for (const [name, { servers, unit }] of Object.entries(FORMER)) {
    await withPage(`/?scenario=${name}`, {}, async (page) => {
      await page.settled();
      assert.equal(await page.value('servers'), String(servers), name);
      assert.equal(await page.value('unit'), unit, name);
      assert.equal(await page.evaluate(`document.getElementById('link-note').hidden`), true, name);
      assert.equal(await page.text('scenario-about'), 'Your own settings.');
      assert.match(await page.text('verdict'), /^All 10,000 /);
      await sleep(ADDRESS_RESTS);
      assert.doesNotMatch(await search(page), /scenario/, name);
      assert.deepEqual(page.problems, []);
    });
  }
});

const click = (page, selector) => page.evaluate(`document.querySelector('${selector}').click()`);
const chooseUnit = (page, unit) =>
  page.evaluate(`(() => { const e = document.getElementById('unit'); e.value = '${unit}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);

browserTest('the bare address gets the settings at once, and strangers are dropped', async () => {
  await withPage('/', {}, async (page) => {
    await page.until(`document.querySelector('#presets button')`);
    assert.equal(await search(page), DEFAULT_QUERY, 'before the first run is over');
    await page.settled();
    await sleep(ADDRESS_RESTS);
    assert.equal(await search(page), DEFAULT_QUERY);
  });
  await withPage('/?utm_source=mail&seed=5&fbclid=x#about-heading', {}, async (page) => {
    await page.settled();
    assert.equal(await page.evaluate('location.href'), `${site}/${DEFAULT_QUERY.replace('seed=1', 'seed=5')}#about-heading`);
    assert.equal(await page.evaluate(`document.getElementById('link-note').hidden`), true);
  });
});

browserTest('a link with values out of range is rewritten to what the page shows', () =>
  withPage('/?servers=999&arrivals=1e9&served=4&per=hour&customers=700000&seed=-4&pinned=servers:77', {}, async (page) => {
    await page.settled();
    assert.equal(await search(page), '?servers=30&arrivals=100&served=4&per=hour&customers=1000000&seed=0');
    assert.match(await page.text('link-note'), /\(servers, arrivals, customers, seed\)\. They were replaced.* The run this link compares with cannot be used, so there is no comparison\.$/);
    assert.deepEqual(page.problems, []);
  }));

// What a visitor can operate. A new control must be added here, and to the walk below if it
// changes what the page shows.
const WALKED = ['servers', 'arrivalRate', 'arrivalEvery', 'arrivals-range', 'serviceEvery', 'serviceRate', 'service-range', 'overload-fix', 'unit', 'seed', 'new-seed', 'pin', 'clear-baseline', 'play', 'moment'];
const NOT_STATE = ['copy-link', 'link-text', 'play-replay', ...(isPublic ? ['copy-command'] : [])];

browserTest('after every control, the address opens the same page in a new tab', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    const ids = await page.evaluate(`[...document.querySelectorAll('button[id], input[id], select, textarea')].map((e) => e.id)`);
    assert.deepEqual(ids.sort(), [...WALKED, ...NOT_STATE].sort(), 'a control this test does not know');

    const entries = await page.evaluate('history.length');
    const enter = (id, value) => async () => {
      await page.set(id, value);
      await page.evaluate(`document.getElementById('${id}').dispatchEvent(new Event('change', { bubbles: true }))`);
    };
    const press = (selector) => () => click(page, selector);
    const steps = {
      'nothing yet': async () => {},
      'one server more': press('[data-step="1"]'),
      'servers typed': enter('servers', 6),
      'one server fewer': press('[data-step="-1"]'),
      'arrival rate': enter('arrivalRate', 12.5),
      'arrival interval': enter('arrivalEvery', 7),
      'arrivals slider': enter('arrivals-range', 70),
      'service time': enter('serviceEvery', 13),
      'service rate': enter('serviceRate', 3.7),
      'service slider': enter('service-range', 61),
      'a moment': enter('moment', 77),
      'customers': press('input[value="100000"]'),
      'seed typed': enter('seed', 9007199254740991),
      'a new seed': press('#new-seed'),
      'minutes': () => chooseUnit(page, 'min'),
      'a pin': press('#pin'),
      'a change after the pin': press('input[value="1000"]'),
      'and another': press('[data-step="1"]'),
      'a scenario': press('#presets button:last-child'),
      'the way out of the overload': press('#overload-fix'),
      'seconds, with a pin in another unit': () => chooseUnit(page, 's'),
      'a scenario in minutes, with that pin': press('#presets button:nth-of-type(2)'),
      'hours, with that pin': () => chooseUnit(page, 'h'),
      'minutes and that pin again': press('#presets button:nth-of-type(2)'),
      'seconds again': () => chooseUnit(page, 's'),
      'minutes once more': press('#presets button:nth-of-type(2)'),
      'seconds once more: the pin is now in a unit without a name': () => chooseUnit(page, 's'),
      'a row of the staffing table': press('#staffing tr:last-child button'),
      'the run played and paused': async () => {
        await click(page, '#play');
        await page.until(`document.getElementById('moment').valueAsNumber > 3`);
        await click(page, '#play');
      },
      'no comparison': press('#clear-baseline'),
      'the first scenario': press('#presets button'),
      'a pin and no change': press('#pin'),
      'the line at the start': enter('moment', 0),
    };
    const seen = [];
    for (const [name, step] of Object.entries(steps)) {
      await step();
      await page.settled();
      await sleep(ADDRESS_RESTS);
      const href = await page.evaluate('location.href');
      assert.notEqual(href, seen.at(-1), `${name}: the address did not change`);
      seen.push(href);
      const shown = await page.evaluate(SHOWN);
      await withPage(href.slice(site.length), {}, async (copy) => {
        await copy.settled();
        assert.deepEqual(await copy.evaluate(SHOWN), shown, `${name}: ${href}`);
        assert.equal(await copy.evaluate('location.href'), href, name);
        assert.equal(await copy.evaluate(`document.getElementById('link-note').hidden`), true, name);
        assert.deepEqual(copy.problems, [], name);
      });
    }
    assert.ok(seen.some((href) => /per:(\d|1\/)/.test(href)), 'a baseline in a unit without a name was among them');
    assert.equal(await page.evaluate('history.length'), entries, 'no entries for the Back button');
    assert.deepEqual(page.problems, []);
  }));

browserTest('a unit chosen before the new scenario ran renames the pinned run as it does afterwards', async () => {
  const outcomes = [];
  for (const wait of [true, false]) {
    await withPage('/', {}, async (page) => {
      await page.settled();
      await click(page, '#pin');
      if (wait) {
        await click(page, '#presets button:nth-of-type(2)');
        await page.settled();
        await chooseUnit(page, 's');
      } else {
        await page.evaluate(`document.querySelector('#presets button:nth-of-type(2)').click(); (() => { const e = document.getElementById('unit'); e.value = 's'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      }
      await page.settled();
      await sleep(ADDRESS_RESTS);
      outcomes.push([await search(page), await page.evaluate(SHOWN)]);
    });
  }
  assert.match(outcomes[0][0], /&pinned=servers:3,arrivals:1,served:0.4,per:minute$/);
  assert.deepEqual(outcomes[1], outcomes[0]);
});

browserTest('a reload brings back the settings and the pinned run', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await click(page, '#pin');
    await click(page, '[data-step="1"]');
    await page.settled();
    await sleep(ADDRESS_RESTS);
    const shown = await page.evaluate(SHOWN);
    assert.match(await page.text('difference'), / than in the pinned run \(3 servers\)\.$/);
    await page.evaluate('window.old = true');
    await page.send('Page.reload');
    await page.until(`!window.old && ${SETTLED}`);
    assert.deepEqual(await page.evaluate(SHOWN), shown);
  }));

const RECORD_RUNS = `{
  const post = Worker.prototype.postMessage;
  window.runs = [];
  Worker.prototype.postMessage = function (message) { runs.push(message.model.servers); return post.call(this, message); };
}`;

browserTest('a link runs its baseline first, and changes made meanwhile are not lost', async () => {
  const link = `/${DEFAULT_QUERY.replace('scenario=three&servers=3', 'servers=4')}&pinned=servers:3`;
  await withPage(link, { before: RECORD_RUNS }, async (page) => {
    await page.settled();
    assert.deepEqual(await page.evaluate('runs'), [3, 4]);
    assert.equal(await page.text('compared'), '3 servers');
  });
  await withPage(`/variant/slow${link}`, { before: RECORD_RUNS }, async (page) => {
    await page.until('window.runs?.length === 1');
    await page.set('servers', 40);
    await page.set('servers', 5);
    await sleep(200);
    await page.set('servers', 6);
    await page.settled();
    assert.deepEqual(await page.evaluate('runs'), [3, 6]);
    assert.equal(await page.text('compared'), '3 servers');
    await sleep(ADDRESS_RESTS);
    assert.match(await search(page), /^\?servers=6&.*&pinned=servers:3$/);
  });
  // Another scenario is no comparison with the run before, not even one that still runs.
  await withPage(`/variant/slow${link.replace('pinned', 'before')}`, { before: RECORD_RUNS }, async (page) => {
    await page.until('window.runs?.length === 1');
    await click(page, '#presets button:nth-of-type(2)');
    await page.settled();
    assert.equal(await page.text('compared'), '');
    assert.equal(await page.evaluate('runs.length'), 2);
    assert.doesNotMatch(await search(page), /before/);
  });
});

browserTest('a baseline that does not run is dropped; a broken engine does not cost the link its baseline', async () => {
  await withPage(`/variant/refusing/${DEFAULT_QUERY}&pinned=seed:13`, {}, async (page) => {
    await page.settled();
    assert.match(await page.text('verdict'), /^All 10,000 /);
    assert.equal(await page.text('link-note'), 'The run this link compares with cannot be used, so there is no comparison.');
    assert.equal(await page.evaluate(`document.getElementById('run-error').hidden`), true);
    await sleep(ADDRESS_RESTS);
    assert.equal(await search(page), DEFAULT_QUERY);
  });
  for (const extra of ['&pinned=servers:4&moment=7', '&before=servers:4']) {
    await withPage(`/variant/missing/${DEFAULT_QUERY}${extra}`, {}, async (page) => {
      await page.until(`!document.getElementById('run-error').hidden`);
      await sleep(ADDRESS_RESTS);
      assert.equal(await search(page), DEFAULT_QUERY + extra, 'a reload may still work');
    });
  }
});

browserTest('a drag writes the address once, and Copy link does not wait for it', () =>
  withPage('/', { before: `{ const write = history.replaceState; window.writes = 0; history.replaceState = function (...all) { writes++; return write.apply(this, all); }; }` }, async (page) => {
    await page.settled();
    await sleep(ADDRESS_RESTS);
    const before = await page.evaluate('writes');
    await page.evaluate(`(async () => {
      const slider = document.getElementById('service-range');
      for (let value = 40; value < 90; value++) {
        slider.value = value;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    })()`);
    await page.settled();
    await sleep(ADDRESS_RESTS);
    assert.ok((await page.evaluate('writes')) - before <= 2, `${await page.evaluate('writes')} writes`);
    const [copied, href] = await page.evaluate(`(async () => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } });
      document.querySelector('[data-step="1"]').click();
      document.getElementById('copy-link').click();
      return [copied, location.href];
    })()`);
    assert.equal(copied, href);
    assert.match(copied, /servers=4&/);
    await page.settled();
    await sleep(ADDRESS_RESTS);
    assert.equal(await page.evaluate('location.href'), copied, 'the write that was pending changes nothing');
  }));

browserTest('a browser that refuses to write the address does not break the page', () =>
  withPage('/', { before: `window.write = history.replaceState; history.replaceState = () => { throw new DOMException('100 times per 30 seconds', 'SecurityError'); };` }, async (page) => {
    await page.settled();
    await click(page, '[data-step="1"]');
    await page.settled();
    await click(page, '#pin');
    await click(page, '[data-step="1"]');
    await page.settled();
    await sleep(ADDRESS_RESTS);
    assert.equal(await page.text('compared'), '4 servers');
    assert.equal(await search(page), '');
    const url = `${site}/${DEFAULT_QUERY.replace('scenario=three&servers=3', 'servers=5')}&pinned=servers:4`;
    await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } })`);
    await click(page, '#copy-link');
    assert.equal(await page.evaluate('copied'), url, 'the link is right all the same');
    // The page tries again by itself.
    await page.evaluate('history.replaceState = write');
    await page.until(`location.href === '${url}'`);
    assert.deepEqual(page.problems, []);
  }));

browserTest('fingers get targets of 44 pixels', () =>
  withPage('/?scenario=saw', { width: 375, height: 812 }, async (page) => {
    await page.settled();
    const small = await page.evaluate(`[...document.querySelectorAll('button, select, input, summary')]
      .filter((e) => e.offsetParent && !e.closest('.about'))
      .map((e) => [e.id || e.textContent.trim() || e.value, (e.closest('.sizes label') ?? e).getBoundingClientRect()])
      .filter(([, box]) => box.height < 43.9 || box.width < 43.9).map(([name, box]) => name + ' ' + box.width + 'x' + box.height)`);
    assert.deepEqual(small, []);
  }));

browserTest('engine errors, a missing engine and a failed check are shown in the page', async () => {
  await withPage('/variant/failing/', {}, async (page) => {
    await page.until(`!document.getElementById('run-error').hidden`);
    assert.match(await page.text('run-error'), /deliberate failure/);
    assert.equal(await page.evaluate(`document.getElementById('results').hidden`), true);
  });
  await withPage('/variant/missing/', {}, async (page) => {
    await page.until(`!document.getElementById('run-error').hidden`);
    assert.match(await page.text('run-error'), /could not be loaded/);
  });
  await withPage('/variant/mismatch/', {}, async (page) => {
    await page.settled();
    assert.match(await page.text('verdict'), /^Check failed: 1,234 of 10,000 /);
    assert.equal(await page.evaluate(`document.getElementById('verdict').classList.contains('fail')`), true);
    await page.shot('mismatch-1280');
  });
});

browserTest('the mock note follows the mock field', async () => {
  for (const [variant, hidden] of [['marked', false], ['unmarked', true]]) {
    await withPage(`/variant/${variant}/`, {}, async (page) => {
      await page.settled();
      assert.equal(await page.evaluate(`document.getElementById('mock-note').hidden`), hidden, variant);
    });
  }
});

browserTest('a million customers, several times over, in the worker', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.evaluate(`document.querySelector('input[value="1000000"]').click()`);
    await page.settled();
    for (let run = 0; run < 6; run++) {
      const verdict = await page.text('verdict');
      assert.equal(verdict, 'All 1,000,000 simulated waiting times equal an exact calculation');
      await page.evaluate(`document.getElementById('new-seed').click()`);
      await page.settled();
    }
    console.log(`      ${await page.text('speed')}`);
    assert.deepEqual(page.problems, []);
  }));

browserTest('charts can be read from the keyboard and as tables', () =>
  withLab('/', {}, async (page) => {
    await page.settled();
    for (const id of ['waits', 'in-system', 'running-mean']) {
      await page.evaluate(`document.getElementById('${id}').focus()`);
      await page.key('ArrowRight');
      await page.key('ArrowRight');
      assert.equal(await page.evaluate(`document.querySelector('#${id} .tip').hidden`), false, id);
      assert.notEqual(await page.evaluate(`document.querySelector('#${id} [aria-live]').textContent`), '', id);
      assert.match(await page.evaluate(`document.getElementById('${id}').getAttribute('aria-label')`), /\d/, id);
      if (id === 'in-system') await page.shot('tooltip-1280');
    }
    await page.evaluate(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
    await page.until(`document.querySelectorAll('.chart .table tbody').length === 3`);
    const rows = await page.evaluate(`[...document.querySelectorAll('.chart .table tbody')].map((b) => b.rows.length)`);
    assert.deepEqual(rows, [POINTS, BINS + 1, POINTS]);
    const unnamed = await page.evaluate(`[...document.querySelectorAll('input, button')].filter((e) => !e.labels?.length && !e.ariaLabel && !e.textContent.trim()).map((e) => e.id)`);
    assert.deepEqual(unnamed, []);
  }));

browserTest('the moment slider and the play button move the picture', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.set('moment', 239);
    assert.equal(await page.text('moment-caption'), 'No customer is waiting, and none of the 3 servers is busy.');
    await page.evaluate(`document.getElementById('play').click()`);
    await page.until(`document.getElementById('moment').valueAsNumber > 5`);
    await page.evaluate(`document.getElementById('play').click()`);
    const stopped = await page.evaluate(`document.getElementById('moment').value`);
    await sleep(200);
    assert.equal(await page.evaluate(`document.getElementById('moment').value`), stopped);
  }));

browserTest('reduced motion: no play button, no travelling progress bar', () =>
  withPage('/', { still: true }, async (page) => {
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('play').hidden`), true);
    const name = await page.evaluate(`(document.getElementById('progress').classList.add('running'), getComputedStyle(document.getElementById('progress'), '::after').animationName)`);
    assert.equal(name, 'none');
  }));

browserTest('without JavaScript the page says what it needs', () =>
  withPage('/', { scripts: false }, async (page) => {
    await page.until(`document.querySelector('.no-script')?.offsetHeight > 0`);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.needs-script')].some((e) => e.offsetHeight > 0)`), false);
    await page.shot('noscript-1280');
  }));

browserTest('nothing overflows on phone or desktop, light, dark and wide font', async () => {
  for (const [width, height, wide] of [[320, 640], [375, 812], [1280, 800], [800, 1000], [320, 640, true], [375, 812, true], [800, 1000, true]]) {
    for (const dark of wide ? [false] : [false, true]) {
      await withLab('/', { width, height, dark, before: wide ? WIDE_FONT : '' }, async (page) => {
        await page.settled();
        const name = `${width}x${height}-${dark ? 'dark' : 'light'}${wide ? '-wide-font' : ''}`;
        if (SHOTS) await sleep(300); // let the results fade in
        assert.ok((await page.evaluate(OVERFLOW)) <= 0, `${name} scrolls sideways`);
        await page.shot(name);
        await page.set('arrivals-range', RATE_STOPS.indexOf(0.9));
        await page.settled();
        const cut = await page.evaluate(`[...document.querySelectorAll('#board p, #board dd, .controls button, .controls label')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`);
        assert.deepEqual(cut, [], `${name}: text is cut off`);
        const [title, copy] = await page.evaluate(`(() => {
          const range = document.createRange();
          range.selectNodeContents(document.getElementById('lab-heading'));
          return [range.getBoundingClientRect().right, document.getElementById('copy-link').getBoundingClientRect().left];
        })()`);
        assert.ok(title <= copy, `${name}: the heading of the lab runs into Copy link`);
        const buttons = await page.evaluate(`[...document.querySelectorAll('#staffing button')].map((e) => e.offsetHeight)`);
        assert.ok(Math.max(...buttons) <= 44, `${name}: the staffing buttons wrap`);
        const fullHeight = await page.evaluate('document.documentElement.scrollHeight');
        await page.shot(`${name}-full`, { x: 0, y: 0, width, height: fullHeight, scale: 1 });
        await page.evaluate(`[...document.querySelectorAll('#presets button')].at(-1).click(); document.querySelector('input[value="1000000"]').click()`);
        await page.settled();
        assert.ok((await page.evaluate(OVERFLOW)) <= 0, `${name}, overloaded, scrolls sideways`);
        if (SHOTS) await sleep(300);
        const overloadedHeight = await page.evaluate('document.documentElement.scrollHeight');
        await page.shot(`${name}-overloaded-full`, { x: 0, y: 0, width, height: overloadedHeight, scale: 1 });
        assert.deepEqual(page.problems, []);
      });
    }
  }
});

// ---- The introduction, in the browser ----------------------------------------

const STATES = isPublic ? ['public'] : ['private', 'public'];
const pathOf = (state) => (state === 'public' ? '/public/' : '/');
const FIRST_SIZES = [[320, 640], [375, 812], [390, 844], [800, 1000], [1024, 768], [1280, 800], [1440, 900]];
const REPLAY_PICTURE = `[...document.querySelectorAll('.replay .lane')].map((e) => e.innerHTML).join('')`;
const seeReplay = (page) => page.evaluate(`document.querySelector('.replay').scrollIntoView({block: 'center'})`);
const REPLAY_READY = `!document.getElementById('play-replay').hidden`;
const stubClipboard = (page) =>
  page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } })`);

browserTest('the code, porting table and guides work without changing a shared run', async () => {
  for (const state of STATES) await withPage(pathOf(state) + '?servers=5&pinned=servers:3&moment=12', { still: true }, async (page) => {
    await page.settled();
    const address = await page.evaluate('location.href');
    await click(page, '.example summary');
    assert.ok(await page.evaluate(`document.querySelector('.example details pre').offsetHeight > 0`));
    for (const target of ['port', 'docs']) {
      await click(page, '.bar [href="#' + target + '"]');
      assert.equal(await page.evaluate('document.activeElement.id'), target);
      assert.ok(await page.evaluate(`Math.abs(document.activeElement.getBoundingClientRect().top) < 1`));
    }
    await click(page, '.notes summary');
    assert.match(await page.evaluate(`document.querySelector('.notes').innerText`), /PreemptiveResource/);
    await click(page, '.try');
    await page.until(AT_LAB);
    assert.equal(await page.value('moment'), '12');
    assert.equal(await page.text('compared'), '3 servers');
    assert.equal(await page.evaluate('location.href'), address);
    assert.deepEqual(page.problems, []);
  });
});

browserTest('the introduction: what this is and the way onward are in the first window, and nothing collides in normal or wide fonts', async () => {
  for (const [state, [width, height]] of STATES.flatMap((state) => FIRST_SIZES.map((size) => [state, size]))) {
    for (const wide of [false, true]) {
      for (const dark of wide ? [false] : [false, true]) {
        await withPage(pathOf(state), { width, height, dark, still: true, before: wide ? WIDE_FONT : '' }, async (page) => {
          await page.settled();
          const name = `${state}-${width}x${height}-${dark ? 'dark' : 'light'}${wide ? '-wide-font' : ''}`;
          await page.shot(name);
          if (SHOTS && !wide && (width === 1440 || width === 390)) {
            await page.shot(name + '-full', { x: 0, y: 0, width, height: await page.evaluate('document.documentElement.scrollHeight'), scale: 1 });
          }
          // Measure the landing state before expanding the complete program and guides.
          const below = await page.evaluate(`['.first h1', '.what', '.try', '.release', ...(document.querySelector('#command') ? ['#command'] : [])].filter((q) => document.querySelector(q).getBoundingClientRect().bottom > innerHeight)`);
          await page.evaluate(`document.querySelectorAll('.first details, .story details').forEach((d) => { d.open = true; })`);
          const found = await page.evaluate(`(() => {
            const parts = [...document.querySelectorAll(':is(.first, .story) :is(h1, h2, p, dt, dd, li, a, button, .lane, pre, td, th, summary, figcaption:not(.replay figcaption), .trace, #command)')]
              .filter((e) => e.getClientRects().length && !e.querySelector('p, a, button'));
            const boxes = parts.map((e) => {
              const range = document.createRange();
              range.selectNodeContents(e);
              const box = e.matches('a, button, .lane, pre, .trace, #command') ? e.getBoundingClientRect() : range.getBoundingClientRect();
              return { name: e.className + ' ' + e.textContent.trim().slice(0, 25), left: box.left, right: box.right, top: box.top, bottom: box.bottom };
            });
            const collisions = [];
            boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) collisions.push(a.name + ' / ' + b.name);
            }));
            const lab = ${LAB_TOP};
            return {
              collisions, lab, parts: parts.length,
              outside: boxes.filter((b) => b.left < 0 || b.right > innerWidth || b.bottom > lab).map((b) => b.name),
              board: document.getElementById('board').getBoundingClientRect().top,
              small: parts.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent),
            };
          })()`);
          assert.deepEqual(below, [], `${name}: only after scrolling`);
          assert.ok(found.parts >= 20, `${name}: ${found.parts} parts looked at`);
          assert.deepEqual(found.outside, [], `${name}: outside its place`);
          assert.deepEqual(found.collisions, [], `${name}: on top of each other`);
          assert.deepEqual(found.small, [], `${name}: too small to read`);
          assert.ok(found.lab >= height && found.board > found.lab, `${name}: the lab and its board come after it`);
          assert.ok((await page.evaluate(OVERFLOW)) <= 0, `${name} scrolls sideways`);
          // The board belongs to the lab: anywhere in the introduction, it is not over the text.
          const over = await page.evaluate(`(() => {
            const board = document.getElementById('board');
            const over = [];
            for (let y = 0; y < ${LAB_TOP} + scrollY - innerHeight; y += innerHeight / 2) {
              scrollTo(0, y);
              if (board.getBoundingClientRect().top < innerHeight) over.push(y);
            }
            scrollTo(0, 0);
            return over;
          })()`);
          assert.deepEqual(over, [], `${name}: the board is over the introduction`);
          await page.shot(`${name}-whole`, { x: 0, y: 0, width, height: Math.ceil(found.lab) + 200, scale: 1 });
        });
      }
    }
  }
});

browserTest('the bare address and a link to the defaults open at the introduction, a result at the lab', async () => {
  // In every frame: is something visible while the page is not where it will stay?
  const watch = `window.shownAbove = 0; (function look() {
    const lab = document.getElementById('lab');
    if (lab && getComputedStyle(document.body).visibility === 'visible' && lab.getBoundingClientRect().top > 1) shownAbove++;
    requestAnimationFrame(look);
  })();`;
  for (const path of ['/', `/${DEFAULT_QUERY}`, '/?scenario=mills', `/${FORMER_DEFAULT}`, '/?utm_source=mail']) {
    await withPage(path, {}, async (page) => {
      await page.settled();
      assert.equal(await page.evaluate('scrollY'), 0, path);
      assert.equal(await page.evaluate(`getComputedStyle(document.body).visibility`), 'visible', path);
      assert.equal(await page.evaluate(`document.activeElement === document.body`), true, path);
    });
  }
  const changed = DEFAULT_QUERY.replace('scenario=three&servers=3', 'servers=4');
  for (const query of [changed, `${DEFAULT_QUERY}&pinned=this`, `${changed}&before=servers:3`, `${DEFAULT_QUERY}&moment=12`, '?scenario=cmm', '?scenario=checkout', '?servers=nonsense']) {
    for (const [width, height] of [[375, 812], [1280, 800]]) {
      await withPage(`/${query}`, { width, height, before: watch }, async (page) => {
        await page.settled();
        assert.equal(await page.evaluate(AT_LAB), true, `${query}: ${await page.evaluate(LAB_TOP)}`);
        assert.equal(await page.evaluate('shownAbove'), 0, `${query}: something else was seen first`);
        assert.deepEqual(page.problems, []);
      });
    }
  }
  // A link to a part of the page goes there, whatever it carries.
  for (const query of ['', changed]) {
    await withPage(`/${query}#about-heading`, {}, async (page) => {
      await page.settled();
      const top = await page.evaluate(`document.getElementById('about-heading').getBoundingClientRect().top`);
      assert.ok(top >= 0 && top < 800, `${query}#about-heading at ${top}`);
    });
  }
});

browserTest('a reload stays where the visitor was', () =>
  withPage('/?servers=4', {}, async (page) => {
    await page.settled();
    assert.equal(await page.evaluate(AT_LAB), true);
    await page.evaluate('scrollTo(0, 0); window.old = true');
    await sleep(300);
    await page.send('Page.reload');
    await page.until(`!window.old && ${SETTLED}`);
    assert.equal(await page.evaluate('scrollY'), 0);
  }));

browserTest('the control of the introduction leads to the lab and takes the focus along; the address stays', async () => {
  for (const still of [false, true]) {
    await withPage('/', { still }, async (page) => {
      await page.settled();
      await sleep(ADDRESS_RESTS);
      await stubClipboard(page);
      const entries = await page.evaluate('history.length');
      await page.evaluate(`document.querySelector('.try').focus()`);
      await page.key('Enter');
      await sleep(40);
      if (still) assert.equal(await page.evaluate(AT_LAB), true, 'at once');
      else assert.equal(await page.evaluate(AT_LAB), false, 'on the way');
      await page.until(AT_LAB);
      assert.equal(await page.evaluate('document.activeElement.id'), 'lab');
      await page.key('Tab');
      assert.equal(await page.evaluate('document.activeElement.id'), 'copy-link', 'the next stop is in the lab');
      await sleep(ADDRESS_RESTS);
      assert.equal(await page.evaluate('location.href'), `${site}/${DEFAULT_QUERY}`);
      assert.equal(await page.evaluate('history.length'), entries);
      await click(page, '#copy-link');
      assert.equal(await page.evaluate('copied'), `${site}/${DEFAULT_QUERY}`);
    });
  }
});

browserTest('an address that ends in #lab opens at the lab and keeps its end', async () => {
  for (const query of ['', '?servers=4']) {
    await withPage(`/${query}#lab`, {}, async (page) => {
      await page.settled();
      assert.equal(await page.evaluate(AT_LAB), true, `${query}: ${await page.evaluate(LAB_TOP)}`);
      await page.set('servers', 6);
      await page.settled();
      await sleep(ADDRESS_RESTS);
      await stubClipboard(page);
      await click(page, '#copy-link');
      const href = await page.evaluate('location.href');
      assert.match(href, /\?servers=6&.*#lab$/);
      assert.equal(await page.evaluate('copied'), href);
      assert.equal(await page.evaluate(AT_LAB), true, 'writing the address does not move the page');
    });
  }
});

browserTest('the picture of the introduction plays a real run, then rests; it adds nothing to the address', () =>
  withPage('/', { before: RECORD_RUNS }, async (page) => {
    const recorded = await page.until(`document.querySelectorAll('.replay .lane svg').length === 2`).then(() => page.evaluate(`document.getElementById('replay-moment').textContent`));
    await seeReplay(page);
    await page.until(REPLAY_READY);
    assert.deepEqual((await page.evaluate('runs')).toSorted(), [3, 3, 4], 'the lab, and one run for each line');
    assert.equal(await page.text('play-replay'), 'Pause');
    const seen = await page.evaluate(`(async () => {
      const seen = new Set();
      for (let i = 0; i < 30; i++) { seen.add(${REPLAY_PICTURE}); await new Promise((resolve) => setTimeout(resolve, 50)); }
      return seen.size;
    })()`);
    assert.ok(seen > 4, `${seen} pictures`);
    await click(page, '#play-replay');
    const paused = await page.evaluate(REPLAY_PICTURE);
    await sleep(250);
    assert.equal(await page.evaluate(REPLAY_PICTURE), paused, 'Pause pauses');
    assert.equal(await page.text('play-replay'), 'Play both');
    await click(page, '#play-replay');
    // Out of sight, nothing moves; back in sight, it goes on.
    await page.evaluate(`scrollTo(0, document.getElementById('board').offsetTop + 400)`);
    await sleep(200);
    const away = await page.evaluate(REPLAY_PICTURE + ` + document.getElementById('replay-moment').textContent`);
    await sleep(400);
    assert.equal(await page.evaluate(REPLAY_PICTURE + ` + document.getElementById('replay-moment').textContent`), away, 'moves out of sight');
    await seeReplay(page);
    await page.until(`document.getElementById('play-replay').textContent === 'Play both'`, 'the end of the replay', 40_000);
    assert.equal(await page.text('replay-moment'), recorded, 'it rests at the longest queue');
    assert.equal(await page.evaluate('location.href'), `${site}/${DEFAULT_QUERY}`);
    assert.deepEqual(page.requests.filter((url) => !url.startsWith(site) && !url.startsWith('data:')), []);
    assert.deepEqual(page.problems, []);
  }));

browserTest('the still picture in the file is the one the engine gives; without the engine it stays', async () => {
  let still;
  await withPage('/', { scripts: false }, async (page) => {
    await page.until(`document.querySelectorAll('.replay .lane svg').length === 2`);
    still = await page.evaluate(`[${REPLAY_PICTURE}, document.getElementById('replay-moment').textContent]`);
    assert.equal(await page.evaluate(`document.querySelectorAll('.replay .customer').length`), 17);
  });
  await withPage('/', { still: true }, async (page) => {
    await page.settled();
    await seeReplay(page);
    await page.until(`document.getElementById('replay-source').textContent.includes('your browser')`);
    assert.deepEqual(await page.evaluate(`[${REPLAY_PICTURE}, document.getElementById('replay-moment').textContent]`), still);
  });
  for (const variant of ['failing', 'missing', 'mismatch', 'marked']) {
    await withPage(`/variant/${variant}/`, {}, async (page) => {
      await page.until(`!document.getElementById('run-error').hidden || ${SETTLED}`);
      await seeReplay(page);
      await sleep(400);
      assert.deepEqual(await page.evaluate(`[${REPLAY_PICTURE}, document.getElementById('replay-moment').textContent]`), still, variant);
      assert.equal(await page.evaluate(`document.getElementById('play-replay').hidden`), true, variant);
      assert.doesNotMatch(await page.text('replay-source'), /your browser/, variant);
    });
  }
});

// The caption changes once the engine has run. A line more would push the lab away from a visitor on the way to it.
browserTest('the caption of the replay is as high before the engine has run as after it', async () => {
  const recorded = /<p id="replay-source">([^<]*)</.exec(html)[1];
  for (const [width, wide] of [320, 360, 375, 390, 412, 430, 600, 768, 800, 1024, 1280, 1440].flatMap((width) => [[width, false], [width, true]])) {
    await withPage('/', { width, height: 1000, still: true, before: wide ? WIDE_FONT : '' }, async (page) => {
      await page.settled();
      await seeReplay(page);
      await page.until(`document.getElementById('replay-source').textContent.includes('your browser')`);
      const heights = await page.evaluate(`(() => {
        const height = () => document.querySelector('.replay').getBoundingClientRect().height;
        const after = height();
        document.getElementById('replay-source').textContent = ${JSON.stringify(recorded)};
        return [height(), after];
      })()`);
      assert.equal(heights[0], heights[1], `${width}${wide ? ' in a wide font' : ''}`);
    });
  }
});

browserTest('with reduced motion nothing in the introduction moves', () =>
  withPage('/', { still: true }, async (page) => {
    await page.settled();
    await seeReplay(page);
    await page.until(`document.getElementById('replay-source').textContent.includes('your browser')`);
    const before = await page.evaluate(`document.querySelector('.first').innerHTML + document.querySelector('.replay').innerHTML`);
    await sleep(700);
    assert.equal(await page.evaluate(`document.querySelector('.first').innerHTML + document.querySelector('.replay').innerHTML`), before);
    assert.equal(await page.evaluate(`document.getElementById('play-replay').hidden`), true);
    assert.equal(await page.evaluate(`document.getAnimations().length`), 0);
  }));

browserTest('the headline comes first, there is one h1, and no heading level is skipped', async () => {
  for (const state of STATES) await withPage(pathOf(state), {}, async (page) => {
    await page.settled();
    const levels = await page.evaluate(`[...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((e) => Number(e.tagName[1]))`);
    assert.equal(levels[0], 1);
    assert.equal(levels.filter((level) => level === 1).length, 1);
    levels.slice(1).forEach((level, i) => assert.ok(level <= levels[i] + 1, `${levels}`));
    const { nodes } = await page.send('Accessibility.getFullAXTree');
    const first = nodes.find((node) => !node.ignored && ['heading', 'paragraph', 'StaticText', 'link', 'button', 'image', 'list'].includes(node.role?.value));
    assert.equal(first.role.value, 'heading');
    assert.equal(first.name.value, await page.evaluate(`document.querySelector('.first h1').textContent.trim()`));
    await page.evaluate(`document.activeElement.blur()`);
    await seeReplay(page);
    await page.until(REPLAY_READY);
    const links = state === 'public' ? ['#install', 'Source'] : [];
    const install = state === 'public' ? ['copy-command'] : [];
    const guides = state === 'public' ? ['SimPy-to-simpulse table', 'Porting guide', 'Concepts', 'Experiments', 'Examples', 'Differential tests'] : [];
    const expected = ['#port', '#docs', '#lab', ...links, 'try', '#port', 'Show the full Blood program', ...install,
      ...guides, 'Resources, interrupts and conditions', 'Random streams and statistics', 'Experiments and confidence intervals',
      'How much does the seed matter?', '#lab', 'play-replay', 'copy-link'];
    await page.evaluate('scrollTo(0,0)');
    const stops = [];
    for (const _ of expected) {
      await page.key('Tab');
      stops.push(await page.evaluate(`document.activeElement.id || document.activeElement.className.replace('needs-script', '').trim() || document.activeElement.hash || document.activeElement.textContent`));
    }
    assert.deepEqual(stops, expected);
  });
});

browserTest('the page of a public repository: the command is copied as it is shown, and all links go to the source and guides', () =>
  withPage('/public/', {}, async (page) => {
    await page.settled();
    await sleep(ADDRESS_RESTS);
    const [, marked] = /<code id="command">(.*?)<\/code>/.exec(await readFile(join(SITE, '../when-public/install.html'), 'utf8'));
    const command = marked.replace(/<[^>]+>/g, '');
    await stubClipboard(page);
    await click(page, '#copy-command');
    await page.until(`document.getElementById('copy-command').textContent === 'Copied'`);
    assert.equal(await page.evaluate('copied'), command);
    assert.equal(await page.evaluate(`document.getElementById('command').innerText`), command);
    await page.evaluate(`navigator.clipboard.writeText = async () => { throw new Error('denied'); }; document.getElementById('copy-command').click()`);
    await page.until(`getSelection().toString() === ${JSON.stringify(command)}`, 'the command selected, to be copied by hand');
    const { url } = /^(?<host>https:\/\/)?(?<url>.*)$/.exec(command.replace(/^.*github:(.*)@.*$/, 'https://github.com/$1')).groups;
    assert.deepEqual(await page.evaluate(`[...document.links].filter((a) => a.origin !== location.origin).map((a) => [a.textContent, a.href])`), [
      ['Source', `https://${url}`],
      ...['simpy-to-simpulse', 'porting-from-simpy', 'concepts', 'experiments'].map((name, i) =>
        [['SimPy-to-simpulse table', 'Porting guide', 'Concepts', 'Experiments'][i], `https://${url}/blob/main/docs/${name}.md`]),
      ['Examples', `https://${url}/tree/main/examples`],
      ['Differential tests', `https://${url}/tree/main/differential`],
    ]);

    await click(page, '.bar a[href="#install"]');
    await page.until(`(() => { const { top, bottom } = document.getElementById('install-heading').getBoundingClientRect(); return top >= 0 && bottom < innerHeight / 2; })()`, 'the section in the window');
    assert.equal(await page.evaluate('document.activeElement.id'), 'install');
    assert.equal(await page.evaluate('location.href'), `${site}/public/${DEFAULT_QUERY}`, 'the address stays');
    assert.deepEqual(page.requests.filter((address) => !address.startsWith(site) && !address.startsWith('data:')), []);
    assert.deepEqual(page.problems, []);
  }));

browserTest('without JavaScript the introduction reads as it should, with no control that leads nowhere', () =>
  withPage('/', { scripts: false }, async (page) => {
    await page.until(`document.querySelector('.first h1')?.offsetHeight > 0`);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.first a, .first button, .story a, .story button')].filter((e) => e.getClientRects().length).map((e) => e.textContent)`), [
      'From SimPy', 'Docs', ...(isPublic ? ['Install', 'Source'] : []), 'Port a model',
      ...(isPublic ? ['SimPy-to-simpulse table', 'Porting guide', 'Concepts', 'Experiments', 'Examples', 'Differential tests'] : []),
    ]);
    const text = await page.evaluate(`document.querySelector('.first').innerText + document.querySelector('.story').innerText`);
    for (const part of [/simpulse/, /5,000 random models/, /With 3 servers/, /3\.34\sh/]) assert.match(text, part);
    assert.doesNotMatch(text, /Run in your browser/);
    // Release status stays visible without scripts.
    assert.match(await page.evaluate(`document.querySelector('.release').innerText`), isPublic ? /open source/ : /The first release is in preparation\./);
    await page.shot('first-noscript-1280');
  }));

browserTest('the text of the introduction has enough contrast', async () => {
  for (const [state, dark] of STATES.flatMap((state) => [[state, false], [state, true]])) {
    await withPage(pathOf(state), { dark }, async (page) => {
      await page.settled();
      const low = await page.evaluate(`(() => {
        const channels = (color) => color.match(/[\\d.]+/g).map(Number);
        const luminance = (color) => {
          const [r, g, b] = channels(color).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const behind = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (channels(c)[3] !== 0) return c; } };
        const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        const texts = [...document.querySelectorAll('.first *, .story *')].filter((e) => e.getClientRects().length && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
        const shapes = [...document.querySelectorAll('.replay .customer, .replay .server')];
        return [
          ...texts.map((e) => [e.textContent.trim().slice(0, 30), ratio(getComputedStyle(e).color, behind(e)), 4.5]),
          ...shapes.map((e) => [e.getAttribute('class'), ratio(getComputedStyle(e)[e.matches('.customer') ? 'fill' : 'stroke'], behind(e)), 3]),
        ].filter(([, found, needed]) => !(found >= needed));
      })()`);
      assert.deepEqual(low, []);
    });
  }
});

// ---- Run ------------------------------------------------------------------

let failures = 0;
async function runAll(list) {
  for (const { name, run } of list) {
    try {
      await run();
      console.log(`ok    ${name}`);
    } catch (error) {
      failures++;
      console.log(`FAIL  ${name}\n${error.stack}`);
    }
  }
}

await runAll(tests);
if (existsSync(CHROME)) {
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  await preparePublicCopy();
  server = await startServer();
  site = `http://127.0.0.1:${server.address().port}`;
  try {
    chrome = await startChrome();
    await runAll(browserTests);
  } finally {
    await chrome?.close();
    server.close();
  }
} else {
  console.log(`SKIPPED ${browserTests.length} browser tests: no Chrome at ${CHROME}`);
}
await rm(PUBLIC_SITE, { recursive: true, force: true });
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
