import { initialState, same, step, validateGrid } from './engine.js';
import { decide } from './pilots.js';
import {
  FAILURE_LIMIT,
  INVALID_ACTION,
  LOCAL_PILOTS,
  MAX_BATCH_SIZE,
  PROTOCOL_VERSION,
  STRATEGIES,
} from './rules.js';

// The endpoint refused the key or model, so every later request would fail too.
const REFUSALS = ['HTTP 401', 'HTTP 403', 'HTTP 404'];

export function validate({ pilots, count, grid }) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH_SIZE)
    throw Error(`Choose 1 to ${MAX_BATCH_SIZE} matches.`);
  if (grid !== undefined) validateGrid(grid);
  if (!Array.isArray(pilots) || pilots.length !== 2) throw Error('Choose two pilots.');
  for (const pilot of pilots) {
    if (pilot.strategy !== undefined && !Object.keys(STRATEGIES).includes(pilot.strategy))
      throw Error('Unknown pilot strategy.');
    if (LOCAL_PILOTS.some(({ id }) => pilot.script === id)) continue;
    if (pilot.script || typeof pilot.model !== 'string' || !pilot.model.trim())
      throw Error('Enter a model name for each endpoint.');
    const { temperature } = pilot;
    if (temperature !== undefined && !(Number.isFinite(temperature) && temperature >= 0 && temperature <= 2))
      throw Error('Choose a temperature from 0 to 2.');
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
    noContests: 0,
    kills: 0,
    bases: 0,
    cover: 0,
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
    const streaks = [[], []];
    let previousDecisions = [];
    const trails = [[], []];
    let state = initialState(grid);
    let refusal;
    yield {
      type: 'start',
      match,
      order,
      protocol: PROTOCOL_VERSION,
      startedAt: new Date().toISOString(),
      state,
    };
    while (!state.result) {
      signal.throwIfAborted();
      const decisions = await Promise.all(
        order.map((id, side) =>
          choose(pilots[id], state, side, signal, previousDecisions[side], trails[side], match),
        ),
      );
      signal.throwIfAborted();
      decisions.forEach(({ error, ms, tokens }, side) => {
        const stat = stats[order[side]];
        streaks[side] = error ? [...streaks[side], error] : [];
        stat.calls++;
        stat.ms += ms;
        if (error) stat.failures++;
        if (error === INVALID_ACTION) stat.invalid++;
        if (tokens != null) {
          stat.tokens += tokens;
          stat.callsWithUsage++;
        }
        if (REFUSALS.includes(error)) refusal ??= { pilot: order[side], error };
      });
      const forfeits = streaks.map((errors) => errors.length >= FAILURE_LIMIT);
      if (refusal || forfeits.some(Boolean)) {
        // A forfeit counts only when the model caused every failure behind it.
        const noContest =
          refusal ||
          streaks.some((errors, side) => forfeits[side] && errors.some((e) => e !== INVALID_ACTION));
        const winner = noContest || forfeits.every(Boolean) ? null : forfeits.indexOf(false);
        const reason = noContest ? 'no contest' : 'forfeit';
        state = { ...state, turn: state.turn + 1, result: { winner, reason }, events: [] };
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
      if (state.result.reason === 'no contest') {
        stat.noContests++;
        return;
      }
      if (state.result.winner === side) stat.wins++;
      if (state.result.winner === null) stat.draws++;
      stat.kills += state.kills[side];
      stat.cover += state.breaches[side];
      if (state.bases[1 - side].destroyedBy === side) stat.bases++;
    });
    yield { type: 'score', match, stats: structuredClone(stats) };
    if (refusal) {
      yield { type: 'abort', match, ...refusal };
      return;
    }
  }
}
