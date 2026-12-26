import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../engine.js';
import { run, validate } from '../matches.js';
import { scriptedAction } from '../scripted-pilots.js';

const pair = {
  pilots: [
    { model: 'alpha', baseURL: 'https://a.test/v1', apiKey: 'a' },
    { model: 'beta', baseURL: 'https://b.test/v1', apiKey: 'b' },
  ],
  count: 2,
};
const idle = { move: '.', aim: 'N', fire: false };

test('run configuration rejects malformed grids before contacting pilots', () => {
  const { grid } = initialState();
  for (const invalid of [null, grid.join(''), grid.slice(1), [...grid, grid[0]]])
    assert.throws(() => validate({ ...pair, grid: invalid }), /rows/);
  for (const row of [null, grid[0].slice(1), grid[0] + '.', '?' + grid[0].slice(1)])
    assert.throws(() => validate({ ...pair, grid: [row, ...grid.slice(1)] }), /tiles/);
});

test('custom cover is restored on side swaps and preserved in replay frames', async () => {
  const { grid } = initialState();
  grid[13] = '......#.........';
  validate({ ...pair, grid });
  const choose = async (_, state, side) => ({
    action: side ? idle : { ...idle, fire: true },
    error: state.turn ? 'Timed out' : null,
    ms: 1,
    tokens: null,
  });
  const events = await Array.fromAsync(run({ ...pair, grid }, new AbortController().signal, choose));
  const starts = events.filter((event) => event.type === 'start');
  assert.deepEqual(
    starts.map((event) => event.order),
    [
      [0, 1],
      [1, 0],
    ],
  );
  for (const { match, state } of starts) {
    assert.notEqual(state.grid, grid);
    assert.deepEqual(state.grid, grid);
    assert.equal(events.find((e) => e.match === match && e.type === 'turn').state.grid[13][6], '.');
  }
  assert.equal(grid[13][6], '#');
  assert.equal(initialState().grid[13][6], '.');
});

test('two endpoints see the same pre-turn snapshot, failures and stats follow the pilot across sides', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    const { model, messages } = JSON.parse(body);
    const id = model === 'alpha' ? 0 : 1;
    assert.equal(url, pair.pilots[id].baseURL + '/chat/completions');
    assert.equal(headers.Authorization, 'Bearer ' + pair.pilots[id].apiKey);
    calls.push([id, messages[1].content.split('\n')[0]]);
    return Response.json({
      choices: [{ message: { content: id ? 'bad' : JSON.stringify({ choice: 1 }) } }],
      usage: { total_tokens: 10 },
    });
  });
  const events = await Array.fromAsync(run(pair, new AbortController().signal));
  assert.deepEqual(
    events.map((event) => event.match),
    [1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  );
  assert.deepEqual(
    events.filter((e) => e.type === 'start').map((e) => e.order),
    [
      [0, 1],
      [1, 0],
    ],
  );
  assert.deepEqual(calls.slice(0, 4), [
    [0, 'Turn 1/100'],
    [1, 'Turn 1/100'],
    [0, 'Turn 2/100'],
    [1, 'Turn 2/100'],
  ]);
  assert.deepEqual(calls[6], [1, 'Turn 1/100']);
  const results = events.filter((e) => e.state?.result).map((e) => e.state.result);
  assert.deepEqual(results, [
    { winner: 0, reason: 'forfeit' },
    { winner: 1, reason: 'forfeit' },
  ]);
  assert.deepEqual(
    events.at(-1).stats.map((s) => [s.calls, s.wins, s.failures, s.tokens, s.callsWithUsage]),
    [
      [6, 2, 0, 60, 6],
      [6, 0, 6, 60, 6],
    ],
  );
  assert.equal(events.find((e) => e.type === 'score').stats[0].wins, 1);
  assert.equal(events.at(-1).stats[1].invalid, 6);
});

test('enemy kills and base destruction follow the pilot assigned to blue in each match', async () => {
  const choose = async (_, state, side) => {
    const action = side ? idle : scriptedAction('attack', state, side);
    return { action, error: null, ms: 1, tokens: null };
  };
  const events = await Array.fromAsync(run(pair, new AbortController().signal, choose));
  const scores = events.filter((e) => e.type === 'score');
  assert.deepEqual(
    scores.map(({ stats }) => stats.map((s) => [s.wins, s.kills, s.bases])),
    [
      [
        [1, 1, 1],
        [0, 0, 0],
      ],
      [
        [1, 1, 1],
        [1, 1, 1],
      ],
    ],
  );
});

test('destroying your own base awards the rival a win but no base destruction on either assignment', async () => {
  const choose = async (_, state, side) => {
    const action = side
      ? idle
      : [
          { move: '.', aim: 'E', fire: true },
          { move: 'E', aim: 'E', fire: true },
          { move: 'E', aim: 'S', fire: true },
        ][state.turn];
    return { action, error: null, ms: 1, tokens: null };
  };
  const events = await Array.fromAsync(run(pair, new AbortController().signal, choose));
  assert.deepEqual(
    events.filter((e) => e.type === 'score').map(({ stats }) => stats.map((s) => [s.wins, s.bases])),
    [
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 0],
        [1, 0],
      ],
    ],
  );
});

test('each pilot receives only its own previous decision, isolated from replays and reset each match', async () => {
  const choose = async (_, { turn }, side, signal, previous) => {
    const error = side ? 'Timed out' : null;
    const aim = side ? 'S' : 'N';
    if (turn === 0) {
      assert.equal(previous, undefined);
    } else {
      assert.equal(previous.error, error);
      assert.equal(previous.action.aim, aim);
      previous.action.aim = 'W';
    }
    return { action: { ...idle, aim }, error, ms: 1, tokens: null };
  };
  const events = await Array.fromAsync(run(pair, new AbortController().signal, choose));
  for (const event of events.filter((e) => e.type === 'turn')) {
    assert.deepEqual(
      event.decisions.map((d) => d.action.aim),
      ['N', 'S'],
    );
  }
  assert.equal(events.at(-1).stats[0].callsWithUsage, 0);
});

test('success resets failure streak and a simultaneous forfeit is a draw', async () => {
  const choose = async (_, state) => ({
    action: idle,
    error: state.turn === 2 ? null : 'Timed out',
    ms: 20,
    tokens: null,
  });
  const events = await Array.fromAsync(run({ ...pair, count: 1 }, new AbortController().signal, choose));
  assert.equal(events.at(-2).state.turn, 6);
  assert.deepEqual(events.at(-2).state.result, { winner: null, reason: 'forfeit' });
  assert.equal(events.at(-1).stats[0].draws, 1);
});

test('aborting the match prevents further pilot requests', async () => {
  const controller = new AbortController();
  const iterator = run(pair, controller.signal, () => assert.fail('unexpected decision'));
  await iterator.next();
  controller.abort();
  await assert.rejects(iterator.next(), { name: 'AbortError' });
});

test('configuration requires a bounded count and keeps keys off remote HTTP connections', () => {
  validate(pair);
  for (const count of [0, 101, 1.5, '2']) assert.throws(() => validate({ ...pair, count }));
  assert.throws(() => validate({ ...pair, pilots: [pair.pilots[0]] }));
  const local = structuredClone(pair);
  local.pilots[0].baseURL = 'http://127.0.0.1:8000/v1';
  validate(local);
  local.pilots[0].baseURL = 'http://remote.test/v1';
  assert.throws(() => validate(local), /HTTPS/);
});

test('only supported strategies are accepted for scripts and models', () => {
  for (const pilot of [{ script: 'attack' }, pair.pilots[0]]) {
    const config = (strategy) => ({ ...pair, pilots: [{ ...pilot, strategy }, pair.pilots[1]] });
    validate(config('attack'));
    validate(config('defense'));
    assert.throws(() => validate(config(['attack'])), /strategy/);
    assert.throws(() => validate(config('unknown')), /strategy/);
  }
});
