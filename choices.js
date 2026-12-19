import { advance, directionTo, open, same, step } from './engine.js';
import { DIRECTIONS } from './rules.js';

const square = ({ x, y }) => `(${x},${y})`;
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// Trace through water. Even if a tank dodges or a brick breaks, the firing
// line must not lead back to the pilot's base.
function shot(state, side, from, aim) {
  const home = state.bases[side];
  const target = state.bases[1 - side];
  const enemy = state.tanks[1 - side];
  if (directionTo(from, home) === aim) return null;
  for (let p = advance(from, aim); ; p = advance(p, aim)) {
    const tile = state.grid[p.y]?.[p.x];
    if (!tile || tile === 'X') return null;
    if (same(p, target)) return { point: p, type: 'enemy base' };
    if (same(p, enemy)) return { point: p, type: 'enemy tank' };
    if (tile === '#') {
      if (Math.max(Math.abs(home.x - p.x), Math.abs(home.y - p.y)) <= 1) return null;
      return { point: p, type: 'brick' };
    }
  }
}

// Count open steps to a firing lane. Breakable cover can be cleared from
// that lane. Ignore moving tanks here so the route estimate stays local.
function laneDistance(state, from, target) {
  const seen = new Set();
  const queue = [{ point: from, steps: 0 }];
  for (const { point, steps } of queue) {
    const key = square(point);
    if (seen.has(key)) continue;
    seen.add(key);
    const aim = directionTo(point, target);
    if (aim) {
      let p = advance(point, aim);
      while (!same(p, target) && state.grid[p.y][p.x] !== 'X') p = advance(p, aim);
      if (same(p, target)) return steps;
    }
    for (const dir of DIRECTIONS) {
      const next = advance(point, dir);
      if (open(state, next)) queue.push({ point: next, steps: steps + 1 });
    }
  }
  return Infinity;
}

function shortlist(candidates, turn) {
  // Keep distinct movement options, including a way to reposition without
  // firing. Omit idle turns and impending hits when alternatives exist.
  const viable = candidates.filter((c) => !c.lostLife);
  const pool = viable.length ? viable : candidates;
  const useful = pool.filter((c) => c.action.fire || c.action.move !== '.');
  const ranked = (useful.length ? useful : pool).sort(
    (a, b) =>
      a.priority - b.priority || a.contested - b.contested || a.returning - b.returning || a.steps - b.steps,
  );
  const firstByMove = new Map();
  for (const c of ranked) if (!firstByMove.has(c.action.move)) firstByMove.set(c.action.move, c);
  const selected = new Set(firstByMove.values());
  const reposition = ranked.find((c) => !c.action.fire);
  if (reposition) selected.add(reposition);
  for (const c of ranked) {
    if (selected.size >= 8) break;
    selected.add(c);
  }
  // Rotate the numbering so a model that always replies "1" is not
  // implicitly following the candidate ranking.
  const menu = Array.from(selected, ({ action, description }) => ({ action, description }));
  const offset = turn % menu.length;
  return [...menu.slice(offset), ...menu.slice(0, offset)];
}

export function choicesFor(state, side, trail = []) {
  const me = state.tanks[side],
    enemy = state.tanks[1 - side];
  const home = state.bases[side],
    base = state.bases[1 - side];
  const idle = { move: '.', aim: enemy.dir, fire: false };
  // Use the same relative ordering from each starting side.
  const dirs = side ? [...DIRECTIONS.slice(2), ...DIRECTIONS.slice(0, 2)] : DIRECTIONS;
  const candidates = [];
  for (const move of [...dirs, '.']) {
    const dest = advance(me, move);
    if (!open(state, dest) || same(dest, enemy)) continue;
    const contested = distance(dest, enemy) === 1 && move !== '.';
    // After a collision both pilots must choose a different lane or hold
    // for one turn. The engine still resolves the chosen actions normally.
    if (contested && trail.at(-1)?.blocked) continue;

    const returning = trail.some((p) => same(p, dest));
    const description = [(move === '.' ? 'Hold' : 'Move ' + move) + ' ' + square(dest)];
    if (contested) description.push('contested: both stay if rival moves here');
    if (returning) description.push('recent tile');

    for (const aim of [...dirs, null]) {
      const hit = aim && shot(state, side, dest, aim);
      if (aim && !hit) continue;
      if (aim && contested && directionTo(me, home) === aim) continue;
      const action = { move, aim: aim ?? (move === '.' ? me.dir : move), fire: !!aim };
      const preview = step(state, side ? [idle, action] : [action, idle]);
      const lostLife = preview.tanks[side].lives < me.lives;
      const text = [...description];
      const steps = laneDistance(preview, dest, base);
      if (Number.isFinite(steps))
        text.push(
          steps ? steps + (steps === 1 ? ' step' : ' steps') + ' to base lane' : 'in enemy base lane',
        );
      if (hit) {
        const range = distance(dest, hit.point);
        text.push(`fire ${aim} toward ${hit.type} ${square(hit.point)} (range ${range})`);
      } else text.push('no shot');
      if (lostLife) text.push('lose a life');
      if (preview.tanks[1 - side].lives < enemy.lives) text.push('enemy loses a life if it stays');
      if (!preview.bases[1 - side].alive) text.push('enemy base falls');
      if (!preview.bases[side].alive) text.push('home base falls');
      if (hit?.type === 'brick' && preview.grid[hit.point.y][hit.point.x] === '.') text.push('brick breaks');
      let priority = 3;
      if (hit?.type === 'enemy base') priority = 0;
      else if (hit?.type === 'enemy tank') priority = 1;
      else if (hit && directionTo(dest, base) === aim) priority = 2;

      candidates.push({
        action,
        description: text.join(' · '),
        lostLife,
        priority,
        steps,
        returning,
        contested,
      });
    }
  }
  return shortlist(candidates, state.turn);
}
