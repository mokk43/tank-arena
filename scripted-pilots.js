import { advance, directionTo, open, same } from './engine.js';
import { GUARD_ID } from './rules.js';

const guardRadius = 6;
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function scriptedAction(script, state, side, strategy) {
  const me = state.tanks[side];
  const enemy = state.tanks[1 - side];
  const home = state.bases[side];
  const base = state.bases[1 - side];
  const defend = strategy === 'defense';
  const attack = strategy === 'attack';
  // By default Guard hunts for 20 turns, then counterattacks to break patrol loops.
  const target = defend || (!attack && script === GUARD_ID && state.turn < 20) ? enemy : base;
  const order = side === 0 ? ['E', 'N', 'W', 'S'] : ['W', 'S', 'E', 'N'];
  const danger = state.shells.flatMap((s) => {
    const next = advance(s, s.dir);
    return [s, next, advance(next, s.dir)];
  });

  // Never aim toward home, even if the enemy could intercept the shot.
  function aimAt(from, goal) {
    const dir = directionTo(from, goal);
    if (!dir || dir === directionTo(from, home)) return null;
    for (let p = advance(from, dir); !same(p, goal); p = advance(p, dir)) {
      const tile = state.grid[p.y][p.x];
      if (tile === 'X') return null;
      if (tile === '#' && (defend || (attack && (goal === enemy || distance(p, home) <= 2)))) return null;
    }
    return dir;
  }

  function action(move, breach) {
    const point = advance(me, move);
    let aim = defend ? aimAt(point, enemy) : aimAt(point, base) || breach || aimAt(point, enemy);
    // If the enemy contests this move we'll fire from our old square.
    if ((defend || attack) && distance(point, enemy) === 1 && aim === directionTo(me, home)) aim = null;
    return { move, aim: aim ?? (move === '.' ? me.dir : move), fire: !!aim };
  }

  // With a spare life, block a shell that would destroy the exposed base this turn.
  if (defend && me.lives > 1) {
    for (const shell of state.shells) {
      if (directionTo(shell, home) !== shell.dir || distance(shell, home) > 2) continue;
      const next = advance(shell, shell.dir);
      if (!same(next, home) && ['#', 'X'].includes(state.grid[next.y][next.x])) continue;
      for (const point of [next, shell]) {
        if (distance(me, point) > 1 || !open(state, point) || same(point, enemy)) continue;
        return action(directionTo(me, point) ?? '.');
      }
    }
  }

  // Find the closest firing lane, avoiding incoming shells on this turn.
  const queue = [];
  const seen = new Set();
  const add = (point, move, previous) => {
    if (defend && distance(point, home) > guardRadius + 1) return;
    const key = point.y * state.grid.length + point.x;
    if (seen.has(key) || same(point, enemy)) return;
    let breach = previous?.breach;
    if (!open(state, point)) {
      // Attack can plan through bricks. Fire from this turn's destination before entering one.
      if (!attack || !previous || state.grid[point.y]?.[point.x] !== '#' || distance(point, home) <= 2) return;
      const dir = directionTo(previous.point, point);
      if (dir === directionTo(previous.point, home)) return;
      if (same(previous.point, advance(me, move))) breach = dir;
    }
    seen.add(key);
    queue.push({ point, move, breach });
  };
  for (const dir of ['.', ...order]) {
    const point = advance(me, dir);
    if (!danger.some((p) => same(p, point))) add(point, dir);
  }
  // Patrol the approach closest to the attacker. Allow one extra tile to line up a shot.
  let post;
  for (const node of queue) {
    if (aimAt(node.point, target)) return action(node.move, node.breach);
    if (defend && distance(node.point, home) <= guardRadius) {
      if (!post || distance(node.point, enemy) < distance(post.point, enemy)) post = node;
    }
    for (const dir of order) add(advance(node.point, dir), node.move, node);
  }
  return action(post?.move ?? queue[0]?.move ?? '.');
}
