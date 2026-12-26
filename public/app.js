import { BOARD_SIZE, initialState } from '/engine.js';
import { TILE_SIZE, draw, portrait, icon } from './art.js';
import { editStage, isOriginal, loadGrid } from './editor.js';
import { readEvents, download } from './runs.js';
import { configurePilots, nameOf, initialPilots } from './settings.js';
import { TURN_LIMIT, MAX_BATCH_SIZE, FAILURE_LIMIT, TIMEOUT_SECONDS, SIDE_NAMES } from '/rules.js';

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
for (const el of all('[data-turn-limit]')) el.textContent = TURN_LIMIT;
$('#count').max = MAX_BATCH_SIZE;
$('#failureLimit').textContent = FAILURE_LIMIT;
$('#timeoutSeconds').textContent = TIMEOUT_SECONDS;
const board = $('#board');
board.width = board.height = BOARD_SIZE * TILE_SIZE;
board.setAttribute('aria-label', `${BOARD_SIZE} by ${BOARD_SIZE} battlefield`);
for (const scale of all('.scale')) {
  for (let i = 0; i < BOARD_SIZE; i++) scale.append(element('span', i));
}
for (const holder of all('.pilots')) {
  for (let i = 0; i < 2; i++) {
    holder.append($('#pilot').content.cloneNode(true));
    portrait($('canvas', holder.lastElementChild), i);
  }
}
for (const i of all('[data-icon]')) i.outerHTML = icon(i.dataset.icon);

let pilots = await initialPilots();
let grid = loadGrid();
const fresh = () => ({ order: [0, 1], frames: [{ state: initialState(grid) }] });
let match = fresh(),
  cursor = 0,
  playing = false,
  timer;
let active = null,
  batch = [],
  scores = [],
  completed = 0;
const current = () => match.frames[cursor].state;
const running = (mode) => active?.mode === mode;
const pad = (n) => String(n).padStart(2, '0');
const reason = {
  base: 'Base destroyed',
  elimination: 'All lives lost',
  simultaneous: 'Simultaneous defeat',
  'turn limit': 'Turn limit',
  forfeit: 'Forfeit',
  'no contest': 'Endpoint failure',
};
function verdict({ winner, reason: key }) {
  if (key === 'no contest') return 'No contest';
  return winner == null ? 'Draw' : SIDE_NAMES[winner] + ' wins';
}
function resultText(result) {
  return verdict(result) + ' · ' + reason[result.reason];
}

function renderPilots(root, order, state) {
  all(root + ' article').forEach((card, i) => {
    const pilot = pilots[order[i]];
    $('.eyebrow', card).textContent =
      'Pilot 0' + (order[i] + 1) + ' · ' + (pilot.script ? 'Scripted' : 'LLM');
    const title = $('h2', card);
    title.textContent = title.title = nameOf(pilot);
    title.classList.toggle('model', !pilot.script);
    const status = $('.health', card);
    if (state) {
      const lives = state.tanks[i].lives;
      status.innerHTML = icon('heart').repeat(lives);
      status.setAttribute('aria-label', lives + ' lives');
      status.append(element('span', state.bases[i].alive ? 'Base intact' : 'Base lost'));
    } else {
      status.textContent = 'Starts ' + SIDE_NAMES[i].toLowerCase();
    }
  });
}

function renderChoices(content, choice, options) {
  if (!options?.length) return;
  const preview = choice ? `Choice ${choice} · Predicted ${options[choice - 1]}` : 'Available choices';
  if (playing) {
    if (choice) content.append(element('div', preview));
    return;
  }
  const details = element('details', '');
  const list = element('ol', '');
  options.forEach((option, index) => {
    const item = element('li', option);
    if (index + 1 === choice) item.setAttribute('aria-current', 'true');
    list.append(item);
  });
  details.append(element('summary', preview), list);
  content.append(details);
}

function renderLog() {
  const entries = $('#entries');
  entries.replaceChildren();
  function line(turn, text, i) {
    const row = element('div', '');
    const content = element('div', '');
    if (i != null) {
      const label = element('b', SIDE_NAMES[i] + ' ');
      if (i) label.className = 'orange';
      content.append(label);
    }
    content.append(text);
    row.append(element('time', pad(turn)), content);
    entries.append(row);
    return content;
  }
  if (!cursor) {
    if (running('single') && playing && match.frames.length === 1) line(0, 'Waiting for both pilots…');
    else if (running('single') || match.frames.length > 1) line(0, 'Starting positions');
    else {
      line(0, 'Stage loaded. Both pilots ready.');
      const models = pilots.filter((p) => !p.script).length;
      line(
        0,
        models ? 'Up to ' + models * TURN_LIMIT + ' model calls per match.' : 'Scripted duel · No API calls',
      );
      const edit = element('button', models ? 'Edit pilot settings' : 'Connect language models');
      edit.className = 'quiet configure';
      edit.onclick = configure;
      edit.disabled = !!active;
      entries.append(edit);
    }
    return;
  }
  for (let t = cursor; t >= 1; t--) {
    const { state, decisions } = match.frames[t];
    if (state.result) line(t, resultText(state.result));
    for (const event of state.events) line(t, event);
    decisions.forEach(({ action: a, error, ms, choice, options }, i) => {
      const move = a.move === '.' ? 'Hold' : 'Move ' + a.move;
      const info = error ? error + ' · skipped' : move + ' · Aim ' + a.aim + (a.fire ? ' · Fire' : '');
      const content = line(t, info + (pilots[match.order[i]].script ? '' : ' · ' + ms + ' ms'), i);
      renderChoices(content, choice, options);
    });
  }
  entries.scrollTop = 0;
}

function refreshTimeline() {
  const last = match.frames.length - 1;
  $('#next').disabled = cursor === last;
  $('#download').hidden = !last;
  $('#seek').max = Math.max(last, 1);
  $('#seek').disabled = !last;
  $('#seek').value = cursor;
}

function render() {
  const state = current();
  draw(board, state);
  renderPilots('#arena', match.order, state);
  $('#turn').textContent = pad(cursor);
  const last = match.frames.length - 1;
  const ready = last === 0 && !running('single');
  $('#status').textContent = state.result
    ? verdict(state.result)
    : ready
      ? 'Ready'
      : !playing
        ? 'Paused'
        : running('single')
          ? 'Live'
          : 'Replay';
  const label = playing
    ? 'Pause'
    : ready
      ? 'Start match'
      : cursor === last && !running('single')
        ? 'Replay'
        : 'Play';
  $('#play').innerHTML = icon(playing ? 'pause' : 'play') + label;
  $('#play').disabled = ready && running('batch');
  $('#play').title = playing ? 'Pause playback only' : '';
  $('#reset').disabled = running('single') || ready;
  $('.seek').hidden = ready;
  refreshTimeline();
  $('.seek .stop').hidden = !running('single');
  $('#runBatch .stop').hidden = !running('batch');
  $('#runBatch .primary').disabled = !!active;
  $('#count').disabled = !!active;
  $('#editStage').disabled = !!active;
  // Opening a replay swaps out `match`, which the live stream is still writing to.
  for (const button of all('#replays button')) button.disabled = running('single');
  renderLog();
  for (const button of all('.configure')) button.disabled = !!active;
}

function showFrame(index, play = false) {
  clearTimeout(timer);
  cursor = index;
  playing = play && (cursor < match.frames.length - 1 || running('single'));
  render();
  if (playing && cursor < match.frames.length - 1) {
    timer = setTimeout(() => showFrame(cursor + 1, true), 800 / Number($('#speed').value));
  }
}
function switchView(arena) {
  $('#arena').hidden = !arena;
  $('#batch').hidden = arena;
  $('#arenaTab').setAttribute('aria-pressed', arena);
  $('#batchTab').setAttribute('aria-pressed', !arena);
}
$('#arenaTab').onclick = () => switchView(true);
$('#batchTab').onclick = () => switchView(false);
$('#rules').onclick = () => $('#instructions').showModal();
for (const b of all('.close')) b.onclick = () => b.closest('dialog').close();

function resetRuns() {
  $('#results').hidden = true;
  $('#error').hidden = true;
  batch = [];
  scores = [];
  completed = 0;
  match = fresh();
  showFrame(0);
  setupBenchmark();
}
function configure() {
  if (active) return;
  configurePilots(pilots, (selected) => {
    pilots = selected;
    resetRuns();
  });
}
for (const b of all('.configure')) b.onclick = configure;

function toggleEditor(editing) {
  $('#batchTab').disabled = editing;
  board.hidden = $('.legend').hidden = $('.console').hidden = editing;
  $('#tiles').hidden = $('#tileInfo').hidden = $('#editor').hidden = !editing;
}
$('#editStage').onclick = () => {
  if (active) return;
  showFrame(cursor);
  toggleEditor(true);
  editStage(grid, match.frames.length > 1 || completed > 0, (saved, persisted) => {
    toggleEditor(false);
    if (saved) {
      grid = saved;
      resetRuns();
      if (!persisted) {
        $('#error').textContent = 'Browser storage unavailable. Stage changes last until you reload.';
        $('#error').hidden = false;
      }
    }
    $('#editStage').focus({ preventScroll: true });
  });
};

function setupBenchmark() {
  $('#stageName').textContent = isOriginal(grid) ? 'Stage 01' : 'Custom';
  $('#batch .eyebrow').textContent = isOriginal(grid) ? 'Iron Crossing' : 'Iron Crossing · Custom';
  renderPilots('#batch', [0, 1]);
  const calls = pilots.filter((p) => !p.script).length * TURN_LIMIT * Number($('#count').value);
  $('#cost').textContent = calls
    ? 'Up to ' + calls.toLocaleString() + ' model calls'
    : 'Scripted · No API calls';
}
$('#count').oninput = setupBenchmark;
function renderScores() {
  $('#results').hidden = false;
  const noContests = scores[0]?.noContests;
  $('#progress').textContent =
    completed +
    ' / ' +
    $('#count').value +
    ' matches completed' +
    (noContests ? ' · ' + noContests + ' no contest' : '');
  const table = $('#scores');
  table.replaceChildren();
  const row = (tag, values) => {
    const tr = element('tr', '');
    values.forEach((v) => tr.append(element(tag, v)));
    table.append(tr);
  };
  if (completed) {
    row('th', [
      'Pilot',
      'Wins',
      'Win rate',
      'Draws',
      'Kills',
      'Bases',
      'Invalid',
      'Failures',
      'Avg latency',
      'Tokens',
    ]);
    scores.forEach((s, i) =>
      row('td', [
        i + 1 + ' · ' + nameOf(pilots[i]),
        s.wins,
        completed > s.noContests ? ((s.wins / (completed - s.noContests)) * 100).toFixed(1) + '%' : '–',
        s.draws,
        s.kills,
        s.bases,
        s.invalid,
        s.failures,
        pilots[i].script ? '–' : Math.round(s.ms / s.calls) + ' ms',
        s.callsWithUsage ? s.tokens.toLocaleString() : '–',
      ]),
    );
  }
  $('#missing').textContent = scores.some((s, i) => !pilots[i].script && s.callsWithUsage < s.calls)
    ? 'Token totals include only requests with reported usage.'
    : '';
  const replays = $('#replays');
  replays.replaceChildren();
  batch.slice(0, completed).forEach((record, i) => {
    const result = record.frames.at(-1).state.result;
    const button = element(
      'button',
      'Match ' +
        (i + 1) +
        ' · ' +
        (result.winner == null ? verdict(result) : 'Pilot ' + (record.order[result.winner] + 1) + ' wins'),
    );
    button.insertAdjacentHTML('afterbegin', icon('play'));
    button.onclick = () => {
      match = record;
      switchView(true);
      showFrame(0, true);
    };
    replays.append(button);
  });
  $('#exportBatch').disabled = !completed;
}

function receive(event, single) {
  if (event.type === 'abort') {
    $('#error').textContent =
      `Pilot 0${event.pilot + 1} endpoint returned ${event.error}. ` +
      'Check its API key, base URL and model ID. Run stopped.';
    $('#error').hidden = false;
    return;
  }
  if (event.type === 'score') {
    if (!single) {
      scores = event.stats;
      completed = event.match;
      renderScores();
    }
    return;
  }
  if (event.type === 'start') {
    const { order, protocol, startedAt, state } = event;
    const record = { order, protocol, startedAt, frames: [{ state }] };
    if (single) match = record;
    else batch.push(record);
  } else {
    const record = single ? match : batch.at(-1);
    record.frames.push({ state: event.state, decisions: event.decisions });
    if (!single) return;
    if (playing && cursor === record.frames.length - 2) showFrame(cursor, true);
    else refreshTimeline();
  }
}
async function start(count) {
  if (active) return;
  const single = count === 1;
  const controller = new AbortController();
  active = { mode: single ? 'single' : 'batch', controller };
  $('#error').hidden = true;
  if (single) {
    match = fresh();
    showFrame(0, true);
  } else {
    batch = [];
    scores = [];
    completed = 0;
    renderScores();
    render();
  }
  try {
    for await (const event of readEvents(pilots, count, grid, controller.signal)) receive(event, single);
  } catch (error) {
    if (!controller.signal.aborted) {
      $('#error').textContent = error.message;
      $('#error').hidden = false;
    }
  } finally {
    active = null;
    if (single) showFrame(cursor, playing);
    else render();
  }
}
for (const b of all('.stop')) b.onclick = () => active?.controller.abort();
$('#play').onclick = () => {
  if (match.frames.length === 1 && !active) return start(1);
  const restart = !playing && !running('single') && cursor === match.frames.length - 1;
  showFrame(restart ? 0 : cursor, !playing);
};
$('#next').onclick = () => showFrame(cursor + 1);
$('#reset').onclick = () => {
  match = fresh();
  showFrame(0);
};
$('#seek').oninput = (e) => showFrame(Number(e.target.value));
$('#speed').onchange = () => showFrame(cursor, playing);
$('#runBatch').onsubmit = (e) => {
  e.preventDefault();
  start(Number($('#count').value));
};

$('#download').onclick = () => download(pilots, { match }, 'iron-crossing');
$('#exportBatch').onclick = () =>
  download(pilots, { scores, matches: batch.slice(0, completed) }, 'benchmark');
setupBenchmark();
showFrame(0);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let tick = 0;
  setInterval(() => {
    if (!document.hidden && !$('#arena').hidden && !board.hidden) draw(board, current(), ++tick);
  }, 420);
}
