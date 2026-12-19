import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, step } from '../engine.js';

const act = (move = '.', aim = 'N', fire = false) => ({ move, aim, fire });
const idle = [act(), act('.', 'S')];

function duel(x0, y0, x1, y1) {
  const state = initialState();
  state.grid.fill('.'.repeat(13));
  Object.assign(state.tanks[0], { x: x0, y: y0 });
  Object.assign(state.tanks[1], { x: x1, y: y1 });
  return state;
}

test('stage is rotationally symmetric and turns preserve replay snapshots', () => {
  const state = initialState();
  assert.equal(state.grid.length, 13);
  state.grid.forEach((row, i) => {
    assert.equal(row.length, 13);
    assert.equal(row, [...state.grid[12 - i]].reverse().join(''));
  });
  for (const [a, b] of [state.tanks, state.bases]) {
    assert.equal(a.x + b.x, 12);
    assert.equal(a.y + b.y, 12);
    assert.equal(state.grid[a.y][a.x], '.');
  }
  const actions = [act('E', 'E', true), act('W', 'W', true)];
  const original = structuredClone(state);
  const next = step(state, actions);
  assert.deepEqual(state, original);
  assert.deepEqual(next, step(original, actions));
  assert.equal(next.turn, 1);
  assert.equal(next.tanks[0].x, 4); // Brick blocks movement but not aiming.
  assert.equal(next.tanks[0].dir, 'E');
  assert.equal(next.grid[11][5], '.');
  assert.equal(next.grid[1][7], '.');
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

test('two shots hitting the same brick together both stop', () => {
  const state = duel(3, 5, 5, 5);
  state.grid[5] = '....#........';
  const next = step(state, [act('.', 'E', true), act('.', 'W', true)]);
  assert.equal(next.grid[5][4], '.');
  assert.deepEqual(next.shells, []);
  assert.deepEqual(next.kills, [0, 0]);
});

test('a tank entering a shell fires, loses one life and respawns clear of the opponent', () => {
  const state = duel(5, 10, 4, 11);
  state.shells = [{ x: 5, y: 9, dir: 'S', owner: 1 }];
  const next = step(state, [act('N', 'E', true), idle[1]]);
  assert.deepEqual(next.shells, [{ x: 7, y: 9, dir: 'E', owner: 0 }]);
  assert.equal(next.tanks[0].lives, 2);
  assert.deepEqual(next.kills, [0, 1]);
  const { x, y } = next.tanks[0];
  assert.equal(Math.abs(x - 4) + Math.abs(y - 11), 1);
});

test('simultaneous hits remove one life and the final hit ends the match', () => {
  const state = duel(4, 5, 6, 5);
  state.shells = [{ x: 4, y: 3, dir: 'S', owner: 1 }];
  const attack = [idle[0], act('.', 'W', true)];
  const next = step(state, attack);
  assert.deepEqual(next.tanks[0], { x: 4, y: 11, dir: 'N', lives: 2 });
  assert.deepEqual(next.kills, [0, 1]);
  state.tanks[0].lives = 1;
  const end = step(state, attack);
  assert.deepEqual(end.result, { winner: 1, reason: 'elimination' });
  assert.equal(step(end, attack), end);
});

test('shells cross and both pilots can lose their last life on the same turn', () => {
  const state = duel(4, 5, 6, 5);
  state.tanks.forEach((t) => (t.lives = 1));
  const end = step(state, [act('.', 'E', true), act('.', 'W', true)]);
  assert.deepEqual(end.kills, [1, 1]);
  assert.deepEqual(end.result, { winner: null, reason: 'simultaneous' });
});

test('base hits count through the last substep, including friendly fire and turn 100', () => {
  const state = duel(6, 1, 6, 10);
  state.turn = 99;
  const attack = [act('N', 'N', true), act('.', 'S', true)];
  assert.deepEqual(step(state, idle).result, { winner: null, reason: 'turn limit' });
  assert.deepEqual(step(state, attack).result, { winner: null, reason: 'simultaneous' });
  const win = step(state, [attack[0], idle[1]]);
  assert.equal(win.tanks[0].y, 1);
  assert.equal(win.bases[1].alive, false);
  assert.deepEqual(win.result, { winner: 0, reason: 'base' });
  assert.equal(win.bases[1].destroyedBy, 0);
  const friendly = step(duel(6, 11, 6, 2), [act('.', 'S', true), idle[1]]);
  assert.deepEqual(friendly.result, { winner: 1, reason: 'base' });
  assert.equal(friendly.bases[0].destroyedBy, 0);
  assert.ok(friendly.events.includes('Blue destroyed its own base'));
});
