import { benchmark } from './benchmark.js';
import { readEnvFile } from './presets.js';

const controller = new AbortController();
// A second Ctrl+C falls through to the default and ends the process at once.
process.once('SIGINT', () => controller.abort());
try {
  process.exitCode = await benchmark(process.argv.slice(2), {
    shell: process.env,
    file: readEnvFile(),
    signal: controller.signal,
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
