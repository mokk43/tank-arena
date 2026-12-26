import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pilotLabel, summarize, winInterval } from '../report.js';

const rounded = (range) => range.map((v) => Math.round(v * 1000) / 1000);
const model = { model: 'm', baseURL: 'http://127.0.0.1:1/v1', apiKey: 'secret', noThinking: false };

test('the win rate interval is a 95% Wilson score interval within 0 and 1', () => {
  assert.deepEqual(rounded(winInterval(5, 10)), [0.237, 0.763]);
  assert.deepEqual(rounded(winInterval(0, 10)), [0, 0.278]);
  assert.deepEqual(rounded(winInterval(10, 10)), [0.722, 1]);
  assert.deepEqual(rounded(winInterval(1, 1)), [0.207, 1]);
});

test('rates and cover are per decided match', () => {
  const stats = { wins: 3, noContests: 2, cover: 12 };
  const summary = summarize(stats, 8, [model, { script: 'attack' }]);
  assert.equal(summary.winRate, 0.5);
  assert.equal(summary.cover, 2);
  assert.deepEqual(summary.interval, winInterval(3, 6));
  assert.deepEqual(summarize({ wins: 0, noContests: 2, cover: 0 }, 2, [model, model]), {
    winRate: null,
    interval: null,
    cover: null,
  });
});

test('a scripted pairing repeats its games, so it gets no interval', () => {
  const stats = { wins: 1, noContests: 0, cover: 0 };
  assert.equal(summarize(stats, 2, [{ script: 'attack' }, { script: 'guard' }]).interval, null);
  assert.notEqual(summarize(stats, 2, [{ script: 'attack' }, { script: 'random' }]).interval, null);
});

test('saved pilot labels never carry an endpoint or key', () => {
  const saved = JSON.stringify([model, { ...model, temperature: 0 }].map(pilotLabel));
  assert.doesNotMatch(saved, /secret|127\.0\.0\.1/);
  assert.match(saved, /provider default.*"temperature":0/);
  assert.deepEqual(pilotLabel({ script: 'random', strategy: 'attack' }), {
    script: 'random',
    strategy: 'attack',
  });
});
