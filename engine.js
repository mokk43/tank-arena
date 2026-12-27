import { DIRECTIONS, SIDE_NAMES, TURN_LIMIT } from './rules.js';

const stage = [
  '...X.##.##.X....',
  '.##...###...###.',
  '.##.X..#..X.###.',
  '.~~.X.#..#X.....',
  '.~~...XX.#..XX..',
  '.~~##....###XX.#',
  '..#.#..#....~~..',
  '.X#...XX#.X.~~..',
  '..~~.X.#XX...#X.',
  '..~~....#..#.#..',
  '#.XX###....##~~.',
  '..XX..#.XX...~~.',
  '.....X#..#.X.~~.',
  '.###.X..#..X.##.',
  '.###...###...##.',
  '....X.##.##.X...',
];

export const BOARD_SIZE = stage.length;
// Check halfway between squares so head-on shells cannot swap places.
export const SHELL_STEP = 0.5;

const starts = [
  { x: 6, y: 14, dir: 'N' },
  { x: 9, y: 1, dir: 'S' },
];
const basePositions = [
  { x: 8, y: 15 },
  { x: 7, y: 0 },
];
const reserved = [...starts, ...basePositions];
// Bricks this close to a base are its cover.
const COVER_RADIUS = 2;
const offsets = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0], '.': [0, 0] };

export function initialState(grid = stage) {
  return {
    turn: 0,
    grid: [...grid],
    tanks: starts.map((start) => ({ ...start, lives: 3 })),
    bases: basePositions.map((base) => ({ ...base, alive: true })),
    shells: [],
    kills: [0, 0],
    breaches: [0, 0],
    result: null,
    events: [],
  };
}

export function same(a, b) {
  return a.x === b.x && a.y === b.y;
}

export function directionTo(from, target) {
  if (same(from, target)) return null;
  if (from.x === target.x) return from.y < target.y ? 'S' : 'N';
  if (from.y === target.y) return from.x < target.x ? 'E' : 'W';
  return null;
}

export function advance({ x, y }, dir, distance = 1) {
  const [dx, dy] = offsets[dir];
  return { x: x + dx * distance, y: y + dy * distance };
}

export function open(state, point) {
  return state.grid[point.y]?.[point.x] === '.' && !state.bases.some((base) => same(point, base));
}

export function isReserved(point) {
  return reserved.some((position) => same(position, point));
}

// Count open steps to a firing lane. Breakable cover can be cleared from
// that lane. Ignore moving tanks here so the route estimate stays local.
export function laneDistance(state, from, target) {
  const seen = new Set();
  const queue = [{ point: from, steps: 0 }];
  for (const { point, steps } of queue) {
    const key = point.y * BOARD_SIZE + point.x;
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

export function validateGrid(grid) {
  if (!Array.isArray(grid) || grid.length !== BOARD_SIZE)
    throw Error(`The battlefield needs ${BOARD_SIZE} rows.`);
  for (const row of grid) {
    if (typeof row !== 'string' || row.length !== BOARD_SIZE || /[^.#X~]/.test(row))
      throw Error(`Each row needs ${BOARD_SIZE} floor, brick, steel or water tiles.`);
  }
  for (const { x, y } of reserved) {
    if (grid[y][x] !== '.') throw Error(`Leave the tank or base tile at (${x},${y}) clear.`);
  }
}

export function gridWarning(grid) {
  // Bricks can be cleared. Tanks must go around water, but shells can cross it.
  const cleared = initialState(grid.map((row) => row.replaceAll('#', '.')));
  const blocked = SIDE_NAMES.filter(
    (_, side) => laneDistance(cleared, cleared.tanks[side], cleared.bases[1 - side]) === Infinity,
  );
  if (blocked.length === 2) return 'Neither tank can reach a firing lane to the enemy base.';
  return blocked.length ? `${blocked[0]} cannot reach a firing lane to the enemy base.` : '';
}

function move(state, actions) {
  const { tanks } = state;
  const targets = tanks.map((tank, i) => {
    const point = advance(tank, actions[i].move);
    return open(state, point) ? point : tank;
  });
  const blocked = same(...targets) || targets.every((point, i) => same(point, tanks[1 - i]));
  tanks.forEach((tank, i) => {
    if (actions[i].move !== '.' && (blocked || same(tank, targets[i])))
      state.events.push(`${SIDE_NAMES[i]} move blocked`);
    if (!blocked) Object.assign(tank, targets[i]);
    tank.dir = actions[i].aim;
  });
}

// All shells in this substep see the same walls and tanks, regardless of array order.
function resolveHits(state, destroyed) {
  const hits = new Map();
  const baseHits = new Map();
  const bricks = [];
  state.shells = state.shells.filter((shell) => {
    const { x, y } = shell;
    const tile = state.grid[y]?.[x];
    if (!tile || tile === 'X') return false;
    if (tile === '#') {
      bricks.push(shell);
      return false;
    }
    const base = state.bases.findIndex((b) => same(b, shell));
    if (base >= 0) {
      if (state.bases[base].alive) baseHits.set(base, baseHits.get(base) || shell.owner !== base);
      return false;
    }
    const target = state.tanks.findIndex((t, i) => !destroyed.has(i) && same(t, shell));
    if (target < 0) return true;
    hits.set(target, hits.get(target) || shell.owner !== target);
    return false;
  });

  for (const [i, enemyHit] of baseHits) {
    state.bases[i].alive = false;
    state.bases[i].destroyedBy = enemyHit ? 1 - i : i;
    state.events.push(
      enemyHit ? `${SIDE_NAMES[i]} base destroyed` : `${SIDE_NAMES[i]} destroyed its own base`,
    );
  }

  // Credit cover broken by the rival's shells, once per brick.
  for (const [i, base] of state.bases.entries()) {
    const cells = bricks.filter(
      (s) => s.owner !== i && Math.abs(s.x - base.x) + Math.abs(s.y - base.y) <= COVER_RADIUS,
    );
    state.breaches[1 - i] += new Set(cells.map(({ x, y }) => x + ',' + y)).size;
  }

  for (const { x, y } of bricks) {
    const row = state.grid[y];
    state.grid[y] = row.slice(0, x) + '.' + row.slice(x + 1);
  }
  for (const [i, enemyHit] of hits) {
    destroyed.add(i);
    state.tanks[i].lives--;
    if (enemyHit) state.kills[1 - i]++;
    state.events.push(`${SIDE_NAMES[i]} tank destroyed`);
  }
}

function respawn(state, i, occupied) {
  const start = starts[i];
  let closest;
  let distance = Infinity;
  // Scan in opposite directions to keep distance tie-breaks rotationally symmetric.
  for (let cell = 0; cell < BOARD_SIZE ** 2; cell++) {
    const index = i ? cell : BOARD_SIZE ** 2 - cell - 1;
    const x = index % BOARD_SIZE;
    const y = Math.floor(index / BOARD_SIZE);
    const point = { x, y };
    const d = Math.abs(x - start.x) + Math.abs(y - start.y);
    if (d >= distance || !open(state, point) || occupied.some((o) => same(point, o))) continue;
    closest = point;
    distance = d;
    if (!d) break;
  }
  Object.assign(state.tanks[i], closest, { dir: start.dir });
  occupied.push(state.tanks[i]);
}

function outcome(state) {
  const lost = state.tanks.map((tank, i) => tank.lives === 0 || !state.bases[i].alive);
  if (lost.every(Boolean)) return { winner: null, reason: 'simultaneous' };
  if (lost.some(Boolean)) {
    const loser = lost.indexOf(true);
    return { winner: 1 - loser, reason: state.bases[loser].alive ? 'elimination' : 'base' };
  }
  return state.turn >= TURN_LIMIT ? { winner: null, reason: 'turn limit' } : null;
}

export function step(state, actions, shellSteps) {
  if (state.result) return state;
  const next = structuredClone(state);
  next.turn++;
  next.events = [];
  const destroyed = new Set();
  move(next, actions);
  resolveHits(next, destroyed);
  // A pilot that drove into a live shell still gets its simultaneous shot.
  next.tanks.forEach(({ x, y, dir }, i) => {
    if (actions[i].fire) next.shells.push({ x, y, dir, owner: i });
  });
  for (let distance = SHELL_STEP; distance <= 2; distance += SHELL_STEP) {
    // The viewer needs the start of each flight, including shells that hit and disappear.
    shellSteps?.push(structuredClone(next));
    const { shells } = next;
    for (const shell of shells) Object.assign(shell, advance(shell, shell.dir, SHELL_STEP));
    next.shells = shells.filter((s) => !shells.some((other) => other !== s && same(s, other)));
    if (next.shells.length < shells.length) next.events.push('Shells collided');
    if (Number.isInteger(distance)) resolveHits(next, destroyed);
  }
  next.result = outcome(next);
  if (!next.result && destroyed.size) {
    const survivors = next.tanks.filter((_, i) => !destroyed.has(i));
    const occupied = [...survivors, ...next.shells];
    for (const i of destroyed) respawn(next, i, occupied);
  }
  return next;
}
