import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { request } from 'node:http';
import { test } from 'node:test';
import { createArena } from '../arena.js';

const preset = { model: 'server-model', baseURL: 'https://kept.test/v1', apiKey: 'sk-kept', noThinking: false };

async function arena(t) {
  const server = createArena({ presets: [preset, null] });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = server.address();
  const host = '127.0.0.1:' + port;
  // node:http, unlike fetch, lets a test forge Host and Origin.
  const send = (path, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method, headers: { host, ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(body);
    });
  const headers = { origin: 'http://' + host, 'content-type': 'application/json' };
  const run = (body, overrides) =>
    send('/api/run', {
      method: 'POST',
      headers: { ...headers, ...overrides },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { port, send, run };
}

test('requests from another host, origin or content type are refused', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  const { port, send, run } = await arena(t);
  const body = { pilots: [{ preset: 0 }, { script: 'guard' }], count: 1 };
  assert.equal((await send('/', { headers: { host: 'evil.test' } })).status, 403);
  assert.equal((await send('/api/pilots', { headers: { host: '127.0.0.1:' + (port + 1) } })).status, 403);
  assert.equal((await send('/', { headers: { host: 'localhost:' + port } })).status, 200);
  assert.equal((await run(body, { origin: 'http://evil.test' })).status, 403);
  assert.equal((await run(body, { origin: '' })).status, 403);
  assert.equal((await run(body, { 'content-type': 'text/plain' })).status, 403);
  assert.equal(mock.mock.callCount(), 0);
});

test('every page module is served and nothing else is', async (t) => {
  const { send } = await arena(t);
  const modules = readdirSync(new URL('../public', import.meta.url)).filter((name) => name.endsWith('.js'));
  for (const name of [...modules, 'rules.js', 'engine.js', 'report.js']) {
    const response = await send('/' + name);
    assert.equal(response.status, 200, name);
    assert.match(response.headers['content-type'], /^text\/javascript/);
  }
  for (const path of ['/.env', '/server.js', '/presets.js', '/../.env', '/public/app.js'])
    assert.equal((await send(path)).status, 404, path);
});

test('the pilot list never includes an endpoint or key', async (t) => {
  const { send } = await arena(t);
  const { text } = await send('/api/pilots');
  assert.deepEqual(JSON.parse(text), [{ preset: 0, model: 'server-model', noThinking: false }, null]);
});

test('bad configurations are refused before any model call', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  const { run } = await arena(t);
  const scripts = [{ script: 'attack' }, { script: 'random' }];
  for (const [body, status, message] of [
    ['{', 400, /Invalid pilot configuration/],
    [{ pilots: [{ preset: 1 }, scripts[1]], count: 1 }, 400, /Unknown server pilot/],
    [{ pilots: [{ preset: '0' }, scripts[1]], count: 1 }, 400, /Unknown server pilot/],
    [{ pilots: scripts, count: 101 }, 400, /Choose 1 to 100/],
    [{ pilots: scripts, count: 1, padding: 'x'.repeat(20_000) }, 413, /too large/],
  ]) {
    const response = await run(body);
    assert.equal(response.status, status);
    assert.match(response.text, message);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('a server key only reaches its own endpoint, whatever the browser sends', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers, body }) => {
    calls.push([url, headers.Authorization, JSON.parse(body)]);
    return new Response(null, { status: 401 });
  });
  const { run } = await arena(t);
  const forged = { preset: 0, model: 'other', baseURL: 'https://evil.test/v1', apiKey: 'x', temperature: 1 };
  const response = await run({ pilots: [forged, { script: 'guard' }], count: 1 });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  const [url, authorization, body] = calls[0];
  assert.equal(url, 'https://kept.test/v1/chat/completions');
  assert.equal(authorization, 'Bearer sk-kept');
  assert.deepEqual([body.model, body.temperature], ['server-model', 1]);
  const events = response.text.trim().split('\n').map(JSON.parse);
  assert.equal(events.at(-1).type, 'abort');
  assert.doesNotMatch(response.text, /sk-kept|kept\.test/);
});
