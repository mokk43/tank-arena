import { initialState, same, step, validateGrid } from './engine.js';
import { decide } from './pilots.js';
import { FAILURE_LIMIT, MAX_BATCH_SIZE, SCRIPTED_PILOTS, STRATEGIES } from './rules.js';

export function validate({ pilots, count, grid }) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH_SIZE)
    throw Error(`Choose 1 to ${MAX_BATCH_SIZE} matches.`);
  if (grid !== undefined) validateGrid(grid);
  if (!Array.isArray(pilots) || pilots.length !== 2) throw Error('Choose two pilots.');
  for (const pilot of pilots) {
    if (pilot.strategy !== undefined && !Object.keys(STRATEGIES).includes(pilot.strategy))
      throw Error('Unknown pilot strategy.');
    if (SCRIPTED_PILOTS.some(({ id }) => pilot.script === id)) continue;
    if (pilot.script || typeof pilot.model !== 'string' || !pilot.model.trim())
      throw Error('Enter a model name for each endpoint.');
    const url = new URL(pilot.baseURL);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw Error('Enter an HTTP(S) API base URL without credentials, query or fragment.');
    if (
      pilot.apiKey &&
      url.protocol !== 'https:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      throw Error('Use HTTPS when sending a key to a remote endpoint.');
  }
}

function newStats() {
  return {
    wins: 0,
    draws: 0,
    kills: 0,
    bases: 0,
    failures: 0,
    invalid: 0,
    calls: 0,
    ms: 0,
    tokens: 0,
    callsWithUsage: 0,
  };
}

// The arena always indexes by side. Only the cumulative statistics index by pilot.
export async function* run({ pilots, count, grid }, signal, choose = decide) {
  const stats = pilots.map(newStats);
  for (let match = 1; match <= count; match++) {
    const order = match % 2 ? [0, 1] : [1, 0];
    const streak = [0, 0];
    let previousDecisions = [];
    const trails = [[], []];
    let state = initialState(grid);
    yield { type: 'start', match, order, state };
    while (!state.result) {
      signal.throwIfAborted();
      const decisions = await Promise.all(
        order.map((id, side) =>
          choose(pilots[id], state, side, signal, previousDecisions[side], trails[side]),
        ),
      );
      signal.throwIfAborted();
      decisions.forEach(({ error, ms, tokens }, side) => {
        const stat = stats[order[side]];
        streak[side] = error ? streak[side] + 1 : 0;
        stat.calls++;
        stat.ms += ms;
        if (error) stat.failures++;
        if (error === 'Invalid action') stat.invalid++;
        if (tokens != null) {
          stat.tokens += tokens;
          stat.callsWithUsage++;
        }
      });
      const forfeits = streak.map((n) => n >= FAILURE_LIMIT);
      if (forfeits.some(Boolean)) {
        const winner = forfeits.every(Boolean) ? null : forfeits.indexOf(false);
        state = { ...state, turn: state.turn + 1, result: { winner, reason: 'forfeit' }, events: [] };
      } else {
        const before = state.tanks;
        state = step(
          state,
          decisions.map((d) => d.action),
        );
        before.forEach(({ x, y, lives }, side) => {
          const after = state.tanks[side];
          const trail = trails[side];
          if (after.lives < lives) {
            trail.length = 0;
            return;
          }
          const blocked = decisions[side].action.move !== '.' && same(before[side], after);
          trail.push({ x, y, blocked });
          if (trail.length > 4) trail.shift();
        });
      }
      previousDecisions = decisions.map(({ action, error }) => ({ action: { ...action }, error }));
      yield { type: 'turn', match, state, decisions };
    }
    order.forEach((id, side) => {
      const stat = stats[id];
      if (state.result.winner === side) stat.wins++;
      if (state.result.winner === null) stat.draws++;
      stat.kills += state.kills[side];
      if (state.bases[1 - side].destroyedBy === side) stat.bases++;
    });
    yield { type: 'score', match, stats: structuredClone(stats) };
  }
}
