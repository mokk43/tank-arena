import { advance, directionTo, open, same } from './engine.js';
import { GUARD_ID } from './rules.js';

// Clear bricks, but don't risk hitting our base if the enemy dodges.
function aimAt(state, from, target, home) {
  const dir = directionTo(from, target);
  if (!dir || dir === directionTo(from, home)) return null;
  for (let p = from; !same(p, target); p = advance(p, dir)) {
    if (state.grid[p.y][p.x] === 'X') return null;
  }
  return dir;
}

export function scriptedAction(script, state, side) {
  const me = state.tanks[side];
  const enemy = state.tanks[1 - side];
  const home = state.bases[side];
  const base = state.bases[1 - side];
  // Guard hunts the other tank for 20 turns, then counterattacks to break patrol loops.
  const target = script === GUARD_ID && state.turn < 20 ? enemy : base;
  const order = side === 0 ? ['E', 'N', 'W', 'S'] : ['W', 'S', 'E', 'N'];
  const danger = state.shells.flatMap((s) => {
    const next = advance(s, s.dir);
    return [s, next, advance(next, s.dir)];
  });

  // Find the closest firing lane, avoiding incoming shells on this turn.
  const queue = [];
  const seen = new Set();
  const add = (point, move) => {
    const key = point.y * state.grid.length + point.x;
    if (seen.has(key) || !open(state, point) || same(point, enemy)) return;
    seen.add(key);
    queue.push({ point, move });
  };
  for (const dir of ['.', ...order]) {
    const point = advance(me, dir);
    if (!danger.some((p) => same(p, point))) add(point, dir);
  }
  let move = queue[0]?.move ?? '.';
  for (const node of queue) {
    if (aimAt(state, node.point, target, home)) {
      move = node.move;
      break;
    }
    for (const dir of order) add(advance(node.point, dir), node.move);
  }
  const point = advance(me, move);
  const aim = aimAt(state, point, base, home) || aimAt(state, point, enemy, home);
  return { move, aim: aim ?? (move === '.' ? me.dir : move), fire: !!aim };
}
