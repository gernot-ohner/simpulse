// Runs the engine away from the page's thread.
// The one place that picks the engine: './mock-engine.js' has the same interface.
import { loadEngine, BINS, POINTS } from './engine.js';

// WebAssembly memory never shrinks, and a million customers leave the engine
// holding well over 100 MB, so after a large run it is dropped and loaded afresh.
const LARGE_RUN = 200_000;

let engine = null;

self.addEventListener('message', async ({ data: { id, model } }) => {
  try {
    engine ??= await loadEngine(new URL('./lab.wasm', import.meta.url));
    const result = engine.run(model);
    if (result.waitHistogram.length !== BINS || result.inSystem.length !== POINTS) {
      throw new Error('the engine returned charts of an unexpected size');
    }
    if (model.customers > LARGE_RUN) engine = null;
    self.postMessage({ id, result });
  } catch (error) {
    engine = null; // a failed run may leave the engine unusable, so load it afresh
    self.postMessage({ id, error: error?.message || String(error) });
  }
});
