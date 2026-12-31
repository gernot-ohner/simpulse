// A stand-in for engine.js, used only by the tests: the same interface, with a
// plain JavaScript M/M/c simulation behind it instead of simpulse. Its results
// carry `mock: true`, and the page shows a notice whenever it sees that field.

export const BINS = 40;
export const POINTS = 240;

const MAX_SERVERS = 64;
const MAX_CUSTOMERS = 2_000_000;

export async function loadEngine(_source) {
  return { run };
}

function run({ servers, arrivalRate, serviceRate, customers, seed }) {
  requireInteger('servers', servers, 1, MAX_SERVERS);
  requireInteger('customers', customers, 1, MAX_CUSTOMERS);
  requireInteger('seed', seed, 0, Number.MAX_SAFE_INTEGER);
  requirePositive('arrivalRate', arrivalRate);
  requirePositive('serviceRate', serviceRate);

  const started = performance.now();
  const { arrivals, services } = drawCustomers({ arrivalRate, serviceRate, customers, seed });
  const { waits, departures } = simulate(arrivals, services, servers);
  const endTime = departures[customers - 1];

  let totalWait = 0;
  let totalService = 0;
  let maxWait = 0;
  let waited = 0;
  const runningMeanWait = new Float64Array(POINTS);
  let point = 0;
  for (let i = 0; i < customers; i++) {
    totalWait += waits[i];
    totalService += services[i];
    if (waits[i] > maxWait) maxWait = waits[i];
    if (waits[i] > 0) waited++;
    while (point < POINTS && Math.ceil((customers * (point + 1)) / POINTS) === i + 1) {
      runningMeanWait[point++] = totalWait / (i + 1);
    }
  }

  const histogramMax = maxWait > 0 ? maxWait : 1;
  return {
    mock: true,
    customers,
    // The mock has no kernel; this is what its processes would need: one wake to
    // arrive, one to finish, and one more for each customer who had to wait.
    wakes: 2 * customers + waited,
    endTime,
    meanWait: totalWait / customers,
    maxWait,
    waitedFraction: waited / customers,
    meanSystemTime: (totalWait + totalService) / customers,
    utilisation: totalService / (servers * endTime),
    oracleMismatches: countMismatches(arrivals, services, waits, servers),
    histogramMax,
    waitHistogram: histogram(waits, histogramMax),
    inSystem: sampleInSystem(arrivals, departures, endTime),
    runningMeanWait,
    ms: performance.now() - started,
  };
}

function drawCustomers({ arrivalRate, serviceRate, customers, seed }) {
  const random = generator(seed);
  const arrivals = new Float64Array(customers);
  const services = new Float64Array(customers);
  let clock = 0;
  for (let i = 0; i < customers; i++) {
    clock += -Math.log(1 - random()) / arrivalRate;
    arrivals[i] = clock;
    services[i] = -Math.log(1 - random()) / serviceRate;
  }
  return { arrivals, services };
}

// Event by event: take whichever comes first, the next arrival or the next
// departure. Customers in line are those from `head` up to the next arrival.
function simulate(arrivals, services, servers) {
  const customers = arrivals.length;
  const waits = new Float64Array(customers);
  const departures = new Float64Array(customers);
  const finishAt = new Float64Array(servers).fill(Infinity);
  let nextArrival = 0;
  let head = 0;
  let departed = 0;
  while (departed < customers) {
    const arrivalTime = nextArrival < customers ? arrivals[nextArrival] : Infinity;
    const server = indexOfMinimum(finishAt);
    const departureTime = finishAt[server];
    if (departureTime <= arrivalTime) {
      departures[departed++] = departureTime;
      if (head < nextArrival) {
        waits[head] = departureTime - arrivals[head];
        finishAt[server] = departureTime + services[head];
        head++;
      } else {
        finishAt[server] = Infinity;
      }
    } else {
      const free = finishAt.indexOf(Infinity);
      if (free >= 0) {
        finishAt[free] = arrivalTime + services[nextArrival];
        head++;
      }
      nextArrival++;
    }
  }
  return { waits, departures };
}

// The Kiefer-Wolfowitz recursion: each customer takes the server that is free
// earliest. It needs no event queue, so it checks the simulation independently.
function countMismatches(arrivals, services, waits, servers) {
  const freeAt = new Float64Array(servers);
  let mismatches = 0;
  for (let i = 0; i < arrivals.length; i++) {
    const server = indexOfMinimum(freeAt);
    const start = Math.max(arrivals[i], freeAt[server]);
    if (start - arrivals[i] !== waits[i]) mismatches++;
    freeAt[server] = start + services[i];
  }
  return mismatches;
}

function histogram(waits, upperEdge) {
  const bins = new Float64Array(BINS);
  for (const wait of waits) {
    bins[Math.min(BINS - 1, Math.floor((wait / upperEdge) * BINS))]++;
  }
  return bins;
}

function sampleInSystem(arrivals, departures, endTime) {
  const samples = new Float64Array(POINTS);
  let arrived = 0;
  let departed = 0;
  for (let k = 0; k < POINTS; k++) {
    const time = (endTime * k) / (POINTS - 1);
    while (arrived < arrivals.length && arrivals[arrived] <= time) arrived++;
    while (departed < departures.length && departures[departed] <= time) departed++;
    samples[k] = arrived - departed;
  }
  return samples;
}

function indexOfMinimum(values) {
  let best = 0;
  for (let i = 1; i < values.length; i++) if (values[i] < values[best]) best = i;
  return best;
}

// sfc32, seeded from both halves of the 53-bit seed.
function generator(seed) {
  let a = seed >>> 0;
  let b = Math.floor(seed / 2 ** 32) >>> 0;
  let c = 0x9e3779b9;
  let d = 1;
  const next = () => {
    const sum = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + sum) | 0;
    return (sum >>> 0) / 2 ** 32;
  };
  for (let i = 0; i < 16; i++) next();
  return next;
}

function requireInteger(name, value, low, high) {
  if (!Number.isSafeInteger(value) || value < low || value > high) {
    throw new Error(`${name} must be a whole number from ${low} to ${high}, not ${value}`);
  }
}

function requirePositive(name, value) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number, not ${value}`);
  }
}
