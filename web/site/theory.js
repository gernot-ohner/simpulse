// Steady-state results for the M/M/c queue (Erlang C).

// The sliders move in steps of 0.1, and products such as 3 * 0.1 are not exact
// in binary floating point, so a load within this distance of 1 counts as 1.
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
