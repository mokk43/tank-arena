import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPresets } from '../presets.js';

const defaults = {
  OPENAI_MODEL: 'default',
  OPENAI_BASE_URL: 'https://default.test/v1',
  OPENAI_NO_THINKING: '1',
};

test('shell overrides replace a whole file preset without mixing provider keys', () => {
  const file = {
    ...defaults,
    OPENAI_API_KEY: 'file-only',
    PILOT_2_MODEL: 'local',
    PILOT_2_URL: 'http://localhost/v1',
  };
  const [first, second] = loadPresets({}, file);
  assert.equal(first.apiKey, 'file-only');
  assert.equal(first.noThinking, true);
  assert.equal(second.model, 'local');
  const [override, unchanged] = loadPresets({ ...defaults, OPENAI_BASE_URL: 'https://other.test/v1' }, file);
  assert.equal(override.apiKey, undefined);
  assert.deepEqual(unchanged, second);
  assert.equal(loadPresets({ PILOT_2_MODEL: 'incomplete' }, file)[1], null);
});

test('a model and URL are both required to advertise a server pilot', () => {
  for (const env of [
    { OPENAI_MODEL: 'missing-url' },
    { PILOT_1_MODEL: 'missing-url', PILOT_2_MODEL: 'missing-url' },
    { PILOT_1_URL: 'http://localhost/v1', PILOT_2_MODEL: 'blank-url', PILOT_2_URL: '  ' },
    { ...defaults, PILOT_1_MODEL: 'incomplete-override' },
    { ...defaults, PILOT_1_URL: 'https://other.test/v1' },
  ])
    assert.deepEqual(loadPresets(env), [null, null]);
});

test('each slot uses exactly one provider and retains its position', () => {
  const second = { PILOT_2_MODEL: 'local', PILOT_2_URL: 'http://localhost/v1' };
  const [first, local] = loadPresets({ ...defaults, ...second });
  assert.equal(first.model, 'default');
  assert.equal(first.noThinking, true);
  assert.equal(local.model, 'local');
  assert.equal(local.noThinking, false);
  assert.deepEqual(loadPresets(second), [null, local]);
  const [explicit] = loadPresets({
    ...defaults,
    OPENAI_API_KEY: 'unused',
    PILOT_1_MODEL: 'other',
    PILOT_1_URL: 'https://other.test/v1',
  });
  assert.deepEqual(explicit, {
    model: 'other',
    baseURL: 'https://other.test/v1',
    noThinking: false,
    apiKey: undefined,
  });
});
