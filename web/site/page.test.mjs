// Tests for the page. Run: node web/site/page.test.mjs
//
// The unit tests need only node. The browser tests drive a headless Chrome over
// its debugging protocol; without Chrome they are skipped, and the run says so.
//   CHROME=path     use this Chrome
//   CHROME_FLAGS    extra flags for it, separated by spaces (CI passes --no-sandbox)
//   LAB_SHOTS=dir   also save screenshots into this directory
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { linearScale, nearestIndex, referenceLabelY, tickLabels, ticksCovering, ticksUpTo, tickStep } from './charts.js';
import { formatPercent, formatQuantity } from './format.js';
import { lineCapacity, pointInLine } from './lane.js';
import { BINS, loadEngine, POINTS } from './mock-engine.js';
import { erlangC, hasSteadyState } from './theory.js';

const SITE = fileURLToPath(new URL('.', import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.LAB_SHOTS;

const tests = [];
const test = (name, run) => tests.push({ name, run });
const near = (actual, expected, tolerance = 1e-12) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
const sum = (values) => values.reduce((total, value) => total + value, 0);

// ---- Theory ---------------------------------------------------------------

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

test('formatting', () => {
  assert.equal(formatQuantity(0), '0');
  assert.equal(formatQuantity(0.01234), '0.0123');
  assert.equal(formatQuantity(1.4049), '1.40');
  assert.equal(formatQuantity(1234.5), '1,235');
  assert.equal(formatPercent(1 / 3), '33.3%');
  assert.equal(formatPercent(1), '100.0%');
  assert.equal(formatPercent(0.99999), '>99.9%');
  assert.equal(formatPercent(0.00001), '<0.1%');
});

test('the drawn line: evenly spaced customers, all inside the picture', () => {
  const length = 300;
  const points = Array.from({ length: lineCapacity(length) }, (_, i) => pointInLine(i * 16, length));
  points.forEach(([x, y], i) => {
    assert.ok(x >= 0 && x <= length && y >= 0 && y <= 78, `customer ${i} at ${x}, ${y}`);
    if (i === 0) return;
    const [previousX, previousY] = points[i - 1];
    const gap = Math.hypot(x - previousX, y - previousY);
    assert.ok(gap > 14 && gap < 16.001, `gap ${gap} before customer ${i}`);
  });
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
  slow: altered(`const until = Date.now() + 700; while (Date.now() < until); return engine.run(model);`),
  missing: null,
};

function startServer() {
  const server = createServer(async (request, response) => {
    let path = new URL(request.url, 'http://localhost').pathname;
    const variant = path.match(/^\/variant\/(\w+)(\/.*)$/);
    if (variant) path = variant[2];
    if (path.endsWith('/')) path += 'index.html';
    try {
      if (path.includes('..')) throw new Error('outside the site');
      const replaced = variant && path === `/${engineFile}`;
      if (replaced && VARIANTS[variant[1]] === null) throw new Error('missing on purpose');
      const body = replaced ? VARIANTS[variant[1]] : await readFile(join(SITE, path));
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
async function openPage(chrome, url, { width = 1280, height = 800, dark = false, still = false, scripts = true } = {}) {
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
      const deadline = Date.now() + timeout;
      while (!(await page.evaluate(`Boolean(${expression})`))) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
        await sleep(30);
      }
    },
    text: (id) => page.evaluate(`document.getElementById('${id}').textContent`),
    set: (id, value) =>
      page.evaluate(`(() => { const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`),
    settled: () => page.until(SETTLED, 'a finished run'),
    async key(key) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key });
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
const OVERFLOW = `document.documentElement.scrollWidth - document.documentElement.clientWidth`;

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

browserTest('the page loads, runs and shows every result without errors or outside requests', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    for (const id of ['mean-wait', 'waited', 'system-time', 'utilisation', 'max-wait']) {
      assert.match(await page.text(id), /^[<>]?[\d.,]+%?$/, id);
    }
    assert.equal(await page.text('verdict'), 'All 10,000 waiting times equal the exact Kiefer-Wolfowitz recursion');
    assert.match(await page.text('speed'), /^10,000 customers, [\d,]+ wakes, simulated and checked in [\d.,]+ ms$/);
    assert.equal(await page.text('mean-wait-theory'), `Theory: ${formatQuantity(erlangC({ servers: 3, arrivalRate: 2.5, serviceRate: 1 }).meanWait)}`);
    assert.ok((await page.evaluate(`document.querySelectorAll('#histogram .bar').length`)) > 10);
    assert.equal(await page.evaluate(`document.querySelectorAll('#in-system .line').length`), 2);
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .line').length`), 1);
    assert.equal(await page.evaluate(`document.querySelectorAll('#running-mean .reference').length`), 1);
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
    await page.set('arrivalRate-range', 3.1);
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('arrivalRate').value`), '3.1');
    assert.equal(await page.text('rho'), '0.775');
    await page.evaluate(`document.querySelector('input[value="100000"]').click()`);
    await page.settled();
    assert.match(await page.text('verdict'), /^All 100,000 /);
    const seed = await page.evaluate(`document.getElementById('seed').value`);
    await page.evaluate(`document.getElementById('new-seed').click()`);
    await page.settled();
    assert.notEqual(await page.evaluate(`document.getElementById('seed').value`), seed);
    assert.deepEqual(page.problems, []);
  }));

browserTest('an overloaded queue: notice, no theory, no reference line', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('overload').hidden`), true);
    await page.evaluate(`[...document.querySelectorAll('#presets button')].at(-1).click()`);
    await page.settled();
    assert.match(await page.text('overload'), /never settles/);
    assert.equal(await page.text('mean-wait-theory'), 'No steady state');
    assert.equal(await page.evaluate(`document.querySelectorAll('.reference').length`), 0);
    assert.match(await page.text('moment-caption'), /more than fit in the picture/);
  }));

browserTest('an unusable setting is explained and does not run', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.set('servers', 40);
    assert.equal(await page.text('servers-error'), 'Enter servers as a whole number from 1 to 12.');
    await sleep(400);
    assert.equal(await page.evaluate(`document.getElementById('results').classList.contains('stale')`), true);
    await page.set('servers', 5);
    await page.settled();
    assert.equal(await page.evaluate(`document.getElementById('servers-error').hidden`), true);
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
      assert.equal(verdict, 'All 1,000,000 waiting times equal the exact Kiefer-Wolfowitz recursion');
      await page.evaluate(`document.getElementById('new-seed').click()`);
      await page.settled();
    }
    console.log(`      ${await page.text('speed')}`);
    assert.deepEqual(page.problems, []);
  }));

browserTest('charts can be read from the keyboard and as tables', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    for (const id of ['histogram', 'in-system', 'running-mean']) {
      await page.evaluate(`document.getElementById('${id}').focus()`);
      await page.key('ArrowRight');
      await page.key('ArrowRight');
      assert.equal(await page.evaluate(`document.querySelector('#${id} .tip').hidden`), false, id);
      assert.notEqual(await page.evaluate(`document.querySelector('#${id} [aria-live]').textContent`), '', id);
      assert.match(await page.evaluate(`document.getElementById('${id}').getAttribute('aria-label')`), /\d/, id);
      if (id === 'in-system') await page.shot('tooltip-1280');
    }
    await page.evaluate(`document.querySelectorAll('details').forEach((d) => { d.open = true; })`);
    await page.until(`document.querySelectorAll('.table tbody').length === 3`);
    const rows = await page.evaluate(`[...document.querySelectorAll('.table tbody')].map((b) => b.rows.length)`);
    assert.deepEqual(rows, [POINTS, BINS, POINTS]);
    const unnamed = await page.evaluate(`[...document.querySelectorAll('input, button')].filter((e) => !e.labels?.length && !e.ariaLabel && !e.textContent.trim()).map((e) => e.id)`);
    assert.deepEqual(unnamed, []);
  }));

browserTest('the moment slider and the play button move the picture', () =>
  withPage('/', {}, async (page) => {
    await page.settled();
    await page.set('moment', 239);
    assert.equal(await page.text('moment-caption'), 'Nobody is waiting; 0 of 3 servers busy.');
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

browserTest('nothing overflows, on a phone or a desktop, in either colour scheme', async () => {
  for (const [width, height] of [[375, 812], [1280, 800], [800, 1000]]) {
    for (const dark of [false, true]) {
      await withPage('/', { width, height, dark }, async (page) => {
        await page.settled();
        const name = `${width}x${height}-${dark ? 'dark' : 'light'}`;
        if (SHOTS) await sleep(300); // let the results fade in
        assert.ok((await page.evaluate(OVERFLOW)) <= 0, `${name} scrolls sideways`);
        await page.shot(name);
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
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
