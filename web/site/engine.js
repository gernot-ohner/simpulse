// Loads lab.wasm, the simpulse library with an M/M/c queue on top, and runs experiments on
// it. No dependencies; works in browsers, in Web Workers and in node.
//
// The WebAssembly side is web/lab/lab.blood: one function, `lab_run`, that fills a buffer
// of doubles. The positions below are its layout.

export const BINS = 40; // histogram bins
export const POINTS = 240; // points in each trajectory

const HISTOGRAM = 10;
const IN_SYSTEM = HISTOGRAM + BINS;
const RUNNING_MEAN = IN_SYSTEM + POINTS;
const BUFFER_LEN = RUNNING_MEAN + POINTS;
const BUFFER_BYTES = BUFFER_LEN * Float64Array.BYTES_PER_ELEMENT;

// What `lab_run` returns when it does not return 0.
const MESSAGES = {
  1: 'servers must be between 1 and 64',
  2: 'arrivalRate must be a positive, finite number',
  3: 'serviceRate must be a positive, finite number',
  4: 'customers must be between 1 and 2,000,000',
  5: 'the result buffer is too small: engine.js and lab.wasm do not match',
  6: 'the rates are too low for this many customers: the simulated time would be too long to be exact',
  7: 'the simulation failed',
};

/**
 * Loads the engine. `source` is the URL of lab.wasm or, in node, the bytes of the file.
 */
export async function loadEngine(source) {
  const module = await WebAssembly.compile(await bytesOf(source));
  let wasm = instantiate(module);

  function run({ servers, arrivalRate, serviceRate, customers, seed }) {
    const args = [
      wholeNumber('servers', servers),
      number('arrivalRate', arrivalRate),
      number('serviceRate', serviceRate),
      wholeNumber('customers', customers),
      wholeNumber('seed', seed),
    ];
    // An instance that has trapped rejects every further call, so it is replaced here,
    // before the run that needs it.
    wasm ??= instantiate(module);
    try {
      return call(wasm, args);
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) {
        wasm = null;
        throw new Error(`the simulation stopped unexpectedly (${error.message})`, { cause: error });
      }
      throw error;
    }
  }

  return { run };
}

function call(wasm, args) {
  const buffer = wasm.blood_alloc(BUFFER_BYTES, 16) >>> 0;
  if (buffer === 0) throw new Error('out of memory');
  const start = performance.now();
  const code = Number(wasm.lab_run(...args, buffer, BUFFER_LEN));
  const ms = performance.now() - start;
  // The run may have grown the memory, which detaches older views, so the view is made
  // only now; slice() copies the numbers out of it.
  const out = new Float64Array(wasm.memory.buffer, buffer, BUFFER_LEN).slice();
  wasm.blood_free(buffer, BUFFER_BYTES);
  if (code !== 0) throw new Error(MESSAGES[code] ?? `the simulation failed with code ${code}`);
  return {
    customers: out[0],
    wakes: out[1],
    endTime: out[2],
    meanWait: out[3],
    maxWait: out[4],
    waitedFraction: out[5],
    meanSystemTime: out[6],
    utilisation: out[7],
    oracleMismatches: out[8],
    histogramMax: out[9],
    waitHistogram: out.slice(HISTOGRAM, IN_SYSTEM),
    inSystem: out.slice(IN_SYSTEM, RUNNING_MEAN),
    runningMeanWait: out.slice(RUNNING_MEAN, BUFFER_LEN),
    ms,
  };
}

function instantiate(module) {
  const { exports } = new WebAssembly.Instance(module, {});
  exports.__wasm_call_ctors?.();
  return exports;
}

async function bytesOf(source) {
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error(`could not load ${source}: HTTP ${response.status}`);
  return response.arrayBuffer();
}

// WebAssembly takes a u64 as a BigInt and would silently wrap a negative one.
function wholeNumber(name, value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number that is not negative`);
  }
  return BigInt(value);
}

function number(name, value) {
  if (typeof value !== 'number') throw new Error(`${name} must be a number`);
  return value;
}
