import { advance, directionTo, laneDistance, open, same, step } from './engine.js';
import { defensePreview, homeThreat } from './home-defense.js';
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
      if (distance(home, p) <= 2) return null;
      return { point: p, type: 'brick' };
    }
  }
}

function shortlist(candidates, turn, defending) {
  // Keep distinct movement options, including a way to reposition without
  // firing. Defenders may also hold their position without firing.
  // Drop actions that lose outright when another avoids it, even if that costs
  // a spare life to block a shell. A winning action stays at any price.
  const saves = candidates.filter((c) => c.survives);
  const pool = saves.length ? saves : candidates;
  const safe = pool.filter((c) => !c.lostLife || c.wins);
  const viable = safe.length ? safe : pool;
  const useful = viable.filter((c) => defending || c.action.fire || c.action.move !== '.');
  const ranked = (useful.length ? useful : viable).sort(
    (a, b) =>
      a.priority - b.priority || a.contested - b.contested || a.returning - b.returning || a.steps - b.steps,
  );
  const firstByMove = new Map();
  for (const c of ranked) if (!firstByMove.has(c.action.move)) firstByMove.set(c.action.move, c);
  const selected = new Set(firstByMove.values());
  const reposition = ranked.find((c) => !c.action.fire);
  if (reposition) selected.add(reposition);
  // Keep a way to intercept even when Attack ranks other shots higher.
  const intercept = ranked.find((c) => c.counter) ?? ranked.find((c) => c.engage);
  if (intercept) selected.add(intercept);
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

export function choicesFor(state, side, trail = [], strategy, threat = homeThreat(state, side)) {
  const defending = strategy === 'defense';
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
    const back = threat?.stepsToDefend(dest);
    if (back !== undefined)
      description.push(back ? `${back} step${back === 1 ? '' : 's'} to defend` : 'in position to defend');

    for (const aim of [...dirs, null]) {
      let hit = aim && shot(state, side, dest, aim);
      // Counterfire can meet a shell even if there is no stationary target behind it.
      const counter =
        aim && back === 0 && directionTo(dest, home) === threat.aim && directionTo(dest, threat.from) === aim;
      if (counter && !hit)
        hit = { point: threat.from, type: threat.incoming ? 'incoming shell' : 'firing position' };
      if (aim && !hit) continue;
      if (aim && contested && directionTo(me, home) === aim) continue;
      const action = { move, aim: aim ?? (move === '.' ? me.dir : move), fire: !!aim };
      const preview = step(state, side ? [idle, action] : [action, idle]);
      const lostLife = preview.tanks[side].lives < me.lives;
      const text = [...description];
      const steps = defending ? distance(dest, home) : laneDistance(preview, dest, base);
      if (defending) text.push(`home base at range ${steps}`);
      else if (Number.isFinite(steps))
        text.push(
          steps ? steps + (steps === 1 ? ' step' : ' steps') + ' to base lane' : 'in enemy base lane',
        );
      if (hit) {
        const range = distance(dest, hit.point);
        text.push(`fire ${aim} toward ${hit.type} ${square(hit.point)} (range ${range})`);
      } else text.push('no shot');
      if (lostLife) text.push('lose a life');
      if (preview.tanks[1 - side].lives < enemy.lives) text.push('enemy loses a life if idle');
      if (!preview.bases[1 - side].alive) text.push('enemy base falls');
      if (!preview.bases[side].alive) text.push('home base falls');
      if (hit?.type === 'brick' && preview.grid[hit.point.y][hit.point.x] === '.') text.push('brick breaks');
      let priority = 3;
      if (defending) priority = hit?.type === 'enemy tank' ? 0 : hit ? 2 : 1;
      else if (hit?.type === 'enemy base') priority = 0;
      else if (strategy === 'attack') {
        if (hit && steps === 0 && directionTo(dest, base) === aim) {
          priority = 1;
          text.push('blocking the enemy base lane');
        } else if (!hit) priority = 2;
      } else if (hit?.type === 'enemy tank') priority = 1;
      else if (hit && directionTo(dest, base) === aim) priority = 2;
      if (threat && !threat.bricks) {
        const forecast = defensePreview(state, side, action, preview, threat);
        if (forecast) text.push(forecast);
      }
      const wins = preview.result?.winner === side;

      candidates.push({
        action,
        description: text.join(' · '),
        wins,
        lostLife,
        survives: preview.bases[side].alive && preview.tanks[side].lives > 0,
        priority: wins ? -1 : priority,
        counter,
        engage: back === 0 && hit?.type === 'enemy tank',
        steps,
        returning,
        contested,
      });
    }
  }
  return shortlist(candidates, state.turn, defending);
}
