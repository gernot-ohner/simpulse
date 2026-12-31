// One run of the live lab's engine in node:  node paper/bench_wasm.mjs CUSTOMERS SERVERS RATE
// Loads the committed web/site/lab.wasm and prints one line of key=value fields.
import { readFile } from 'node:fs/promises';
import { loadEngine } from '../web/site/engine.js';

const [customers, servers, arrivalRate] = process.argv.slice(2).map(Number);
const bytes = await readFile(new URL('../web/site/lab.wasm', import.meta.url));
const engine = await loadEngine(bytes);
const r = engine.run({ servers, arrivalRate, serviceRate: 1, customers, seed: 7 });
console.log(`customers=${r.customers} wakes=${r.wakes} oracle_mismatches=${r.oracleMismatches} ms=${r.ms.toFixed(0)}`);
