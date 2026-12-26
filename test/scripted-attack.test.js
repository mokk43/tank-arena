import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SIZE, initialState, step } from '../engine.js';
import { scriptedAction } from '../scripted-pilots.js';
import { SCRIPTED_PILOTS } from '../rules.js';

test('Attack opens a shortcut and destroys the enemy base from either side', () => {
  for (const { id } of SCRIPTED_PILOTS) {
    for (const side of [0, 1]) {
      let state = initialState();
      while (!state.result) {
        const actions = state.tanks.map((_, i) =>
          i === side ? scriptedAction(id, state, i, 'attack') : scriptedAction('attack', state, i),
        );
        state = step(state, actions);
        if (state.turn === 1) assert.equal(side ? state.grid[3][9] : state.grid[12][6], '.');
      }
      assert.deepEqual(state.result, { winner: side, reason: 'base' });
      assert.equal(state.bases[1 - side].destroyedBy, side);
    }
  }
});

test('Attack keeps firing through base cover instead of taking a point-blank tank shot', () => {
  let state = initialState();
  Object.assign(state.tanks[0], { x: 7, y: 3 });
  Object.assign(state.tanks[1], { x: 8, y: 3 });
  while (!state.result) {
    const action = scriptedAction('guard', state, 0, 'attack');
    assert.deepEqual(action, { move: '.', aim: 'N', fire: true });
    state = step(state, [action, { move: '.', aim: 'W', fire: false }]);
  }
  assert.deepEqual(state.result, { winner: 0, reason: 'base' });
});

test('Attack preserves home cover even when a brick blocks the only route out', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  state.grid[13] = '......X.........';
  state.grid[14] = '.....X.#........';
  state.grid[15] = '......X.........';
  const action = scriptedAction('attack', state, 0, 'attack');
  assert.equal(action.fire, false);
  assert.equal(action.move, '.');
});
