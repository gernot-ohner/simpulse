// The home page: forwards shared-run links to lab.html, runs the 2/3/4-server live replay, and copies the install command.
import { indexOfMaximum } from './charts.js';
import { formatMilliseconds } from './format.js';
import { drawLane } from './lane.js';
import { opensAtLab, REPLAY_MODEL } from './settings.js';
import { formatDuration } from './words.js';

const PLAY_FRAME_MS = 60;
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
 * and it stays when the engine or motion is not to be had. Otherwise all three runs execute live
 * in WebAssembly and loop visually side by side whenever in view.
 */
function connectReplay() {
  const card = document.querySelector('.replay');
  const hosts = [...card.querySelectorAll('.lane')];
  const playButton = byId('play-replay');
  let results = null;
  let onScreen = false;
  let playing = false;
  let hour = 0; // simulated clock across all three lanes
  let shownAt = 0; // when the last frame was drawn
  let frame = null;

  // Use the 3-server horizon (478 h, when the 480th customer finishes arriving) so all three
  // lanes stay active throughout the loop.
  const horizon = () => results[1].endTime;
  const step = () => horizon() / (results[1].inSystem.length - 1);
  const show = (text) => {
    hosts.forEach((host, i) => {
      const { inSystem, endTime } = results[i];
      const last = inSystem.length - 1;
      const point = Math.min(last, Math.round((hour / endTime) * last));
      drawLane(host, { servers: Number(host.dataset.servers), inSystem: inSystem[point] }, REPLAY_WIDTH);
    });
    setText('replay-moment', `${text} ${formatDuration(hour, REPLAY_MODEL.unit, REPLAY_MODEL.unit)}`);
  };
  const showLongest = () => {
    hour = indexOfMaximum(results[1].inSystem) * step();
    show('Longest queue at');
  };

  // Asks for frames only while visible and playing.
  const advance = (now) => {
    frame = null;
    if (!playing || !onScreen) return;
    if (now - shownAt >= PLAY_FRAME_MS) {
      shownAt = now;
      hour += step();
      if (hour > horizon()) hour = 0;
      show('After');
    }
    frame = requestAnimationFrame(advance);
  };
  const setPlaying = (on) => {
    playing = on;
    playButton.textContent = on ? 'Pause' : 'Play';
    if (on) frame ??= requestAnimationFrame(advance);
  };
  const offerPlaying = () => {
    playButton.hidden = !results || stillness.matches;
    if (results && stillness.matches) {
      setPlaying(false);
      showLongest();
      hour = 0;
    }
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
    offerPlaying();
    if (!stillness.matches) {
      hour = 0;
      setPlaying(true);
    }
  };

  playButton.addEventListener('click', () => setPlaying(!playing));
  stillness.addEventListener('change', offerPlaying);
  let asked = false;
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).intersectionRatio >= IN_SIGHT;
    if (!onScreen) return;
    if (!asked) start();
    asked = true;
    if (playing) setPlaying(true);
  }, { threshold: IN_SIGHT }).observe(card);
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
