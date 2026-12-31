// The home page: forwards shared-run links to lab.html, runs the 2/3/4-server live replay, and copies the install command.
import { indexOfMaximum } from './charts.js';
import { formatMilliseconds } from './format.js';
import { drawLane } from './lane.js';
import { opensAtLab, REPLAY_MODEL } from './settings.js';
import { formatDuration } from './words.js';

const BASE_STEPS_PER_SEC = 1; // 1×: 1 step/s (~2 h/s), 10×: 10 steps/s, 100×: 100 steps/s
const MAX_FRAME_DT_MS = 250; // clamp jumps after backgrounding a tab
const CONFIRM_MS = 2500;
const REPLAY_WIDTH = 200; // each lane is drawn this wide and scaled to its column
const IN_SIGHT = 0.2; // the share of the card that has to be on screen for it to animate
const stillness = matchMedia('(prefers-reduced-motion: reduce)');
const byId = (id) => document.getElementById(id);
const setText = (id, text) => { byId(id).textContent = text; };

/** Calls `run` once, `ms` after the last call. */
function afterQuiet(ms, run) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
}

/** Only the page of a public repository has a command to copy: see web/go-public.mjs. */
function connectCommand() {
  const button = byId('copy-command');
  const reset = afterQuiet(CONFIRM_MS, () => { button.textContent = 'Copy'; });
  button?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(byId('command').textContent);
      button.textContent = 'Copied';
      setText('announce', 'Command copied');
      reset();
    } catch {
      getSelection().selectAllChildren(byId('command')); // to be copied by hand
    }
  });
}

/** Runs the 2, 3, and 4 server models on the WebAssembly engine in a dedicated worker. */
function runReplay(counts) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const results = [];
    const end = (settle, value) => {
      worker.terminate();
      settle(value);
    };
    worker.addEventListener('message', ({ data: { id, result, error } }) => {
      if (error !== undefined || result.mock || result.oracleMismatches > 0) return end(reject, error);
      results[id] = result;
      if (results.filter(Boolean).length === counts.length) end(resolve, results);
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      end(reject, event.message);
    });
    counts.forEach((servers, id) => {
      const { unit: _unit, ...model } = REPLAY_MODEL;
      worker.postMessage({ id, model: { ...model, servers } });
    });
  });
}

/**
 * The file has a still picture of the 2, 3 and 4 server runs at 376 h, recorded from the engine,
 * and it stays when the engine is unavailable. Otherwise all three runs execute live in
 * WebAssembly, play once while in view, and rest at the longest queue again.
 */
function connectReplay() {
  const card = document.querySelector('.replay');
  const hosts = [...card.querySelectorAll('.lane')];
  const actions = byId('replay-actions');
  const speedButtons = [...card.querySelectorAll('[data-speed]')];
  const playButton = byId('play-replay');
  let results = null;
  let onScreen = false;
  let playing = false;
  let speed = 1;
  let hour = 0; // simulated clock across all three lanes
  let lastTick = 0; // timestamp of the previous animation frame
  let lastPoints = '';
  let lastLabel = '';
  let frame = null;

  const horizon = () => results[1].endTime;
  const step = () => horizon() / (results[1].inSystem.length - 1);
  const show = (text) => {
    const points = results.map(({ inSystem, endTime }) => {
      const last = inSystem.length - 1;
      return Math.min(last, Math.round((hour / endTime) * last));
    });
    const key = points.join(',');
    if (key !== lastPoints) {
      lastPoints = key;
      hosts.forEach((host, i) => {
        drawLane(host, { servers: Number(host.dataset.servers), inSystem: results[i].inSystem[points[i]] }, REPLAY_WIDTH);
      });
    }
    const label = `${text} ${formatDuration(hour, REPLAY_MODEL.unit, REPLAY_MODEL.unit)}`;
    if (label !== lastLabel) {
      lastLabel = label;
      setText('replay-moment', label);
    }
  };
  const showLongest = () => {
    hour = indexOfMaximum(results[1].inSystem) * step();
    show('Longest queue at');
  };
  const setSpeed = (next) => {
    speed = next;
    speedButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed));
    });
  };

  // Asks for frames only while visible and playing.
  const advance = (now) => {
    frame = null;
    if (!playing || !onScreen) return;
    if (lastTick === 0) {
      lastTick = now;
      show('After');
    } else {
      const elapsed = Math.min(now - lastTick, MAX_FRAME_DT_MS);
      lastTick = now;
      hour += (elapsed / 1000) * BASE_STEPS_PER_SEC * speed * step();
      if (hour >= horizon()) {
        setPlaying(false);
        showLongest();
        hour = 0;
        return;
      }
      show('After');
    }
    frame = requestAnimationFrame(advance);
  };
  const setPlaying = (on) => {
    playing = on;
    lastTick = 0;
    playButton.textContent = on ? 'Pause' : 'Play';
    if (on && onScreen) frame ??= requestAnimationFrame(advance);
  };
  const start = async () => {
    try {
      results = await runReplay(hosts.map((host) => Number(host.dataset.servers)));
    } catch {
      return; // the recorded picture stays
    }
    card.dataset.source = 'browser';
    const totalMs = results.reduce((sum, r) => sum + r.ms, 0);
    setText('replay-status', `Simulated in ${formatMilliseconds(totalMs)} ms`);
    actions.hidden = false;
    if (!stillness.matches) {
      hour = 0;
      setPlaying(true);
    }
  };

  speedButtons.forEach((button) => {
    button.addEventListener('click', () => setSpeed(Number(button.dataset.speed)));
  });
  playButton.addEventListener('click', () => setPlaying(!playing));
  stillness.addEventListener('change', () => {
    if (results && stillness.matches) {
      setPlaying(false);
      showLongest();
      hour = 0;
    }
  });
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).intersectionRatio >= IN_SIGHT;
    if (!onScreen) lastTick = 0;
    if (onScreen && playing && results) frame ??= requestAnimationFrame(advance);
  }, { threshold: IN_SIGHT }).observe(card);
  start();
}

// Legacy shared-run links on the root address continue to open in the lab.
const LAB_HASHES = new Set(['#lab', '#about-heading']);
if (opensAtLab(location.search) || LAB_HASHES.has(location.hash)) {
  const hash = location.hash === '#lab' ? '' : location.hash;
  location.replace(new URL(`lab.html${location.search}${hash}`, location.href));
} else {
  document.documentElement.classList.remove('opening');
  connectReplay();
  connectCommand();
  document.documentElement.dataset.ready = 'true';
}
