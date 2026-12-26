import { createArena } from './arena.js';
import { loadPresets, readEnvFile } from './presets.js';

const port = Number(process.env.PORT ?? 4180);
const presets = loadPresets(process.env, readEnvFile());

createArena({ presets }).listen(port, '127.0.0.1', () =>
  console.log('Tank Arena listening on http://127.0.0.1:' + port),
);
