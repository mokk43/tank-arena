import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function readEnvFile(path = new URL('./.env', import.meta.url)) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

// Treat the model, endpoint and credentials as a unit. A partial explicit
// configuration must never silently route requests to a different provider.
export function loadPresets(shell, file = {}) {
  return [1, 2].map((id) => {
    const slot = 'PILOT_' + id + '_';
    const override =
      shell[slot + 'MODEL'] ||
      shell[slot + 'URL'] ||
      (id === 1 && (shell.OPENAI_MODEL || shell.OPENAI_BASE_URL));
    const env = override ? shell : file;
    const useOpenAI = id === 1 && !env[slot + 'MODEL'] && !env[slot + 'URL'];
    const prefix = useOpenAI ? 'OPENAI_' : slot;
    const model = env[prefix + 'MODEL']?.trim();
    const baseURL = env[prefix + (useOpenAI ? 'BASE_URL' : 'URL')]?.trim();
    if (!model || !baseURL) return null;
    return {
      model,
      baseURL,
      apiKey: env[prefix + (useOpenAI ? 'API_KEY' : 'KEY')],
      noThinking: env[prefix + 'NO_THINKING'] === '1',
    };
  });
}
