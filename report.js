import { LOCAL_PILOTS, RANDOM_PILOT, STRATEGIES } from './rules.js';

export function nameOf(pilot) {
  const name = pilot.script ? LOCAL_PILOTS.find(({ id }) => id === pilot.script).name : pilot.model;
  return pilot.strategy ? name + ' · ' + STRATEGIES[pilot.strategy] : name;
}

// What a saved result may say about a pilot. Endpoint URLs and keys stay out.
export function pilotLabel({ script, model, noThinking, strategy, temperature }) {
  return script
    ? { script, strategy }
    : { model, noThinking, strategy, temperature: temperature ?? 'provider default' };
}

// Two scripts replay the same games, so their matches are not samples.
export function repeats(pilots) {
  return pilots.every(({ script }) => script && script !== RANDOM_PILOT.id);
}

// 95% Wilson score interval, which stays within 0 and 1 for small batches.
export function winInterval(wins, matches) {
  const z = 1.96;
  const rate = wins / matches;
  const scale = 1 + z ** 2 / matches;
  const centre = rate + z ** 2 / (2 * matches);
  const margin = z * Math.sqrt((rate * (1 - rate)) / matches + z ** 2 / (4 * matches ** 2));
  return [Math.max(0, (centre - margin) / scale), Math.min(1, (centre + margin) / scale)];
}

export const SCORE_COLUMNS = [
  'Pilot',
  'Wins',
  'Win rate',
  'Draws',
  'Kills',
  'Bases',
  'Cover broken',
  'Invalid',
  'Failures',
  'Avg latency',
  'Tokens',
];

export function scoreRows(pilots, stats, completed) {
  const percent = (rate) => Math.round(rate * 100);
  return stats.map((s, i) => {
    const { winRate, interval, cover } = summarize(s, completed, pilots);
    const range = interval ? ` (${percent(interval[0])}–${percent(interval[1])})` : '';
    return [
      i + 1 + ' · ' + nameOf(pilots[i]),
      s.wins,
      winRate === null ? '–' : (winRate * 100).toFixed(1) + '%' + range,
      s.draws,
      s.kills,
      s.bases,
      cover === null ? '–' : cover.toFixed(1),
      s.invalid,
      s.failures,
      pilots[i].script ? '–' : Math.round(s.ms / s.calls) + ' ms',
      s.callsWithUsage ? s.tokens.toLocaleString('en-US') : '–',
    ];
  });
}

// Win rate and cover are per decided match. A no contest decides nothing.
export function summarize(stats, completed, pilots) {
  const decided = completed - stats.noContests;
  if (!decided) return { winRate: null, interval: null, cover: null };
  return {
    winRate: stats.wins / decided,
    interval: repeats(pilots) ? null : winInterval(stats.wins, decided),
    cover: stats.cover / decided,
  };
}
