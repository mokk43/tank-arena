import { BOARD_SIZE, gridWarning, initialState, isReserved, validateGrid } from '/engine.js';
import { draw, swatch, TILE_SIZE } from './art.js';

const key = 'tank-arena.iron-crossing.grid';
const original = initialState().grid;
export const isOriginal = (grid) => grid.every((row, y) => row === original[y]);

export function loadGrid() {
  try {
    const grid = JSON.parse(localStorage.getItem(key));
    if (grid) {
      validateGrid(grid);
      return grid;
    }
  } catch {
    // Storage can be unavailable or contain a stage from an older version.
  }
  return original;
}

const $ = (selector) => document.querySelector(selector);
const canvas = $('#tiles');
canvas.width = canvas.height = BOARD_SIZE * TILE_SIZE;
const palette = [...document.querySelectorAll('[data-tile]')];
let brush = palette[0].dataset.tile;
for (const button of palette) {
  swatch(button.querySelector('canvas'), button.dataset.tile);
  button.onclick = () => {
    brush = button.dataset.tile;
    for (const b of palette) b.setAttribute('aria-pressed', b === button);
  };
}

const rotate = ({ x, y }) => ({ x: BOARD_SIZE - 1 - x, y: BOARD_SIZE - 1 - y });

export function editStage(grid, hasResults, close) {
  const state = initialState(grid);
  const undo = [], redo = [];
  let cursor = null, stroke = null;
  const mirror = $('#mirror');
  mirror.checked = false;
  $('#clearNotice').hidden = !hasResults;

  function preview() {
    draw(canvas, state);
    let info = 'Tank starts and bases are locked.';
    if (cursor) {
      const { x, y } = cursor;
      const tile = palette.find((b) => b.dataset.tile === state.grid[y][x]);
      info = '(' + x + ', ' + y + ') · ' + (isReserved(cursor) ? 'Locked' : tile.textContent);
      const ctx = canvas.getContext('2d');
      ctx.resetTransform();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isReserved(cursor) ? '#ffae83' : '#c0f66a';
      for (const p of mirror.checked ? [cursor, rotate(cursor)] : [cursor]) {
        ctx.strokeRect(p.x * TILE_SIZE + 1, p.y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      }
    }
    $('#tileInfo').textContent = info;
  }

  function refresh() {
    $('#undo').disabled = !undo.length;
    $('#redo').disabled = !redo.length;
    $('#restore').disabled = isOriginal(state.grid);
    $('#saveStage').disabled = grid.every((row, y) => row === state.grid[y]);
    const warning = gridWarning(state.grid);
    $('#stageWarning').textContent = warning;
    $('#stageWarning').hidden = !warning;
    preview();
  }

  // Save one snapshot per stroke, including its mirrored tiles.
  function paint(point) {
    if (isReserved(point)) return;
    for (const { x, y } of mirror.checked ? [point, rotate(point)] : [point]) {
      const row = state.grid[y];
      if (row[x] === brush) continue;
      if (!stroke.changed) {
        undo.push([...state.grid]);
        redo.length = 0;
        stroke.changed = true;
      }
      state.grid[y] = row.slice(0, x) + brush + row.slice(x + 1);
    }
  }

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * BOARD_SIZE / rect.width);
    const y = Math.floor((event.clientY - rect.top) * BOARD_SIZE / rect.height);
    return state.grid[y]?.[x] ? { x, y } : null;
  }

  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    cursor = pointAt(event);
    if (!cursor) return;
    canvas.setPointerCapture(event.pointerId);
    stroke = { changed: false };
    paint(cursor);
    preview();
  };
  canvas.onpointermove = (event) => {
    if (!event.isPrimary) return;
    const next = pointAt(event);
    if (cursor?.x === next?.x && cursor?.y === next?.y) return;
    if (stroke && next) {
      // Fill skipped cells when fast pointer movements span several tiles.
      const from = cursor ?? next;
      const dx = next.x - from.x, dy = next.y - from.y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
      for (let i = 1; i <= steps; i++) {
        paint({ x: Math.round(from.x + dx * i / steps), y: Math.round(from.y + dy * i / steps) });
      }
    }
    cursor = next;
    preview();
  };
  canvas.onlostpointercapture = () => {
    stroke = null;
    refresh();
  };
  canvas.onpointerleave = canvas.onblur = () => {
    cursor = null;
    preview();
  };
  canvas.onfocus = () => {
    cursor ??= { x: 0, y: 0 };
    preview();
  };
  canvas.onkeydown = (event) => {
    if (stroke) return;
    const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    cursor ??= { x: 0, y: 0 };
    if (event.key === ' ' || event.key === 'Enter') {
      stroke = { changed: false };
      paint(cursor);
      stroke = null;
      refresh();
    } else if (Object.hasOwn(arrows, event.key)) {
      const [dx, dy] = arrows[event.key];
      const x = cursor.x + dx, y = cursor.y + dy;
      if (state.grid[y]?.[x]) cursor = { x, y };
      preview();
    } else return;
    event.preventDefault();
  };
  mirror.onchange = preview;
  function replace(next, history) {
    history.push(state.grid);
    state.grid = next;
    refresh();
  }
  $('#restore').onclick = () => {
    redo.length = 0;
    replace([...original], undo);
  };
  $('#undo').onclick = () => replace(undo.pop(), redo);
  $('#redo').onclick = () => replace(redo.pop(), undo);
  $('#discard').onclick = $('#cancelEdit').onclick = () => close();
  $('#saveStage').onclick = () => {
    let persisted = true;
    try {
      if (isOriginal(state.grid)) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(state.grid));
    } catch {
      persisted = false;
    }
    close(state.grid, persisted);
  };
  refresh();
  palette.find((b) => b.dataset.tile === brush).focus({ preventScroll: true });
}
