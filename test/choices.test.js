import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SIZE, initialState, step, advance, open, same } from '../engine.js';
import { choicesFor } from '../choices.js';
import { run } from '../matches.js';
import { decide } from '../pilots.js';

const config = { model: 'demo', baseURL: 'https://provider.test/v1' };
const idle = { move: '.', aim: 'N', fire: false };
const reply = (content) => Response.json({ choices: [{ message: { content } }] });

test('the steel loop at (8,8) offers a way out and never repeats the blocked south move', async (t) => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  state.grid[9] = '........X'.padEnd(BOARD_SIZE, '.');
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
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: 7, y: 13 });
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
  assert.ok(blue.every((c) => !/brick \((7,14|8,13|6,15)\)/.test(c.description)));
  assert.ok(
    choicesFor(state, 0, [{ x: 6, y: 13 }]).some((c) => c.description.includes('(6,13) · recent tile')),
  );
});

test('predictions respect incoming shells and a stationary target', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  state.tanks[0] = { x: 7, y: 2, lives: 3, dir: 'N' };
  state.shells = [{ x: 5, y: 2, dir: 'E', owner: 1 }];
  const before = structuredClone(state);
  const options = choicesFor(state, 0);
  assert.ok(options.some((c) => c.description.includes('enemy base falls')));
  for (const c of options) {
    const next = step(state, [c.action, idle]);
    assert.equal(next.tanks[0].lives, next.result?.winner === 0 && c.description.includes('lose a life') ? 2 : 3);
    assert.equal(c.description.includes('enemy base falls'), !next.bases[1].alive);
  }
  assert.deepEqual(state, before);
});

test('a contested destination cannot redirect a shot into the home base', () => {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: 8, y: 13 });
  Object.assign(state.tanks[1], { x: 9, y: 14 });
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
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[0], { x: 6, y: 7 });
  Object.assign(state.tanks[1], { x: 7, y: 6 });
  const attack = [
    { move: 'E', aim: 'N', fire: true },
    { move: 'S', aim: 'W', fire: true },
  ];
  const collision = step(state, attack);
  assert.deepEqual(collision.events, ['Blue move blocked', 'Orange move blocked', 'Shells collided']);
  assert.deepEqual(collision.shells, []);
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
  // Both pilots try to enter (4,7) on the last move.
  const paths = ['NENNNNWWWNN', 'SWSSSWWSWSW'];
  const collisionTurn = paths[0].length;
  const choose = async (pilot, state, side, signal, previous, trail) => {
    if (state.turn === collisionTurn) return decide(pilot, state, side, signal, previous, trail);
    const move = paths[side][state.turn];
    return { action: { move, aim: move, fire: false }, ms: 1, error: null, tokens: null };
  };
  t.mock.method(globalThis, 'fetch', async () => reply('{"choice":1}'));
  const turns = [];
  for await (const event of run(
    { pilots: [config, config], count: 1 },
    new AbortController().signal,
    choose,
  )) {
    if (event.type === 'turn') turns.push(event);
    if (turns.length === collisionTurn + 1) break;
  }
  assert.deepEqual(turns[collisionTurn - 1].state.events, ['Blue move blocked', 'Orange move blocked']);
  for (const [side, decision] of turns[collisionTurn].decisions.entries()) {
    assert.equal(decision.error, null);
    assert.ok(decision.options.length);
    const blocked = paths[side].at(-1);
    assert.ok(decision.options.every((option) => !option.startsWith(`Move ${blocked} (4,7)`)));
  }
  assert.ok(!turns[collisionTurn].state.events.some((e) => e.endsWith('move blocked')));
});

const strategies = [undefined, 'attack', 'defense'];
// Positions are given for Blue and rotated 180 degrees for Orange.
const turned = (side, { x, y }) => (side ? { x: BOARD_SIZE - 1 - x, y: BOARD_SIZE - 1 - y } : { x, y });
const act = (side, action) => (side ? [idle, action] : [action, idle]);
function openBoard(side, mine, theirs, shell, dir) {
  const state = initialState();
  state.grid.fill('.'.repeat(BOARD_SIZE));
  Object.assign(state.tanks[side], turned(side, mine));
  if (theirs) Object.assign(state.tanks[1 - side], turned(side, theirs));
  const heading = side ? { N: 'S', S: 'N' }[dir] : dir;
  state.shells = [{ ...turned(side, shell), dir: heading, owner: 1 - side }];
  return state;
}

test('return routes go around water that a shell can cross, and stop warning behind steel or brick', () => {
  const state = openBoard(0, { x: 7, y: 13 }, { x: 10, y: 9 }, { x: 8, y: 12 }, 'S');
  state.grid[13] = '........~.......';
  const choices = choicesFor(state, 0);
  assert.ok(choices.some((c) => /Move S .*1 step to defend/.test(c.description)));
  assert.ok(choices.some((c) => /Move N .*3 steps to defend/.test(c.description)));
  for (const tile of ['X', '#']) {
    state.grid[13] = '........' + tile + '.......';
    assert.ok(choicesFor(state, 0).every((c) => !/to defend|inbound/.test(c.description)));
  }
});

test('counterfire stops a shell headed home even after the attacker leaves the lane', () => {
  for (const side of [0, 1]) {
    const state = openBoard(side, { x: 7, y: 14 }, null, { x: 8, y: 13 }, 'S');
    for (const strategy of strategies) {
      const choices = choicesFor(state, side, [], strategy);
      assert.ok(choices.length);
      for (const { action, description } of choices) {
        const next = step(state, act(side, action));
        assert.deepEqual(next.events, ['Shells collided']);
        assert.equal(next.bases[side].alive, true);
        assert.equal(next.tanks[side].lives, 3);
        assert.match(description, /incoming shell.*stops the shot/);
      }
    }
  }
});

test('every strategy spends a life to block an otherwise fatal shell', () => {
  for (const side of [0, 1]) {
    // One tile from home, the only block is to drive onto the shell.
    const state = openBoard(side, { x: 7, y: 14 }, null, { x: 8, y: 14 }, 'S');
    assert.equal(step(state, [idle, idle]).bases[side].alive, false);
    for (const strategy of strategies) {
      const choices = choicesFor(state, side, [], strategy);
      assert.ok(choices.length);
      for (const { action } of choices) {
        const next = step(state, act(side, action));
        assert.equal(next.bases[side].alive, true);
        assert.equal(next.tanks[side].lives, 2);
      }
    }
  }
});

test('every strategy offers a winning shot that also costs a life', () => {
  for (const side of [0, 1]) {
    const state = openBoard(side, { x: 7, y: 3 }, { x: 12, y: 12 }, { x: 7, y: 2 }, 'S');
    for (const strategy of strategies) {
      const wins = choicesFor(state, side, [], strategy).filter(
        ({ action }) => step(state, act(side, action)).result?.winner === side,
      );
      assert.equal(wins.length, 1);
      assert.match(wins[0].description, /lose a life.*enemy base falls/);
    }
  }
});
