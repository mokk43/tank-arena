import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, step } from '../engine.js';
import { choicesFor } from '../choices.js';
import { decide } from '../pilots.js';
import { SCRIPTED_PILOTS, TURN_LIMIT } from '../rules.js';

const config = { model: 'test-model', baseURL: 'https://fake.test/v1/', apiKey: 'test-token' };
const selection = JSON.stringify({ choice: 2 });
const skip = { move: '.', aim: 'N', fire: false };
const completion = (content) =>
  Response.json({
    choices: [{ message: { content } }],
    usage: { total_tokens: 321 },
  });

test('sends full observation from the assigned side and returns action with usage', async (t) => {
  const state = initialState();
  state.shells.push(
    { x: 5, y: 4, dir: 'W', owner: 0 },
    { x: 1, y: 3, dir: 'N', owner: 0 },
    { x: 1, y: 3, dir: 'S', owner: 1 },
  );
  const snapshot = structuredClone(state);
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(selection));
  const result = await decide(config, state, 1);
  assert.equal(result.error, null);
  assert.equal(result.choice, 2);
  assert.deepEqual(result.action, choicesFor(state, 1)[1].action);
  assert.equal(result.tokens, 321);
  assert.ok(result.ms >= 0);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'https://fake.test/v1/chat/completions');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, 'Bearer test-token');
  assert.equal(options.redirect, 'error');
  const { model, messages } = JSON.parse(options.body);
  assert.equal(model, config.model);
  const rules = messages[0].content;
  assert.match(rules, /16x16 grid/);
  assert.match(rules, /Defend your base.*lose the match.*own shot/);
  assert.match(rules, /Invalid choices.*skip your action.*3 consecutive failures.*before that turn resolves/);
  assert.match(rules, /request error or timeout among them makes it no contest/);
  assert.match(rules, /Both pilots forfeiting together is a draw/);
  assert.match(rules, /pass through water and each other/);
  assert.match(rules, /starting square or the nearest free square/);
  const prompt = messages[1].content;
  assert.match(prompt, /You: tank \(9,1\) facing S, 3 lives, base \(7,0\)/);
  assert.match(prompt, /Enemy: tank \(6,14\) facing N, 3 lives, base \(8,15\)/);
  assert.ok(prompt.includes('terrain permits moves [E,S,.]'));
  assert.ok(prompt.includes('Shells: (5,4) W enemy, (1,3) N enemy, (1,3) S yours'));
  assert.doesNotMatch(prompt, /Your last action/);
  assert.match(prompt, /Options for this turn:/);
  result.options.forEach((option, i) => assert.ok(prompt.includes(i + 1 + '. ' + option)));
  function grid(prompt) {
    const [header, ...rows] = prompt.split('\nOptions for this turn:')[0].split('\n').slice(-17);
    assert.equal(header, ' y\\x  0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15');
    return rows.map((line, y) => {
      const [label, ...cells] = line.trim().split(/\s+/);
      assert.equal(label, String(y));
      assert.equal(cells.length, 16);
      return cells.join('');
    });
  }
  const orange = grid(prompt);
  const expected = state.grid.map((row) => [...row]);
  expected[0][7] = 'H';
  expected[1][9] = 'Y';
  expected[3][1] = '+';
  expected[4][5] = '*';
  expected[14][6] = 'T';
  expected[15][8] = 'B';
  assert.deepEqual(orange, expected.map((row) => row.join('')));

  await decide(config, state, 0);
  const blue = grid(JSON.parse(mock.mock.calls[1].arguments[1].body).messages[1].content);
  assert.equal(blue[0][7], 'B');
  assert.equal(blue[1][9], 'T');
  assert.equal(blue[14][6], 'Y');
  assert.equal(blue[15][8], 'H');
  assert.deepEqual(state, snapshot);
});

test('both model menus respect steel added in front of the starting tanks', async (t) => {
  const { grid } = initialState();
  grid[13] = grid[13].slice(0, 6) + 'X' + grid[13].slice(7);
  grid[2] = grid[2].slice(0, 9) + 'X' + grid[2].slice(10);
  const state = initialState(grid);
  const mock = t.mock.method(globalThis, 'fetch', async () => completion('{"choice":1}'));
  for (const [side, blocked, allowed] of [[0, 'N', 'W'], [1, 'S', 'E']]) {
    const decision = await decide(config, state, side);
    const prompt = JSON.parse(mock.mock.calls[side].arguments[1].body).messages[1].content;
    assert.ok(prompt.includes(`terrain permits moves [${allowed},.]`));
    assert.ok(decision.options.some((text) => text.startsWith('Move ' + allowed)));
    assert.ok(!decision.options.some((text) => text.startsWith('Move ' + blocked)));
  }
});

test('a pilot sees its prior action, blocked movement and skipped decisions', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(selection));
  const previous = { move: 'E', aim: 'N', fire: false };
  const state = step(initialState(), [previous, skip]);
  await decide(config, state, 0, undefined, { action: previous });
  const prompt = () => JSON.parse(mock.mock.calls.at(-1).arguments[1].body).messages[1].content;
  assert.ok(prompt().includes('Your last action: ' + JSON.stringify(previous)));
  assert.match(prompt(), /Last turn: Blue move blocked/);
  await decide(config, state, 1, undefined, { action: skip, error: 'Invalid action' });
  assert.ok(prompt().includes('Your last action: skipped (Invalid action)'));
  assert.ok(!prompt().includes(JSON.stringify(previous)));
});

test('invalid model output skips the turn, retaining reported token usage', async (t) => {
  const replies = [
    'I move west',
    'null',
    '{}',
    undefined,
    ...[0, -1, 1.5, 9, '2', [], null, true].map((choice) => JSON.stringify({ choice })),
    '{"choice":1,"extra":true}',
    '{"move":"N","aim":"N","fire":true}',
  ];
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(replies.shift()));
  const count = replies.length;
  for (let i = 0; i < count; i++) {
    const result = await decide(config, initialState(), 0);
    assert.deepEqual(result.action, skip);
    assert.equal(result.error, 'Invalid action');
    assert.equal(result.tokens, 321);
  }
  assert.equal(mock.mock.callCount(), count);
});

test('requests reasoning_effort none only when explicitly enabled', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(selection));
  for (const noThinking of [undefined, false, true]) {
    await decide({ ...config, noThinking }, initialState(), 0);
    const { body } = mock.mock.calls.at(-1).arguments[1];
    assert.equal(JSON.parse(body).reasoning_effort, noThinking ? 'none' : undefined);
    await decide(
      { ...config, baseURL: 'https://example.maas.aliyuncs.com/v1', noThinking },
      initialState(),
      0,
    );
    const payload = JSON.parse(mock.mock.calls.at(-1).arguments[1].body);
    assert.equal(payload.enable_thinking, noThinking ? false : undefined);
    assert.equal(payload.reasoning_effort, undefined);
  }
});

test('sends a temperature only when the pilot sets one', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(selection));
  for (const temperature of [undefined, 0, 1.5]) {
    await decide({ ...config, temperature }, initialState(), 0);
    const payload = JSON.parse(mock.mock.calls.at(-1).arguments[1].body);
    assert.equal(payload.temperature, temperature);
    assert.equal(Object.hasOwn(payload, 'temperature'), temperature !== undefined);
  }
});

test('unauthenticated endpoint can omit usage', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: selection } }] }),
  );
  const result = await decide({ ...config, apiKey: '' }, initialState(), 0);
  assert.equal(mock.mock.calls[0].arguments[1].headers.Authorization, undefined);
  assert.deepEqual(result.action, choicesFor(initialState(), 0)[1].action);
  assert.equal(result.tokens, null);
});

test('provider failures skip without retrying or leaking response text', async (t) => {
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('sensitive provider data', { status: 429 }),
  );
  const result = await decide(config, initialState(), 0);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(result.error, 'HTTP 429');
  assert.deepEqual(result.action, skip);
  assert.equal(result.tokens, null);
});

test('deadline and caller cancellation both interrupt the provider request', async (t) => {
  const timer = t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  t.mock.method(globalThis, 'fetch', async (_, options) => options.signal.throwIfAborted());
  const result = await decide(config, initialState(), 0);
  assert.equal(timer.mock.calls[0].arguments[0], 30_000);
  assert.equal(result.error, 'Timed out');
  assert.deepEqual(result.action, skip);
  timer.mock.restore();
  const cancelled = await decide(config, initialState(), 0, AbortSignal.abort());
  assert.equal(cancelled.error, 'Cancelled');
});

test('scripted duel works offline with both side assignments', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  const ids = SCRIPTED_PILOTS.map((pilot) => pilot.id);
  for (const pilots of [ids, ids.toReversed()]) {
    let state = initialState();
    while (!state.result && state.turn < TURN_LIMIT) {
      const decisions = await Promise.all(pilots.map((script, i) => decide({ script }, state, i)));
      state = step(
        state,
        decisions.map((d) => d.action),
      );
    }
    assert.ok(state.kills.some(Boolean));
    assert.notEqual(state.result.winner, null);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('defense gives either model home distances, a chance to hold and a shot at an attacker', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(selection));
  for (const side of [0, 1]) {
    const state = initialState();
    state.grid.fill('.'.repeat(state.grid.length));
    const me = state.tanks[side];
    Object.assign(state.tanks[1 - side], { x: me.x, y: me.y + (side ? 2 : -2) });
    const result = await decide({ ...config, strategy: 'defense' }, state, side);
    const { messages } = JSON.parse(mock.mock.calls.at(-1).arguments[1].body);
    assert.match(messages[0].content, /Guard your home base.*enemy tank/);
    assert.doesNotMatch(messages[0].content, /Advance to a lane/);
    assert.ok(result.options.some((o) => /^Hold .*home base at range 3.*no shot/.test(o)));
    assert.ok(result.options.some((o) => /^Hold .*enemy tank.*enemy loses a life/.test(o)));
    assert.deepEqual(result.action, choicesFor(state, side, [], 'defense')[1].action);
  }
});

test('attack models can clear cover and finish the enemy base from either side', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => completion('{"choice":1}'));
  for (const side of [0, 1]) {
    const state = initialState();
    state.grid.fill('.'.repeat(state.grid.length));
    const { x, y } = state.bases[1 - side];
    const dy = side ? -1 : 1;
    Object.assign(state.tanks[side], { x, y: y + 2 * dy });
    Object.assign(state.tanks[1 - side], { x: x + 2, y: y + 2 * dy });
    const row = y + dy;
    state.grid[row] = state.grid[row].slice(0, x) + '#' + state.grid[row].slice(x + 1);
    const result = await decide({ ...config, strategy: 'attack' }, state, side);
    const { messages } = JSON.parse(mock.mock.calls.at(-1).arguments[1].body);
    assert.match(messages[0].content, /Prioritize destroying the enemy base/);
    assert.doesNotMatch(messages[0].content, /or intercept the enemy tank/);
    assert.match(result.options[0], /brick.*blocking the enemy base lane/);
    const idle = { move: '.', aim: 'N', fire: false };
    const next = step(state, side ? [idle, result.action] : [result.action, idle]);
    const menu = choicesFor(next, side, [], 'attack');
    assert.ok(menu.some((c) => c.description.includes('enemy base falls')));
  }
});
