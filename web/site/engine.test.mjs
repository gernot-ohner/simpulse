// Checks lab.wasm through engine.js:  node web/site/engine.test.mjs
// Exit code 0 when everything holds.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BINS, POINTS, loadEngine } from './engine.js';

// The engine hides its WebAssembly instance. To see its memory and to provoke a trap, this
// test stands in for `WebAssembly.Instance` and keeps the exports of the newest instance.
const RealInstance = WebAssembly.Instance;
let newest;
let instances = 0;
let trapNext = false;
WebAssembly.Instance = function (module, imports) {
  const { exports } = new RealInstance(module, imports);
  newest = exports;
  instances += 1;
  return {
    exports: {
      ...exports,
      lab_run(...args) {
        if (!trapNext) return exports.lab_run(...args);
        trapNext = false;
        // A null buffer with a length: the real function traps on entry.
        return exports.lab_run(...args.slice(0, 5), 0, args[6]);
      },
    },
  };
};

const bytes = await readFile(new URL('./lab.wasm', import.meta.url));
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), [], 'the module imports nothing');
const engine = await loadEngine(bytes);

const NUMBERS = [
  'customers', 'wakes', 'endTime', 'meanWait', 'maxWait', 'waitedFraction',
  'meanSystemTime', 'utilisation', 'oracleMismatches', 'histogramMax', 'ms',
];
const ARRAYS = { waitHistogram: BINS, inSystem: POINTS, runningMeanWait: POINTS };
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const weighted = (xs) => xs.reduce((a, b, k) => a + (k + 1) * b, 0);
const withoutTime = ({ ms, ...rest }) => rest;
const check = (name, body) => {
  body();
  console.log(`ok  ${name}`);
};

for (const [name, servers, arrivalRate, serviceRate] of [
  ['one server, light load', 1, 0.2, 1],
  ['one server, heavy load', 1, 0.95, 1],
  ['two servers', 2, 1.6, 1],
  ['five servers, light load', 5, 1, 1],
  ['five servers, heavy load', 5, 9.5, 2],
  ['one server, more arrivals than it can serve', 1, 2, 1],
  ['64 servers', 64, 60, 1],
]) {
  check(`${name}: every wait equals the oracle's`, () => {
    const customers = 20000;
    const r = engine.run({ servers, arrivalRate, serviceRate, customers, seed: 7 });
    assert.deepEqual(Object.keys(r).sort(), [...NUMBERS, ...Object.keys(ARRAYS)].sort());
    for (const key of NUMBERS) assert.ok(Number.isFinite(r[key]), key);
    for (const [key, length] of Object.entries(ARRAYS)) {
      assert.ok(r[key] instanceof Float64Array && r[key].length === length, key);
      assert.ok(r[key].every(Number.isFinite), key);
      assert.notEqual(r[key].buffer, newest.memory.buffer, `${key} is a copy`);
    }
    assert.equal(r.oracleMismatches, 0);
    assert.equal(r.customers, customers);
    assert.equal(r.wakes, 4 * customers + 1);
    assert.equal(sum(r.waitHistogram), customers);
    assert.ok(r.histogramMax >= r.maxWait && r.histogramMax > 0);
    assert.equal(r.inSystem[0], 0);
    assert.equal(r.inSystem[POINTS - 1], 0);
    assert.equal(r.runningMeanWait[POINTS - 1], r.meanWait);
  });
}

check('equal to the native run (lab_tests.blood, "the reference run ...")', () => {
  const r = engine.run({ servers: 3, arrivalRate: 2.7, serviceRate: 1, customers: 10000, seed: 42 });
  assert.equal(r.wakes, 40001);
  assert.equal(r.endTime, 3693.73171043396);
  assert.equal(r.meanWait, 2.165867768287659);
  assert.equal(r.maxWait, 10.632905006408691);
  assert.equal(r.waitedFraction, 0.8087);
  assert.equal(r.meanSystemTime, 3.1567179370880125);
  assert.equal(r.utilisation, 0.8941726565227838);
  assert.equal(weighted(r.waitHistogram), 87469);
  assert.equal(weighted(r.inSystem), 252240);
  assert.equal(weighted(r.runningMeanWait), 59842.990478011525);
});

const small = { servers: 2, arrivalRate: 1.5, serviceRate: 1, customers: 5000, seed: 1 };

check('equal seeds give equal results, different seeds do not', () => {
  const first = withoutTime(engine.run(small));
  assert.deepEqual(withoutTime(engine.run(small)), first);
  assert.notEqual(engine.run({ ...small, seed: 2 }).meanWait, first.meanWait);
});

check('invalid input throws a readable error, and the engine goes on', () => {
  for (const [change, message] of [
    [{ servers: 0 }, /servers/], [{ servers: 65 }, /servers/], [{ servers: 1.5 }, /servers/],
    [{ servers: -1 }, /servers/], [{ servers: undefined }, /servers/],
    [{ arrivalRate: 0 }, /arrivalRate/], [{ arrivalRate: NaN }, /arrivalRate/], [{ arrivalRate: '1' }, /arrivalRate/],
    [{ serviceRate: -1 }, /serviceRate/], [{ serviceRate: Infinity }, /serviceRate/],
    [{ customers: 0 }, /customers/], [{ customers: 2000001 }, /customers/],
    [{ seed: -1 }, /seed/], [{ serviceRate: 1e-12 }, /too low/],
  ]) {
    assert.throws(() => engine.run({ ...small, ...change }), { name: 'Error', message });
  }
  assert.equal(engine.run(small).oracleMismatches, 0);
  assert.equal(instances, 1);
});

check('after a trap the next run works', () => {
  const before = withoutTime(engine.run(small));
  trapNext = true;
  assert.throws(() => engine.run(small), { name: 'Error', message: /stopped unexpectedly/ });
  assert.deepEqual(withoutTime(engine.run(small)), before);
  assert.equal(instances, 2);
});

// Each case starts with a fresh instance, whose memory is still small. Fragmentation makes the memory creep up for some tens of runs before it settles, so the
// bound is twice the memory after the first run. Losing one list of the inputs per run, or
// one result buffer, would pass it.
for (const [runs, customers] of [[50, 50000], [1000, 100]]) {
  const fresh = await loadEngine(bytes);
  check(`${runs} runs of ${customers.toLocaleString('en')} customers do not grow the memory without bound`, () => {
    const run = (seed) => fresh.run({ servers: 3, arrivalRate: 2.7, serviceRate: 1, customers, seed });
    run(0);
    const first = newest.memory.buffer.byteLength;
    for (let seed = 1; seed < runs; seed++) run(seed);
    const last = newest.memory.buffer.byteLength;
    assert.ok(last <= 2 * first, `${first} bytes after one run, ${last} after ${runs}`);
    console.log(`    ${first} bytes after one run, ${last} after ${runs}`);
  });
}

{
  const fetched = await loadEngine(`data:application/wasm;base64,${bytes.toString('base64')}`);
  check('loading from a URL works', () => assert.equal(fetched.run(small).oracleMismatches, 0));
}

for (const [servers, customers] of [[3, 1000000], [64, 1000000], [3, 2000000]]) {
  const fresh = await loadEngine(bytes);
  check(`${customers.toLocaleString('en')} customers, ${servers} servers`, () => {
    const r = fresh.run({ servers, arrivalRate: 0.9 * servers, serviceRate: 1, customers, seed: 3 });
    assert.equal(r.oracleMismatches, 0);
    assert.equal(r.customers, customers);
    const mib = newest.memory.buffer.byteLength / 2 ** 20;
    console.log(`    ${r.ms.toFixed(0)} ms, memory ${mib.toFixed(0)} MiB`);
    // The inputs and what each customer notes take 80 to 90 bytes for a customer. Nothing else may
    // be kept of one that has left: its records took 128 more.
    const each = newest.memory.buffer.byteLength / customers;
    assert.ok(each <= 100, `${each.toFixed(0)} bytes for each customer`);
  });
}

console.log('all engine checks passed');
