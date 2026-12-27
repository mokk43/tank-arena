import { choicesFor } from './choices.js';
import { BOARD_SIZE, advance, laneDistance, open } from './engine.js';
import { homeThreat } from './home-defense.js';
import {
  DIRECTIONS,
  FAILURE_LIMIT,
  INVALID_ACTION,
  RANDOM_PILOT,
  SIDE_NAMES,
  TIMEOUT_SECONDS,
  TURN_LIMIT,
} from './rules.js';
import { scriptedAction } from './scripted-pilots.js';

const advice = {
  default: 'When home is safe, advance to a lane, break cover and keep firing at the base, or intercept the enemy tank.',
  attack: 'Prioritize destroying the enemy base. Move to a base lane, shoot through brick cover and keep firing until the base falls. Engage the enemy tank if it blocks your attack or threatens you or your base.',
  defense: 'Guard your home base throughout the match. Stay close, preserve its brick cover and intercept attackers. Prioritize safe shots at the enemy tank to take all three lives. Hold a good position when safe instead of advancing on the enemy base.',
};

const rules = (strategy) => `Defend your base. You lose the match if your base is destroyed, even by your own shot, or you lose all three lives. Destroy the enemy base or take all three enemy lives to win. Simultaneous defeat or no winner after ${TURN_LIMIT} turns is a draw.
Read the ${BOARD_SIZE}x${BOARD_SIZE} grid as (x,y) from (0,0) at top left. East increases x, south increases y. Terrain: . floor, # destructible brick, X steel, ~ water.
Y your tank, H your base, T enemy tank, B enemy base. * marks a shell on floor, + on water. See the shell list for directions and owners.
Both pilots choose independently, move one tile or stay (.), then optionally fire. If both move to one tile, neither moves but both still fire. A tank moving onto a shell still fires. Shells travel two tiles per turn, pass through water, and stop at steel or the first brick, tank or base they destroy. Shells that reach the same tile at the same time or meet head-on between tiles cancel each other before dealing damage. A lost tank respawns next turn at its starting square or the nearest free square if lives remain.
Choose ONE numbered option. Previews assume the enemy stays and does not fire, except shot warnings which test the indicated attack. Shots beyond range 2 take multiple turns. A base lane lines up a shot at the enemy base, possibly through breakable bricks. ${advice[strategy ?? 'default']} Avoid returning to recent tiles without a reason. If blocked, try a different route.
When home is threatened, stop the shot or return to defend, even across recent tiles. Steps to defend count open moves from the proposed tile to block the lane or get a close shot at the attacker. Destroying the tank does not cancel its shot. Consider racing for the enemy base if you can win sooner or cannot save home.
Invalid choices, request errors and ${TIMEOUT_SECONDS}-second timeouts skip your action. ${FAILURE_LIMIT} consecutive failures end the match before that turn resolves. You forfeit if all of them were invalid choices. A request error or timeout among them makes it no contest. Both pilots forfeiting together is a draw.
Return only a JSON object with one field "choice" containing the integer number of your selected option for THIS turn.`;

function battlefield({ grid, tanks, bases, shells }, side) {
  const rows = grid.map((row) => [...row]);
  for (const { x, y } of shells) rows[y][x] = grid[y][x] === '~' ? '+' : '*';
  for (const [i, { x, y }] of tanks.entries()) rows[y][x] = side === i ? 'Y' : 'T';
  for (const [i, { x, y }] of bases.entries()) rows[y][x] = side === i ? 'H' : 'B';
  return rows.map((row, y) => `${String(y).padStart(3)}   ${row.join('  ')}`);
}

function observation(state, side, previousDecision, options, threat) {
  const { turn, tanks, bases, shells, events } = state;
  const moves = tanks.map((tank) => [...DIRECTIONS.filter((dir) => open(state, advance(tank, dir))), '.']);
  const status = (i) => {
    const { x, y, dir, lives } = tanks[i];
    return `tank (${x},${y}) facing ${dir}, ${lives} lives, base (${bases[i].x},${bases[i].y}), terrain permits moves [${moves[i].join(',')}] (${SIDE_NAMES[i]})`;
  };
  const shots = shells.map((s) => `(${s.x},${s.y}) ${s.dir} ${s.owner === side ? 'yours' : 'enemy'}`);
  const history = [];
  if (previousDecision) {
    const { action, error } = previousDecision;
    history.push(`Your last action: ${error ? 'skipped (' + error + ')' : JSON.stringify(action)}`);
  }
  if (events.length) history.push(`Last turn: ${events.join(', ')}`);
  let home = threat?.warning;
  if (!home) {
    const steps = laneDistance(state, tanks[1 - side], bases[side]);
    if (Number.isFinite(steps))
      home = `Enemy needs ${steps} move${steps === 1 ? '' : 's'} to reach a firing lane at your base (ignores tanks, allows brick cover).`;
  }
  return [
    `Turn ${turn + 1}/${TURN_LIMIT}`,
    `You: ${status(side)}`,
    `Enemy: ${status(1 - side)}`,
    `Shells: ${shots.join(', ') || 'none'}`,
    ...(home ? [home] : []),
    ...history,
    ' y\\x' + state.grid.map((_, x) => String(x).padStart(3)).join(''),
    ...battlefield(state, side),
    'Options for this turn:',
    ...options.map((text, i) => `${i + 1}. ${text}`),
    'Reply with JSON only. Choose a number from 1 to ' + options.length + ' for "choice".',
  ].join('\n');
}

function parseChoice(content, count) {
  if (typeof content !== 'string') return null;
  // A leading reasoning block or a code fence around the whole reply does not
  // change the choice. Anything else outside the JSON is still invalid.
  const answer = content
    .trim()
    .replace(/^<think>[\s\S]*?<\/think>\s*/, '')
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1');
  try {
    const reply = JSON.parse(answer);
    if (
      reply &&
      Object.keys(reply).length === 1 &&
      Number.isInteger(reply.choice) &&
      reply.choice >= 1 &&
      reply.choice <= count
    )
      return reply.choice;
  } catch {
    // An unparseable choice skips the turn like any other invalid response.
  }
  return null;
}

// A mulberry32 step seeded by match, turn and side, so a batch can be rerun exactly.
function randomIndex(count, match, turn, side) {
  let t = (Math.imul(match, 1009) + turn * 2 + side + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) % count;
}

export async function decide(config, state, side, signal, previousDecision, trail = [], match = 1) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  if (config.script === RANDOM_PILOT.id) {
    const choices = choicesFor(state, side, trail, config.strategy);
    const choice = randomIndex(choices.length, match, state.turn, side) + 1;
    return {
      action: choices[choice - 1].action,
      error: null,
      ms: elapsed(),
      tokens: null,
      choice,
      options: choices.map((c) => c.description),
    };
  }
  if (config.script)
    return {
      action: scriptedAction(config.script, state, side, config.strategy),
      error: null,
      ms: elapsed(),
      tokens: null,
    };
  const threat = homeThreat(state, side);
  const choices = choicesFor(state, side, trail, config.strategy, threat);
  const options = choices.map((c) => c.description);
  const skip = { move: '.', aim: state.tanks[side].dir, fire: false };
  const finish = (error, tokens = null, choice = null) => ({
    action: choice ? choices[choice - 1].action : skip,
    error,
    ms: elapsed(),
    tokens,
    choice,
    options,
  });
  const timeout = AbortSignal.timeout(TIMEOUT_SECONDS * 1000);
  try {
    const aliyun = new URL(config.baseURL).hostname.endsWith('.aliyuncs.com');
    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const response = await fetch(`${config.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify({
        model: config.model,
        temperature: config.temperature,
        reasoning_effort: config.noThinking === true && !aliyun ? 'none' : undefined,
        enable_thinking: config.noThinking === true && aliyun ? false : undefined,
        messages: [
          { role: 'system', content: rules(config.strategy) },
          { role: 'user', content: observation(state, side, previousDecision, options, threat) },
        ],
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return finish(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const usage = data?.usage?.total_tokens;
    const tokens = Number.isSafeInteger(usage) && usage >= 0 ? usage : null;
    const choice = parseChoice(data?.choices?.[0]?.message?.content, choices.length);
    return finish(choice ? null : INVALID_ACTION, tokens, choice);
  } catch (error) {
    if (signal?.aborted) return finish('Cancelled');
    if (timeout.aborted) return finish('Timed out');
    return finish(error instanceof SyntaxError ? 'Invalid response' : 'Request failed');
  }
}
