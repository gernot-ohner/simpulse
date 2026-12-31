// Sends models to the engine's worker, one at a time.

/**
 * Only the newest request matters: it waits for the run in progress, whose result is then
 * dropped.
 */
export function createRunner({ onStart, onResult, onError }) {
  let worker = null;
  let running = null;
  let waiting = null;
  let lastId = 0;

  function start(model) {
    worker ??= startWorker();
    running = { id: ++lastId, model, wanted: true };
    onStart(model);
    worker.postMessage({ id: running.id, model });
  }

  function finish(report) {
    const { wanted } = running;
    running = null;
    if (waiting) {
      const model = waiting;
      waiting = null;
      start(model);
    } else if (wanted) {
      report();
    }
  }

  function startWorker() {
    const started = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    started.addEventListener('message', ({ data }) => {
      if (data.id !== running?.id) return;
      const { model } = running;
      finish(() => (data.error === undefined ? onResult(data.result, model) : onError(data.error)));
    });
    started.addEventListener('error', (event) => {
      event.preventDefault();
      started.terminate();
      worker = null;
      if (running) finish(() => onError(event.message || 'its files could not be loaded'));
    });
    return started;
  }

  return {
    request(model) {
      if (running) {
        waiting = model;
        onStart(model);
      } else {
        start(model);
      }
    },
    cancel() {
      waiting = null;
      if (running) running.wanted = false;
    },
  };
}
