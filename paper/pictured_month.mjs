// The month pictured on the web page, and 2,000 like it, computed with web/site/lab.wasm.
// 480 jobs, one an hour and 2.5 h each on average (both exponential), first come, first served.
// Prints one line of key=value fields. Hours, except where the name says minutes or percent.
import { readFile } from 'node:fs/promises';
import { loadEngine } from '../web/site/engine.js';

const engine = await loadEngine(await readFile(new URL('../web/site/lab.wasm', import.meta.url)));
const month = (servers, seed) =>
  engine.run({ servers, arrivalRate: 1, serviceRate: 0.4, customers: 480, seed });

const erlangWait = (servers, arrivalRate, serviceRate) => {
  const load = arrivalRate / serviceRate;
  let term = 1, sum = 0;
  for (let k = 0; k < servers; k++) { sum += term; term *= load / (k + 1); }
  const all = term * servers / (servers - load);
  return all / (sum + all) / (servers * serviceRate - arrivalRate);
};

const three = month(3, 897), four = month(4, 897);
const waits = [];
let mismatches = three.oracleMismatches + four.oracleMismatches;
for (let seed = 1; seed <= 2000; seed++) {
  const r = month(3, seed);
  mismatches += r.oracleMismatches;
  waits.push(r.meanWait);
}
waits.sort((a, b) => a - b);
const at = (q) => waits[Math.round(q * (waits.length - 1))];
const percent = (a, b) => (100 * (1 - b / a)).toFixed(1);
console.log([
  `three=${three.meanWait.toFixed(2)}`, `four_minutes=${(60 * four.meanWait).toFixed(1)}`,
  `cut=${percent(three.meanWait, four.meanWait)}`,
  `long_three=${erlangWait(3, 1, 0.4).toFixed(2)}`, `long_four_minutes=${(60 * erlangWait(4, 1, 0.4)).toFixed(1)}`,
  `long_cut=${percent(erlangWait(3, 1, 0.4), erlangWait(4, 1, 0.4))}`,
  `low=${at(0.1).toFixed(1)}`, `high=${at(0.9).toFixed(1)}`, `mismatches=${mismatches}`,
].join(' '));
