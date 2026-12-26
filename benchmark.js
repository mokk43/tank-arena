import { open } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { run, validate } from './matches.js';
import { loadPresets } from './presets.js';
import { SCORE_COLUMNS, pilotLabel, scoreRows } from './report.js';
import { LOCAL_PILOTS, PROTOCOL_VERSION, TURN_LIMIT } from './rules.js';

const KINDS = [...LOCAL_PILOTS.map((p) => p.name.toLowerCase()), 'server'];
export const USAGE = `Usage: npm run bench -- [options]

  --count <n>          Matches to run, 1 to 100. Default 10.
  --pilot1 <kind>      ${KINDS.join(', ')}. Default ${KINDS[0]}.
  --pilot2 <kind>      Default ${KINDS[1]}.
  --strategy1 <name>   attack or defense. Also --strategy2.
  --temperature1 <t>   0 to 2, server models only. Also --temperature2.
  --out <file>         Save each finished match as a JSON line. Never overwrites a file.

"server" uses the model set in your shell or .env for that slot. It can cost money.`;

const options = Object.fromEntries(
  ['count', 'out', 'pilot1', 'pilot2', 'strategy1', 'strategy2', 'temperature1', 'temperature2'].map((name) => [
    name,
    { type: 'string' },
  ]),
);

function pilotFrom(values, id, preset) {
  const kind = values['pilot' + id] ?? KINDS[id - 1];
  const strategy = values['strategy' + id];
  const entered = values['temperature' + id];
  if (kind === 'server') {
    if (!preset) throw Error(`No server model for pilot ${id}. Set PILOT_${id}_MODEL and PILOT_${id}_URL.`);
    const temperature = entered === undefined ? undefined : Number(entered.trim() || NaN);
    return { ...preset, strategy, temperature };
  }
  const local = LOCAL_PILOTS.find((p) => p.name.toLowerCase() === kind);
  if (!local) throw Error(`Unknown pilot "${kind}". Choose ${KINDS.join(', ')}.`);
  if (entered !== undefined) throw Error('Temperature applies to server models only.');
  return { script: local.id, strategy };
}

function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => String(row[i]).length)));
  return rows
    .map((row) => row.map((v, i) => String(v)[i ? 'padStart' : 'padEnd'](widths[i])).join('  '))
    .join('\n');
}

function outcome({ order, frames }) {
  const { turn, result } = frames.at(-1).state;
  const verdict =
    result.winner !== null
      ? `Pilot ${order[result.winner] + 1} wins`
      : result.reason === 'no contest'
        ? 'No contest'
        : 'Draw';
  return `${verdict} (${result.reason}, turn ${turn})`;
}

// Resolves to the process exit code. Configuration errors throw before any request.
export async function benchmark(args, { shell, file = {}, signal, print = console.log }) {
  const { values } = parseArgs({ args, options: { ...options, help: { type: 'boolean' } } });
  if (values.help) {
    print(USAGE);
    return 0;
  }
  const presets = loadPresets(shell, file);
  const pilots = [1, 2].map((id, slot) => pilotFrom(values, id, presets[slot]));
  const count = Number(values.count ?? 10);
  validate({ pilots, count });

  const out = values.out === undefined ? null : await open(values.out, 'wx');
  const save = (record) => out?.appendFile(JSON.stringify(record) + '\n');
  let record, stats, refusal;
  let completed = 0;
  try {
    await save({ type: 'run', protocol: PROTOCOL_VERSION, count, pilots: pilots.map(pilotLabel) });
    const calls = pilots.filter((p) => !p.script).length * TURN_LIMIT * count;
    print(calls ? `Up to ${calls} model calls. Press Ctrl+C to stop.` : 'Scripted · No API calls');
    for await (const event of run({ pilots, count }, signal)) {
      if (event.type === 'start') {
        const { type, state, ...details } = event;
        record = { type: 'match', ...details, frames: [{ state }] };
      } else if (event.type === 'turn') {
        record.frames.push({ state: event.state, decisions: event.decisions });
      } else if (event.type === 'score') {
        ({ stats, match: completed } = event);
        await save(record);
        print(`Match ${completed}/${count}: ${outcome(record)}`);
        // Scripted matches never wait on I/O, so give Ctrl+C a chance to arrive.
        await setImmediate();
      } else refusal = event;
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    if (completed) {
      await save({ type: 'summary', completed, scores: stats });
      print('\n' + table([SCORE_COLUMNS, ...scoreRows(pilots, stats, completed)]));
      if (stats[0].noContests) print(`No contest: ${stats[0].noContests} of ${completed} matches.`);
    }
    await out?.close();
  }
  if (refusal) {
    print(`Pilot ${refusal.pilot + 1} endpoint returned ${refusal.error}. Run stopped.`);
    return 1;
  }
  if (signal.aborted) {
    print(`Stopped after ${completed} of ${count} matches.`);
    return 130;
  }
  return 0;
}
