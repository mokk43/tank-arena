import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { loadPresets } from './presets.js';
import { run, validate } from './matches.js';

const port = Number(process.env.PORT ?? 4180);
const origin = 'http://127.0.0.1:' + port;
const envFile = new URL('./.env', import.meta.url);
const presets = loadPresets(process.env, existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {});
const files = new Map([
  ['/', ['public/index.html', 'text/html']],
  ['/style.css', ['public/style.css', 'text/css']],
  ['/app.js', ['public/app.js', 'text/javascript']],
  ['/art.js', ['public/art.js', 'text/javascript']],
  ['/editor.js', ['public/editor.js', 'text/javascript']],
  ['/settings.js', ['public/settings.js', 'text/javascript']],
  ['/runs.js', ['public/runs.js', 'text/javascript']],
  ['/rules.js', ['rules.js', 'text/javascript']],
  ['/engine.js', ['engine.js', 'text/javascript']],
]);

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const fail = (code, message) => res.writeHead(code, { 'Content-Type': 'text/plain' }).end(message);
  const host = 'http://' + req.headers.host;
  if (![origin, 'http://localhost:' + port].includes(host)) return fail(403, 'Invalid host.');
  if (req.method === 'GET' && req.url === '/api/pilots') {
    const available = presets.map((p, preset) => p && { preset, model: p.model, noThinking: p.noThinking });
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(available));
  }
  if (req.method === 'GET' && files.has(req.url)) {
    const [file, type] = files.get(req.url);
    try {
      const data = await readFile(new URL(file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(data);
    } catch {
      fail(500, 'Failed to load application file.');
    }
    return;
  }
  if (req.method !== 'POST' || req.url !== '/api/run') return fail(404, 'Not found.');
  if (req.headers.origin !== host || req.headers['content-type'] !== 'application/json')
    return fail(403, 'Use the local arena page.');
  let config;
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16384) return fail(413, 'Pilot configuration too large.');
    }
    config = JSON.parse(body);
    // A saved key must only ever travel to its original server.
    config.pilots = config.pilots.map((p) => {
      if (!Object.hasOwn(p, 'preset')) return p;
      if (!Number.isInteger(p.preset) || !presets[p.preset]) throw Error('Unknown server pilot.');
      return { ...presets[p.preset], strategy: p.strategy, temperature: p.temperature };
    });
    validate(config);
  } catch (error) {
    return fail(
      400,
      error instanceof SyntaxError || error instanceof TypeError
        ? 'Invalid pilot configuration.'
        : error.message,
    );
  }

  const controller = new AbortController();
  res.on('close', () => controller.abort());
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  try {
    for await (const event of run(config, controller.signal)) res.write(JSON.stringify(event) + '\n');
    res.end();
  } catch {
    res.destroy();
  }
}).listen(port, '127.0.0.1', () => console.log('Tank Arena listening on ' + origin));
