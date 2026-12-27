import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, step } from '../engine.js';
import { choicesFor } from '../choices.js';
import { run, validate } from '../matches.js';
import { decide } from '../pilots.js';
import { SCRIPTED_PILOTS, TURN_LIMIT } from '../rules.js';
import { scriptedAction } from '../scripted-pilots.js';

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
    { x: 2, y: 3, dir: 'S', owner: 1 },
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
  assert.match(rules, /pass through water/);
  assert.match(rules, /same tile at the same time or meet head-on between tiles cancel each other/);
  assert.match(rules, /starting square or the nearest free square/);
  const prompt = messages[1].content;
  assert.match(prompt, /You: tank \(9,1\) facing S, 3 lives, base \(7,0\)/);
  assert.match(prompt, /Enemy: tank \(6,14\) facing N, 3 lives, base \(8,15\)/);
  assert.ok(prompt.includes('terrain permits moves [E,S,.]'));
  assert.ok(prompt.includes('Shells: (5,4) W enemy, (1,3) N enemy, (2,3) S yours'));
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
  expected[3][2] = '+';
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

test('a code fence or leading think block around a choice is ignored', async (t) => {
  let content;
  t.mock.method(globalThis, 'fetch', async () => completion(content));
  for (content of [
    '```json\n{"choice":2}\n```',
    '```\n{"choice":2}\n```',
    ' ```JSON {"choice":2}``` \n',
    '<think>\nWeigh {"choice":1}.\n</think>\n\n{"choice":2}',
    '<think></think>```json\n{"choice":2}\n```',
  ]) {
    const result = await decide(config, initialState(), 0);
    assert.equal(result.error, null, content);
    assert.equal(result.choice, 2);
  }
  for (content of [
    'Sure:\n```json\n{"choice":2}\n```',
    '```json\n{"choice":2}\n```\nDone.',
    '```json\n{"choice":1}\n```\n```json\n{"choice":2}\n```',
    '<think>never closed {"choice":2}',
    '{"choice":2}<think></think>',
    '<think></think>I choose {"choice":2}',
  ]) {
    assert.equal((await decide(config, initialState(), 0)).error, 'Invalid action', content);
  }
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

test('the menu marks the saving shot without forcing the model to take it', async (t) => {
  const state = initialState();
  state.grid.fill('.'.repeat(state.grid.length));
  Object.assign(state.tanks[0], { x: 7, y: 14 });
  Object.assign(state.tanks[1], { x: 8, y: 13 });
  const shot = { move: '.', aim: 'S', fire: true };
  const trail = [{ x: 8, y: 14 }];
  let choice;
  const mock = t.mock.method(globalThis, 'fetch', async () => completion(JSON.stringify({ choice })));
  for (const strategy of [undefined, 'attack', 'defense']) {
    const menu = choicesFor(state, 0, trail, strategy);
    const choose = () => decide({ ...config, strategy }, state, 0, undefined, undefined, trail);
    choice = menu.findIndex(({ action: a }) => a.move === 'E' && a.fire && a.aim === 'N') + 1;
    const save = await choose();
    const { messages } = JSON.parse(mock.mock.calls.at(-1).arguments[1].body);
    assert.match(messages[1].content, /Home base threatened.*\(8,13\).*fire S.*this turn/);
    assert.match(messages[0].content, /return.*defend.*recent tiles/i);
    assert.match(save.options[choice - 1], /recent tile.*stops the shot/);
    assert.deepEqual(step(state, [save.action, shot]).events, ['Shells collided']);

    choice = menu.findIndex(({ action: a }) => a.move === 'W') + 1;
    const leave = await choose();
    assert.equal(leave.action.move, 'W');
    assert.match(leave.options[choice - 1], /home falls if enemy fires/);
    assert.equal(step(state, [leave.action, shot]).result.winner, 1);
  }
});

test('Iron Crossing warns both sides before cover breaks and retains counterfire in Attack', async (t) => {
  let prompt;
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    prompt = JSON.parse(body).messages[1].content;
    const pick = prompt.match(/^(\d+)\. .*vs hold \+ fire: stops the shot/m);
    return completion(JSON.stringify({ choice: pick ? Number(pick[1]) : 1 }));
  });
  for (const side of [0, 1]) {
    let state = initialState();
    const forward = side ? 'S' : 'N';
    const across = side ? 'W' : 'E';
    const advance = (action) => {
      const enemy = scriptedAction('attack', state, 1 - side, 'attack');
      return step(state, side ? [enemy, action] : [action, enemy]);
    };
    const observe = async () => {
      const before = structuredClone(state);
      const decision = await decide({ ...config, strategy: 'attack' }, state, side);
      assert.deepEqual(state, before);
      return { prompt, ...decision };
    };
    for (let turn = 0; turn < 14; turn++) state = advance(skip);
    assert.match((await observe()).prompt, /Enemy needs 2 moves to reach a firing lane at your base/);
    state = advance(skip);
    const approach = await observe();
    assert.match(approach.prompt, /Home base threatened.*move .*2 bricks/);
    assert.ok(approach.options.some((o) => o.startsWith('Move ' + forward) && o.includes('2 steps to defend')));
    state = advance({ ...skip, move: forward });
    assert.match((await observe()).prompt, /1 brick left/);
    state = advance({ ...skip, move: across });
    const exposed = await observe();
    assert.match(exposed.prompt, /unblocked hit in 2 turns.*Moving .*can hit this turn/);
    assert.match(exposed.options[exposed.choice - 1], /vs hold \+ fire: stops the shot/);
    assert.deepEqual(exposed.action, { move: across, aim: forward, fire: true });
    assert.deepEqual(advance(exposed.action).events, ['Shells collided']);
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

test('the random baseline picks from the model menu and reruns identically', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  for (const side of [0, 1]) {
    for (const strategy of [undefined, 'attack', 'defense']) {
      const state = initialState();
      const menu = choicesFor(state, side, [], strategy);
      const pick = (match, turn = 0) =>
        decide({ script: 'random', strategy }, { ...state, turn }, side, undefined, undefined, [], match);
      const result = await pick(1);
      assert.deepEqual(result.action, menu[result.choice - 1].action);
      assert.deepEqual(result.options, menu.map((c) => c.description));
      assert.equal(result.error, null);
      assert.equal((await pick(1)).choice, result.choice);
      const across = async (vary) => new Set(await Promise.all([...Array(40).keys()].map(vary))).size;
      assert.ok((await across(async (i) => (await pick(i + 1)).choice)) > 2);
      assert.ok((await across(async (i) => JSON.stringify((await pick(1, i)).action))) > 2);
    }
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('a batch against the random baseline passes each match number on', async () => {
  const pilots = [{ script: 'random' }, { script: 'random', strategy: 'defense' }];
  validate({ pilots, count: 3 });
  const play = async () =>
    (await Array.fromAsync(run({ pilots, count: 3 }, new AbortController().signal)))
      .filter((e) => e.type === 'turn')
      .map((e) => [e.match, ...e.decisions.map((d) => d.choice)]);
  const first = await play();
  assert.deepEqual(await play(), first);
  const opening = (match) => first.filter(([m]) => m === match).slice(0, 10).map((turn) => turn.slice(1));
  assert.notDeepEqual(opening(1), opening(3));
});
