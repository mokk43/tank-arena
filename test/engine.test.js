import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_SIZE,
  advance,
  gridWarning,
  initialState,
  isReserved,
  open,
  step,
  validateGrid,
} from '../engine.js';
import { DIRECTIONS } from '../rules.js';

const act = (move = '.', aim = 'N', fire = false) => ({ move, aim, fire });
const idle = [act(), act('.', 'S')];

function duel(x0, y0, x1, y1) {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: x0, y: y0 });
  Object.assign(state.tanks[1], { x: x1, y: y1 });
  return state;
}

test('only the four starting positions are reserved for tanks and bases', () => {
  const { grid, tanks, bases } = initialState();
  validateGrid(grid);
  assert.equal(gridWarning(grid), '');
  assert.equal(isReserved({ x: 0, y: 0 }), false);
  for (const { x, y } of [...tanks, ...bases]) {
    assert.ok(isReserved({ x, y }));
    const edited = [...grid];
    edited[y] = grid[y].slice(0, x) + '#' + grid[y].slice(x + 1);
    assert.throws(() => validateGrid(edited), /tank or base/);
  }
});

test('inaccessible firing lanes warn without preventing custom matches', () => {
  const grid = initialState().grid.fill('.'.repeat(BOARD_SIZE));
  grid[8] = 'X'.repeat(BOARD_SIZE);
  validateGrid(grid);
  assert.match(gridWarning(grid), /Neither/);
  // Water lets Blue shoot north but blocks tanks from crossing to the other side.
  grid[8] = 'XXXXXXX~XXXXXXXX';
  assert.match(gridWarning(grid), /Orange/);
  grid[8] = 'XXXXXXXX~XXXXXXX';
  assert.match(gridWarning(grid), /Blue/);
  // After clearing bricks either tank can cross to a new firing lane.
  grid[8] = '#'.repeat(BOARD_SIZE);
  grid[7] = 'XXXX.XXXXXXXXXXX';
  assert.equal(gridWarning(grid), '');
});

test('stage is rotationally symmetric and turns preserve replay snapshots', () => {
  const state = initialState();
  assert.equal(state.grid.length, 16);
  state.grid.forEach((row, i) => {
    assert.equal(row.length, BOARD_SIZE);
    assert.equal(row, [...state.grid[BOARD_SIZE - 1 - i]].reverse().join(''));
  });
  for (const [a, b] of [state.tanks, state.bases]) {
    assert.equal(a.x + b.x, BOARD_SIZE - 1);
    assert.equal(a.y + b.y, BOARD_SIZE - 1);
    assert.equal(state.grid[a.y][a.x], '.');
  }
  const actions = [act('E', 'E', true), act('W', 'W', true)];
  const original = structuredClone(state);
  const next = step(state, actions);
  assert.deepEqual(state, original);
  assert.deepEqual(next, step(original, actions));
  assert.equal(next.turn, 1);
  assert.equal(next.tanks[0].x, state.tanks[0].x); // Brick blocks movement but not aiming.
  assert.equal(next.tanks[0].dir, 'E');
  assert.equal(next.grid[14][7], '.');
  assert.equal(next.grid[1][8], '.');
});

test('both spawns and every open tile are connected without breaking cover', () => {
  const state = initialState();
  const queue = [state.tanks[0]];
  const seen = new Set();
  for (const point of queue) {
    const key = point.y * BOARD_SIZE + point.x;
    if (!open(state, point) || seen.has(key)) continue;
    seen.add(key);
    for (const dir of DIRECTIONS) queue.push(advance(point, dir));
  }
  const floor = [...state.grid.join('')].filter((tile) => tile === '.');
  assert.equal(seen.size, floor.length - state.bases.length);
});

test('each base has two brick layers and a steel barrier beyond each firing position', () => {
  const state = initialState();
  for (const base of state.bases) {
    for (const dir of ['W', 'E', base.y === 0 ? 'S' : 'N']) {
      let point = base;
      for (const tile of '##.X') {
        point = advance(point, dir);
        assert.equal(state.grid[point.y][point.x], tile);
      }
    }
  }
});

test('movement rejects common destinations, swaps and occupied cells but allows following', () => {
  for (const [x1, move, positions] of [
    [6, 'W', [4, 6]],
    [5, 'W', [4, 5]],
    [5, '.', [4, 5]],
    [5, 'E', [5, 6]],
  ]) {
    const next = step(duel(4, 5, x1, 5), [act('E'), act(move)]);
    assert.deepEqual(
      next.tanks.map((t) => t.x),
      positions,
    );
  }
});

test('shells fire after movement and cross water while tanks cannot', () => {
  const state = initialState();
  Object.assign(state.tanks[0], { x: 0, y: 2 });
  const next = step(state, [act('S', 'E', true), idle[1]]);
  assert.deepEqual(next.shells, [{ x: 2, y: 3, dir: 'E', owner: 0 }]);
  const blocked = step(next, [act('E'), idle[1]]);
  assert.equal(blocked.tanks[0].x, 0);
  assert.deepEqual(blocked.shells, []);
  assert.equal(blocked.grid[3][4], 'X');
});

test('opposing shots cancel on or between squares during either square of travel', () => {
  for (const gap of [1, 2, 3, 4]) {
    const state = duel(3, 5, 3 + gap, 5);
    const flights = [];
    const next = step(state, [act('.', 'E', true), act('.', 'W', true)], flights);
    assert.equal(flights[gap - 1].shells.length, 2);
    assert.deepEqual((flights[gap] ?? next).shells, []);
    assert.deepEqual(next.shells, []);
    assert.deepEqual(next.kills, [0, 0]);
    assert.deepEqual(next.events, ['Shells collided']);
  }
});

test('a tank entering a shell fires, loses one life and respawns clear of the opponent', () => {
  const start = initialState().tanks[0];
  const state = duel(5, 10, start.x, start.y);
  state.shells = [{ x: 5, y: 9, dir: 'S', owner: 1 }];
  const next = step(state, [act('N', 'E', true), idle[1]]);
  assert.deepEqual(next.shells, [{ x: 7, y: 9, dir: 'E', owner: 0 }]);
  assert.equal(next.tanks[0].lives, 2);
  assert.deepEqual(next.kills, [0, 1]);
  const { x, y } = next.tanks[0];
  assert.equal(Math.abs(x - start.x) + Math.abs(y - start.y), 1);
});

test('perpendicular shots cancel before hitting a tank unless they arrive at different times', () => {
  const state = duel(4, 5, 6, 5);
  state.shells = [{ x: 4, y: 3, dir: 'S', owner: 1 }];
  const attack = [idle[0], act('.', 'W', true)];
  const collision = step(state, attack);
  assert.equal(collision.tanks[0].lives, 3);
  assert.deepEqual(collision.shells, []);
  assert.deepEqual(collision.kills, [0, 0]);
  state.shells[0].y = 4;
  const next = step(state, attack);
  assert.deepEqual(next.tanks[0], { ...initialState().tanks[0], lives: 2 });
  assert.deepEqual(next.kills, [0, 1]);
  state.tanks[0].lives = 1;
  const end = step(state, attack);
  assert.deepEqual(end.result, { winner: 1, reason: 'elimination' });
  assert.equal(step(end, attack), end);
});

test('separate hits can cost both pilots their last life on the same turn', () => {
  const state = duel(4, 5, 6, 5);
  state.tanks.forEach((t) => (t.lives = 1));
  state.shells = [
    { x: 4, y: 3, dir: 'S', owner: 1 },
    { x: 6, y: 7, dir: 'N', owner: 0 },
  ];
  const end = step(state, idle);
  assert.deepEqual(end.kills, [1, 1]);
  assert.deepEqual(end.result, { winner: null, reason: 'simultaneous' });
});

test('base hits count through the last substep, including friendly fire and turn 100', () => {
  const state = duel(7, 1, 8, 13);
  state.turn = 99;
  const attack = [act('N', 'N', true), act('.', 'S', true)];
  assert.deepEqual(step(state, idle).result, { winner: null, reason: 'turn limit' });
  assert.deepEqual(step(state, attack).result, { winner: null, reason: 'simultaneous' });
  const win = step(state, [attack[0], idle[1]]);
  assert.equal(win.tanks[0].y, 1);
  assert.equal(win.bases[1].alive, false);
  assert.deepEqual(win.result, { winner: 0, reason: 'base' });
  assert.equal(win.bases[1].destroyedBy, 0);
  const friendly = step(duel(8, 14, 7, 2), [act('.', 'S', true), idle[1]]);
  assert.deepEqual(friendly.result, { winner: 1, reason: 'base' });
  assert.equal(friendly.bases[0].destroyedBy, 0);
  assert.ok(friendly.events.includes('Blue destroyed its own base'));
});
test('cover broken by the rival is credited once per brick', () => {
  const near = duel(7, 2, 9, 13);
  near.grid[1] = '.......#'.padEnd(BOARD_SIZE, '.');
  near.grid[14] = '.........#'.padEnd(BOARD_SIZE, '.');
  const next = step(near, [act('.', 'N', true), act('.', 'S', true)]);
  assert.deepEqual(next.breaches, [1, 1]);
  assert.deepEqual(near.breaches, [0, 0]);

  const own = duel(9, 13, 3, 3);
  own.grid[14] = '.........#'.padEnd(BOARD_SIZE, '.');
  const broke = step(own, [act('.', 'S', true), idle[1]]);
  assert.equal(broke.grid[14][9], '.');
  assert.deepEqual(broke.breaches, [0, 0]);

  // The shells cancel before either can break Orange's cover.
  const shared = duel(5, 1, 9, 1);
  shared.grid[1] = '.......#'.padEnd(BOARD_SIZE, '.');
  const both = step(shared, [act('.', 'E', true), act('.', 'W', true)]);
  assert.equal(both.grid[1][7], '#');
  assert.deepEqual(both.breaches, [0, 0]);

  const far = duel(3, 5, 12, 12);
  far.grid[5] = '....#'.padEnd(BOARD_SIZE, '.');
  assert.deepEqual(step(far, [act('.', 'E', true), idle[1]]).breaches, [0, 0]);
});
