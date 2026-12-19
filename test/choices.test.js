import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, step, advance, open, same } from '../engine.js';
import { choicesFor } from '../choices.js';
import { run } from '../matches.js';
import { decide } from '../pilots.js';

const config = { model: 'demo', baseURL: 'https://provider.test/v1' };
const idle = { move: '.', aim: 'N', fire: false };
const reply = (content) => Response.json({ choices: [{ message: { content } }] });

test('the steel loop at (8,8) offers a way out and never repeats the blocked south move', async (t) => {
  const state = initialState();
  Object.assign(state.tanks[1], { x: 8, y: 8 });
  const blocked = { move: 'S', aim: 'S', fire: true };
  const stuck = step(state, [idle, blocked]);
  assert.deepEqual(stuck.events, ['Orange move blocked']);
  let content = JSON.stringify(blocked);
  t.mock.method(globalThis, 'fetch', async () => reply(content));
  const choose = () => decide(config, stuck, 1, undefined, { action: blocked });
  const rejected = await choose();
  assert.equal(rejected.error, 'Invalid action');
  assert.deepEqual(rejected.action, { ...idle, aim: 'S' });
  assert.ok(rejected.options.length > 1 && rejected.options.length <= 8);
  const moves = new Set();
  for (let choice = 1; choice <= rejected.options.length; choice++) {
    content = JSON.stringify({ choice });
    const d = await choose();
    assert.equal(d.choice, choice);
    assert.notEqual(d.action.move, 'S');
    moves.add(d.action.move);
    assert.equal(d.error, null);
  }
  assert.ok(moves.has('W'));
});

test('turn 68: no choice can move east and shoot south into the exposed home base', async (t) => {
  const state = initialState();
  state.turn = 67;
  Object.assign(state.tanks[0], { x: 5, y: 10 });
  state.grid[11] = '.##..#.#..##.';
  const selfHit = { move: 'E', aim: 'S', fire: true };
  assert.equal(step(state, [selfHit, idle]).bases[0].destroyedBy, 0);
  let content = JSON.stringify(selfHit);
  t.mock.method(globalThis, 'fetch', async () => reply(content));
  const invalid = await decide(config, state, 0);
  assert.equal(invalid.error, 'Invalid action');
  let canMoveEast = false;
  for (let choice = 1; choice <= invalid.options.length; choice++) {
    content = JSON.stringify({ choice });
    const { action } = await decide(config, state, 0);
    if (action.move === 'E') canMoveEast = true;
    assert.equal(step(state, [action, idle]).bases[0].alive, true);
  }
  assert.ok(canMoveEast);
});

test('the same numbered options rotate with the side, and include moves with and without fire', () => {
  const state = initialState();
  const blue = choicesFor(state, 0);
  const orange = choicesFor(state, 1);
  const reverse = { N: 'S', S: 'N', W: 'E', E: 'W', '.': '.' };
  assert.deepEqual(
    orange.map((c) => c.action),
    blue.map(({ action: a }) => ({ move: reverse[a.move], aim: reverse[a.aim], fire: a.fire })),
  );
  assert.ok(blue.some((c) => !c.action.fire));
  assert.ok(blue.some((c) => c.description.includes('brick breaks')));
  assert.ok(blue.every((c) => !c.description.includes('brick (5,11)')));
  assert.ok(
    choicesFor(state, 0, [{ x: 4, y: 10 }]).some((c) => c.description.includes('(4,10) · recent tile')),
  );
});

test('predictions respect incoming shells and a stationary target', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(13));
  state.tanks[0] = { x: 6, y: 2, lives: 3, dir: 'N' };
  state.shells = [{ x: 4, y: 2, dir: 'E', owner: 1 }];
  const before = structuredClone(state);
  const options = choicesFor(state, 0);
  assert.ok(options.some((c) => c.description.includes('enemy base falls')));
  for (const c of options) {
    const next = step(state, [c.action, idle]);
    assert.equal(next.tanks[0].lives, 3);
    assert.equal(c.description.includes('enemy base falls'), !next.bases[1].alive);
  }
  assert.deepEqual(state, before);
});

test('a contested destination cannot redirect a shot into the home base', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(13));
  Object.assign(state.tanks[0], { x: 6, y: 10 });
  Object.assign(state.tanks[1], { x: 7, y: 11 });
  const contest = { move: 'N', aim: 'N', fire: false };
  assert.equal(step(state, [{ move: 'E', aim: 'S', fire: true }, contest]).bases[0].alive, false);
  for (const { action } of choicesFor(state, 0)) {
    assert.ok(open(state, advance(state.tanks[0], action.move)));
    assert.ok(!same(advance(state.tanks[0], action.move), state.tanks[1]));
    assert.ok(step(state, [action, contest]).bases[0].alive);
  }
});

test('after a collision both pilots get alternatives that cannot contest the same tile again', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(13));
  Object.assign(state.tanks[0], { x: 6, y: 7 });
  Object.assign(state.tanks[1], { x: 7, y: 6 });
  const attack = [
    { move: 'E', aim: 'N', fire: true },
    { move: 'S', aim: 'W', fire: true },
  ];
  const collision = step(state, attack);
  assert.deepEqual(collision.events, ['Blue move blocked', 'Orange move blocked']);
  const [blue, orange] = [0, 1].map((side) => {
    const choices = choicesFor(collision, side, [{ ...state.tanks[side], blocked: true }]);
    assert.ok(choices.some((c) => c.action.move !== '.'));
    return choices;
  });
  for (const a of blue)
    for (const b of orange) {
      const next = step(collision, [a.action, b.action]);
      assert.ok(!next.events.some((e) => e.endsWith('move blocked')));
    }
});

test('a recorded collision changes the very next model menu in a running match', async (t) => {
  // First eight turns from the Flash/VL match. Both then tried (7,7) another 21 times.
  const opening = [
    ['NN', 'SS'],
    ['NN', 'SS'],
    ['NE', 'SW'],
    ['NN', 'SS'],
    ['ES', 'WN'],
    ['.E', 'SS'],
    ['EE', '.S'],
    ['EN', 'SW'],
  ];
  const choose = async (pilot, state, side, signal, previous, trail) => {
    if (state.turn === opening.length) return decide(pilot, state, side, signal, previous, trail);
    const [move, aim] = opening[state.turn][side];
    return { action: { move, aim, fire: true }, ms: 1, error: null, tokens: null };
  };
  t.mock.method(globalThis, 'fetch', async () => reply('{"choice":1}'));
  const turns = [];
  for await (const event of run(
    { pilots: [config, config], count: 1 },
    new AbortController().signal,
    choose,
  )) {
    if (event.type === 'turn') turns.push(event);
    if (turns.length === 9) break;
  }
  assert.deepEqual(turns[7].state.events, ['Blue move blocked', 'Orange move blocked']);
  for (const [side, decision] of turns[8].decisions.entries()) {
    assert.equal(decision.error, null);
    assert.ok(decision.options.length);
    assert.ok(
      decision.options.every((option) => !option.includes('Move ' + (side === 0 ? 'E' : 'S') + ' (7,7)')),
    );
  }
  assert.ok(!turns[8].state.events.some((e) => e.endsWith('move blocked')));
});
