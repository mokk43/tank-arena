import { advance, directionTo, open, same, step } from './engine.js';
import { DIRECTIONS } from './rules.js';

const square = ({ x, y }) => `(${x},${y})`;

// Work backwards from squares where a tank can block the lane or get a
// close shot at the attacker. Cover can also block the way back.
function defenseRoutes(state, side, { from, aim, incoming }) {
  const home = state.bases[side];
  const enemy = state.tanks[1 - side];
  const queue = [];
  const steps = new Map();
  function add(point, count) {
    const key = square(point);
    if (steps.has(key) || !open(state, point) || same(point, enemy)) return;
    steps.set(key, count);
    queue.push(point);
  }
  for (const dir of incoming ? [aim] : DIRECTIONS) {
    for (let range = 1; dir === aim || range <= 2; range++) {
      const p = advance(from, dir, range);
      const tile = state.grid[p.y]?.[p.x];
      if (!tile || tile === '#' || tile === 'X' || same(p, home)) break;
      if (directionTo(p, home) !== directionTo(p, from)) add(p, 0);
    }
  }
  for (const p of queue) {
    for (const dir of DIRECTIONS) add(advance(p, dir), steps.get(square(p)) + 1);
  }
  return (point) => steps.get(square(point));
}

// Test a shot from the current lane or one the enemy can enter and fire
// from in the same turn. Water transmits fire, steel rules out the lane.
export function homeThreat(state, side) {
  const home = state.bases[side];
  const enemy = state.tanks[1 - side];
  const threats = [];
  function consider(from, move) {
    const incoming = move === undefined;
    const aim = directionTo(from, home);
    if (!aim || (incoming && from.dir !== aim)) return;
    let bricks = 0;
    let range = 1;
    for (let p = advance(from, aim); !same(p, home); p = advance(p, aim)) {
      const tile = state.grid[p.y][p.x];
      if (tile === 'X') return;
      if (tile === '#') bricks++;
      range++;
    }
    if (incoming && bricks) return;
    threats.push({ from, move, aim, bricks, turns: Math.ceil(range / 2), incoming });
  }
  for (const shell of state.shells) consider(shell);
  const dirs = side ? DIRECTIONS : [...DIRECTIONS.slice(2), ...DIRECTIONS.slice(0, 2)];
  for (const move of ['.', ...dirs]) {
    const from = advance(enemy, move);
    if (open(state, from) && !same(from, state.tanks[side])) consider(from, move);
  }
  if (!threats.length) return null;
  // Focus on one lane. If the attacker can close the gap for a lethal
  // shot, distinguish that from holding and firing down the same lane.
  const [urgent] = threats.sort((a, b) =>
    a.bricks - b.bricks || a.turns - b.turns || b.incoming - a.incoming,
  );
  const hold = threats.find((t) => t.move === '.' && t.aim === urgent.aim);
  const threat = urgent.incoming ? urgent : hold ?? urgent;
  const { from, move, aim, bricks, turns, incoming } = threat;
  const source = incoming
    ? `shell at ${square(from)} heading ${aim}`
    : `enemy can ${move === '.' ? 'hold at' : 'move ' + move + ' to'} ${square(from)} and fire ${aim}`;
  const impact = bricks
    ? `${bricks} brick${bricks === 1 ? '' : 's'} left in that lane`
    : `unblocked hit ${turns === 1 ? 'this turn' : 'in ' + turns + ' turns including this one'}`;
  let warning = `Home base threatened: ${source}, ${impact}.`;
  const advanceShot = !bricks && urgent !== threat && urgent.turns === 1;
  if (advanceShot) warning += ` Moving ${urgent.move} to ${square(urgent.from)} and firing can hit this turn.`;
  return {
    ...threat,
    warning,
    advanceShot,
    stepsToDefend: defenseRoutes(state, side, threat),
  };
}

// Use the real simultaneous turn, including contested moves and shell
// collisions. This is an extra forecast, never a reason to reject a choice.
export function defensePreview(state, side, action, preview, threat) {
  const { aim, move, incoming, advanceShot } = threat;
  function against(move) {
    const attack = { move, aim, fire: true };
    const next = incoming ? preview : step(state, side ? [attack, action] : [action, attack]);
    const home = next.bases[side];
    if (!home.alive) return 'home falls';
    if (next.shells.some((s) => s.dir === aim && directionTo(s, home) === aim)) return 'shot still inbound';
    return next.tanks[side].lives < state.tanks[side].lives ? 'blocks shot at cost of a life' : 'stops the shot';
  }
  const outcome = against(move);
  if (incoming) return outcome === 'home falls' ? '' : outcome;
  if (advanceShot) return `vs hold + fire: ${outcome}, vs advance + fire: ${against(aim)}`;
  return `${outcome} if enemy fires ${aim} from ${square(threat.from)}`;
}
