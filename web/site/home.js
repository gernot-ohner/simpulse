// The home page: forwards shared-run links to lab.html, runs the interactive replay demo, and copies the install command.
import { indexOfMaximum } from './charts.js';
import { formatMilliseconds } from './format.js';
import { drawLane } from './lane.js';
import { opensAtLab, REPLAY_MODEL } from './settings.js';
import { formatDuration } from './words.js';

const PLAY_FRAME_MS = 60;
const CONFIRM_MS = 2500;
const REPLAY_WIDTH = 260; // the picture is drawn this wide and scaled to its place
const IN_SIGHT = 0.2; // the share of it that has to be on screen for it to move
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

/** Runs the replay in the picture on the engine, once for each number of servers, in a worker of its own. */
function runReplay(counts, seed) {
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
      worker.postMessage({ id, model: { ...model, servers, seed } });
    });
  });
}

/**
 * The file has a still picture of the initial 3 vs 4 run, recorded from the engine, and it stays
 * when the engine or motion is not to be had. Once loaded, visitors can switch the right-hand
 * server count (2, 4, or 5) or re-run with new arrivals to see simpulse compute live in WebAssembly.
 */
function connectReplay() {
  const card = document.querySelector('.replay');
  const views = [...card.querySelectorAll('.view')];
  const hosts = views.map((view) => view.querySelector('.lane'));
  const playButton = byId('play-replay');
  const rerunButton = byId('rerun-replay');
  const pickerButtons = [...card.querySelectorAll('[data-compare]')];
  let compareServers = Number(hosts[1].dataset.servers);
  let seed = REPLAY_MODEL.seed;
  let results = null;
  let onScreen = false;
  let playing = false;
  let hour = 0; // of the simulated replay
  let shownAt = 0; // when the last frame was drawn
  let frame = null;
  let generation = 0;

  const step = () => results[0].endTime / (results[0].inSystem.length - 1);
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
    const peakIndex = indexOfMaximum(results[0].inSystem);
    hour = peakIndex * step();
    show('Longest queue at');
  };
  const showSummary = () => {
    const maxWait = Math.max(...results.map((r) => r.meanWait), 1e-9);
    views.forEach((view, i) => {
      const count = Number(hosts[i].dataset.servers);
      view.querySelector('.with').textContent = `${count} servers`;
      view.querySelector('.dimension').style.setProperty('--share', (results[i].meanWait / maxWait).toFixed(3));
      view.querySelector('.wait b').textContent = formatDuration(results[i].meanWait, REPLAY_MODEL.unit).replace(' ', '\u00a0');
    });
    const totalMs = results.reduce((sum, r) => sum + r.ms, 0);
    setText('replay-status', `Simulated in ${formatMilliseconds(totalMs)} ms`);
  };

  // Asks for frames only while there is something to move.
  const advance = (now) => {
    frame = null;
    if (!playing || !onScreen) return;
    if (now - shownAt >= PLAY_FRAME_MS) {
      shownAt = now;
      hour += step();
      if (hour > Math.max(...results.map(({ endTime }) => endTime))) {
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
    playButton.textContent = on ? 'Pause' : 'Play';
    if (on) frame ??= requestAnimationFrame(advance);
  };
  const offerControls = () => {
    rerunButton.hidden = !results;
    playButton.hidden = !results || stillness.matches;
    if (results && stillness.matches) {
      setPlaying(false);
      showLongest();
      hour = 0;
    }
  };
  const execute = async (autoplay) => {
    const id = ++generation;
    hosts[1].dataset.servers = String(compareServers);
    pickerButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.compare) === compareServers)));
    let next;
    try {
      next = await runReplay([Number(hosts[0].dataset.servers), compareServers], seed);
    } catch {
      return; // the recorded picture stays
    }
    if (id !== generation) return;
    results = next;
    card.dataset.source = 'browser';
    showSummary();
    offerControls();
    if (autoplay && !stillness.matches) {
      hour = 0;
      setPlaying(true);
    } else {
      setPlaying(false);
      showLongest();
      hour = 0;
    }
  };

  playButton.addEventListener('click', () => setPlaying(!playing));
  rerunButton.addEventListener('click', () => {
    seed = seed === REPLAY_MODEL.seed ? 1042 : (seed * 1664525 + 1013904223) % 1_000_000;
    execute(!stillness.matches);
  });
  pickerButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = Number(btn.dataset.compare);
      if (next === compareServers) return;
      compareServers = next;
      execute(!stillness.matches);
    });
  });
  stillness.addEventListener('change', offerControls);
  let asked = false;
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).intersectionRatio >= IN_SIGHT;
    if (!onScreen) return;
    if (!asked) execute(true);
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
