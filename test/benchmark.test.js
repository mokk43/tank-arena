import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { benchmark } from '../benchmark.js';

const file = {
  PILOT_1_MODEL: 'paid-model',
  PILOT_1_URL: 'https://paid.test/v1',
  PILOT_1_KEY: 'sk-paid',
};

async function play(t, args, { reply, signal = new AbortController().signal, shell = {} } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    return reply ? reply(url, options) : assert.fail('unexpected request');
  });
  const lines = [];
  const code = await benchmark(args, { shell, file, signal, print: (line) => lines.push(line) });
  return { code, calls, output: lines.join('\n') };
}

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'bench-'));
  t.after(() => rm(directory, { recursive: true }));
  return join(directory, 'run.jsonl');
}

const records = async (path) => (await readFile(path, 'utf8')).trim().split('\n').map(JSON.parse);

test('scripts run by default even when a paid model is configured', async (t) => {
  const path = await scratch(t);
  const { code, calls, output } = await play(t, ['--count', '2', '--out', path]);
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.match(output, /Match 2\/2/);
  assert.match(output, /1 · Vanguard[\s\S]*2 · Sentinel/);
  const [header, first, second, summary] = await records(path);
  assert.deepEqual(header.pilots, [{ script: 'attack' }, { script: 'guard' }]);
  assert.deepEqual([first.order, second.order], [[0, 1], [1, 0]]);
  assert.ok(first.frames.at(-1).state.result);
  assert.equal(summary.completed, 2);
  await assert.rejects(play(t, ['--out', path]), { code: 'EEXIST' });
});

test('server pilots are opt in, and the saved file holds no endpoint or key', async (t) => {
  const path = await scratch(t);
  const reply = async () => Response.json({ choices: [{ message: { content: '{"choice":1}' } }] });
  const args = ['--count', '1', '--pilot1', 'server', '--temperature1', '0', '--out', path];
  const { code, calls } = await play(t, args, { reply });
  assert.equal(code, 0);
  assert.ok(calls.length);
  assert.ok(calls.every((url) => url === 'https://paid.test/v1/chat/completions'));
  const saved = await readFile(path, 'utf8');
  assert.doesNotMatch(saved, /sk-paid|paid\.test/);
  assert.deepEqual((await records(path))[0].pilots[0], {
    model: 'paid-model',
    noThinking: false,
    temperature: 0,
  });
});

test('a refused key stops the run with a failure code', async (t) => {
  const reply = async () => new Response(null, { status: 401 });
  const { code, calls, output } = await play(t, ['--count', '3', '--pilot1', 'server'], { reply });
  assert.equal(code, 1);
  assert.equal(calls.length, 1);
  assert.match(output, /Pilot 1 endpoint returned HTTP 401/);
});

test('cancelling keeps the finished matches', async (t) => {
  const path = await scratch(t);
  const controller = new AbortController();
  let first;
  const reply = async () => {
    const saved = await records(path);
    if (saved.length > 1) controller.abort();
    else first ??= saved.length;
    return Response.json({ choices: [{ message: { content: '{"choice":1}' } }] });
  };
  const args = ['--count', '5', '--pilot1', 'server', '--out', path];
  const { code, output } = await play(t, args, { reply, signal: controller.signal });
  assert.equal(code, 130);
  assert.match(output, /Stopped after 1 of 5 matches/);
  assert.deepEqual(
    (await records(path)).map((r) => r.type),
    ['run', 'match', 'summary'],
  );
});

test('usage mistakes fail before any request', async (t) => {
  for (const [args, message] of [
    [['--pilot1', 'nobody'], /Unknown pilot/],
    [['--pilot2', 'server'], /No server model for pilot 2/],
    [['--temperature1', '1'], /server models only/],
    [['--pilot1', 'server', '--temperature1', ''], /temperature/],
    [['--strategy1', 'hide'], /strategy/],
    [['--count', '101'], /1 to 100/],
    [['--turns', '3'], /Unknown option/],
  ])
    await assert.rejects(play(t, args), message);
});
