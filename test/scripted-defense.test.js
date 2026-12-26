import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SIZE, initialState, step } from '../engine.js';
import { scriptedAction } from '../scripted-pilots.js';
import { SCRIPTED_PILOTS } from '../rules.js';

test('defense stays near home and eliminates Vanguard from either side', () => {
  for (const { id } of SCRIPTED_PILOTS) {
    for (const side of [0, 1]) {
      let state = initialState();
      const home = state.bases[side];
      while (!state.result) {
        const actions = state.tanks.map((_, i) =>
          i === side ? scriptedAction(id, state, i, 'defense') : scriptedAction('attack', state, i),
        );
        state = step(state, actions);
        const tank = state.tanks[side];
        assert.ok(Math.abs(tank.x - home.x) + Math.abs(tank.y - home.y) <= 7);
      }
      assert.deepEqual(state.result, { winner: side, reason: 'elimination' });
      assert.equal(state.kills[side], 3);
    }
  }
});

test('defense spends a spare life to shield an exposed base from an incoming shell', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: 7, y: 14 });
  state.shells.push({ x: 8, y: 13, dir: 'S', owner: 1 });
  const action = scriptedAction('guard', state, 0, 'defense');
  const next = step(state, [action, { move: '.', aim: 'S', fire: false }]);
  assert.equal(next.bases[0].alive, true);
  assert.equal(next.tanks[0].lives, 2);
});

test('defense withholds a shot that could hit home after a contested move', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: 8, y: 13 });
  Object.assign(state.tanks[1], { x: 9, y: 14 });
  const action = scriptedAction('attack', state, 0, 'defense');
  assert.equal(action.move, 'E');
  assert.equal(action.fire, false);
});

test('defense intercepts a flank attack when steel shields the front of both bases', () => {
  const grid = initialState().grid.map((row) => [...row]);
  for (const [x, y] of [[6, 1], [7, 1], [8, 1], [6, 3], [7, 6], [13, 8], [11, 11], [11, 13]]) {
    grid[y][x] = 'X';
    grid[BOARD_SIZE - 1 - y][BOARD_SIZE - 1 - x] = 'X';
  }
  let state = initialState(grid.map((row) => row.join('')));
  while (!state.result) {
    state = step(state, [
      scriptedAction('guard', state, 0, 'defense'),
      scriptedAction('attack', state, 1),
    ]);
  }
  assert.equal(state.bases[0].alive, true);
  assert.equal(state.kills[0], 3);
});
