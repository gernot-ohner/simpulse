// Steady-state results for the M/M/c queue (Erlang C).

// Rates are entered in decimals or as intervals, and products such as 3 * 0.1 are not
// exact in binary floating point, so a load within this distance of 1 counts as 1.
const FULL_LOAD_TOLERANCE = 1e-9;

export function trafficIntensity({ servers, arrivalRate, serviceRate }) {
  return arrivalRate / (servers * serviceRate);
}

export function hasSteadyState(model) {
  return trafficIntensity(model) < 1 - FULL_LOAD_TOLERANCE;
}

/**
 * Steady-state values for an M/M/c queue, or `{ steady: false, rho }` when
 * customers arrive at least as fast as the servers can serve them.
 */
export function erlangC(model) {
  const { servers, arrivalRate, serviceRate } = model;
  const rho = trafficIntensity(model);
  if (!hasSteadyState(model)) return { steady: false, rho };

  // Erlang B by its recursion, which stays in range where factorials overflow.
  const offeredLoad = arrivalRate / serviceRate;
  let blocking = 1;
  for (let k = 1; k <= servers; k++) {
    blocking = (offeredLoad * blocking) / (k + offeredLoad * blocking);
  }
  const probabilityOfWaiting = blocking / (1 - rho * (1 - blocking));
  const meanWait = probabilityOfWaiting / (servers * serviceRate - arrivalRate);
  return {
    steady: true,
    rho,
    probabilityOfWaiting,
    meanWait,
    meanSystemTime: meanWait + 1 / serviceRate,
    utilisation: rho,
  };
}

/** How many customers the line gains per time unit once it is overloaded; 0 at full load. */
export function growthRate(model) {
  const { servers, arrivalRate, serviceRate } = model;
  if (Math.abs(trafficIntensity(model) - 1) <= FULL_LOAD_TOLERANCE) return 0;
  return arrivalRate - servers * serviceRate;
}

/** The fewest servers with which the line settles. */
export function smallestStableServers({ arrivalRate, serviceRate }) {
  let servers = Math.max(1, Math.floor(arrivalRate / serviceRate));
  while (!hasSteadyState({ servers, arrivalRate, serviceRate })) servers++;
  return servers;
}

/**
 * Steady-state values around the present number of servers: one fewer to two more, or the
 * first three numbers that keep up when the present one does not. At most `maxServers`.
 */
export function staffing(model, maxServers) {
  const first = Math.max(model.servers - 1, smallestStableServers(model));
  const last = Math.min(maxServers, Math.max(model.servers, first) + 2);
  const rows = [];
  for (let servers = first; servers <= last; servers++) {
    const { probabilityOfWaiting, meanWait } = erlangC({ ...model, servers });
    rows.push({ servers, current: servers === model.servers, probabilityOfWaiting, meanWait });
  }
  return rows;
}
