import { DIRECTIONS } from '/rules.js';
import { advance, SHELL_STEP, step } from '/engine.js';

const heading = (dir) => (DIRECTIONS.indexOf(dir) * Math.PI) / 2;

// All sprites use the same integer pixel grid, including the larger pilot portraits.
const colors = [
  ['#193553', '#255eb0', '#398af4', '#6db9ff', '#c1edff'],
  ['#602d24', '#b34921', '#f6722d', '#ffad55', '#ffe99d'],
];
const ink = '#10191c';
export const TILE_SIZE = 24;

function painter(canvas) {
  const ctx = canvas.getContext('2d');
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  return { ctx, rect };
}

export function portrait(canvas, side) {
  const { ctx, rect: r } = painter(canvas);
  const [shade, dark, mid, light, shine] = colors[side];
  ctx.clearRect(0, 0, 46, 26);
  // Treads, rollers, and armored track guards.
  r(3, 17, 33, 7, ink);
  r(5, 23, 29, 2, ink);
  r(2, 18, 35, 4, ink);
  r(5, 18, 29, 5, '#51616b');
  for (let x = 5; x < 34; x += 6) {
    r(x, 18, 5, 5, '#263039');
    r(x + 1, 19, 3, 3, '#87949c');
    r(x + 1, 19, 3, 1, '#b0bbc0');
    r(x + 2, 20, 1, 1, ink);
    r(x + 1, 24, 3, 1, '#44515c');
  }
  r(1, 13, 35, 5, ink);
  r(4, 11, 28, 6, ink);
  r(0, 15, 38, 3, ink);
  r(2, 14, 33, 3, dark);
  r(5, 12, 26, 3, mid);
  r(3, 14, 30, 1, light);
  for (let x = 4; x < 30; x += 7) {
    r(x, 15, 6, 3, mid);
    r(x, 15, 6, 1, light);
    r(x + 1, 16, 1, 1, shine);
  }
  r(32, 15, 4, 2, shine);
  r(1, 15, 2, 2, '#ef613b');
  // Gun, muzzle, cupola, antenna.
  r(26, 6, 19, 5, ink);
  r(38, 5, 8, 7, ink);
  r(27, 7, 17, 3, dark);
  r(29, 7, 14, 1, light);
  r(39, 6, 5, 5, mid);
  r(39, 6, 5, 1, shine);
  r(43, 7, 1, 4, shade);
  r(8, 1, 1, 10, '#abc0ce');
  r(8, 1, 1, 2, light);
  r(10, 6, 19, 7, ink);
  r(13, 4, 13, 8, ink);
  r(16, 2, 8, 3, ink);
  r(17, 3, 6, 1, light);
  r(11, 7, 17, 5, dark);
  r(14, 5, 11, 6, mid);
  r(13, 6, 13, 4, mid);
  r(14, 5, 11, 1, shine);
  r(12, 7, 3, 3, light);
  r(26, 7, 2, 4, light);
  r(20, 7, 4, 2, shade);
  r(16, 8, 2, 1, shine);
  r(12, 11, 14, 1, shade);
}

function tank(ctx, r, dir, side) {
  const [shade, dark, mid, light, shine] = colors[side];
  r(3, 5, 19, 18, '#151e1daa');
  ctx.save();
  ctx.translate(12, 12);
  ctx.rotate(heading(dir));
  ctx.translate(-12, -12);
  r(4, 3, 16, 18, ink);
  r(2, 4, 20, 16, ink);
  for (const x of [3, 16]) {
    r(x, 4, 5, 16, shade);
    for (let y = 5; y < 20; y += 3) {
      r(x, y, 5, 2, dark);
      r(x, y, 5, 1, light);
    }
    r(x + 1, 4, 3, 2, shine);
    r(x + 1, 18, 3, 2, '#ff7454');
  }
  r(7, 4, 10, 16, mid);
  r(7, 17, 10, 3, dark);
  r(9, 18, 6, 1, shade);
  r(6, 8, 12, 9, shade);
  r(7, 7, 10, 9, light);
  r(8, 8, 8, 7, mid);
  r(9, 10, 6, 5, dark);
  r(10, 10, 4, 4, light);
  r(10, 10, 4, 1, shine);
  r(10, 0, 4, 9, ink);
  r(11, 1, 2, 8, light);
  r(11, 1, 1, 7, shine);
  r(10, 1, 4, 2, mid);
  r(10, 1, 4, 1, shine);
  ctx.restore();
}

function base(r, side, alive, tick) {
  const [shade, dark, mid, light, shine] = colors[side];
  r(2, 16, 20, 7, ink);
  r(4, 14, 16, 8, ink);
  r(3, 17, 18, 4, '#515b58');
  r(5, 15, 14, 4, '#8a9590');
  r(5, 15, 14, 1, '#bac6ae');
  r(4, 19, 16, 2, alive ? mid : '#3c3a36');
  for (let x = 5; x < 20; x += 4) r(x, 19, 2, 2, ink);
  if (!alive) return;
  r(6, 2, 3, 16, ink);
  r(7, 2, 1, 15, '#fff8dc');
  r(6, 1, 3, 2, '#ffdf7a');
  for (let i = 0; i < 13; i++) {
    const y = 4 + Math.round(Math.sin(i * 0.45 + tick));
    r(8 + i, y - 1, 1, 11, ink);
    r(8 + i, y, 1, 8, i < 7 ? mid : dark);
    r(8 + i, y, 1, 1, light);
    r(8 + i, y + 7, 1, 2, shade);
    if (i >= 3 && i <= 7) r(8 + i, y + 3, 1, 2, shine);
    if (i === 5) r(8 + i, y + 2, 1, 4, shine);
  }
}

function terrain(r, grid, x, y, tick) {
  let seed = (grid[y].length * y + x + 5) * 137;
  const rand = (n) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  const tile = grid[y][x];
  r(0, 0, 24, 24, '#293931');
  r(0, 0, 23, 23, ['#344638', '#38493b', '#364639', '#35463a'][rand(4)]);
  for (let n = 0; n < 15; n++)
    r(rand(22), rand(23), 1 + rand(3), 1 + rand(2), rand(2) ? '#41503e' : '#2e4035');
  if (rand(3) !== 0) {
    const a = rand(17) + 2,
      b = rand(15) + 5;
    r(a - 1, b, 6, 2, '#24392c');
    r(a, b - 2, 1, 3, '#5e733d');
    r(a + 2, b - 3, 1, 4, '#536a39');
    r(a + 3, b - 4, 1, 2, '#829050');
    r(a + 4, b - 1, 1, 2, '#677a48');
  }
  if (tile === '#') {
    r(0, 0, 24, 24, '#382522');
    for (let j = 0; j < 4; j++) {
      for (let i = (j % 2) * -6; i < 24; i += 12) {
        const a = Math.max(0, i),
          w = Math.min(i + 11, 24) - a,
          b = j * 6;
        r(a, b, w, 5, ['#ad5437', '#ae5937', '#b76341', '#a75539'][rand(4)]);
        r(a, b, w, 1, '#e28d5b');
        r(a, b + 1, 1, 3, '#c9754d');
        r(a, b + 4, w, 1, '#763525');
        r(a + rand(w - 2), b + 1 + rand(3), 2, 1, '#8c452f');
      }
    }
  } else if (tile === 'X') {
    r(0, 0, 24, 24, '#222c30');
    r(1, 1, 22, 21, '#4e5d60');
    r(1, 1, 21, 19, '#839293');
    r(1, 1, 21, 2, '#c8d4c9');
    r(1, 3, 2, 16, '#acbcb5');
    r(4, 5, 15, 13, '#57686b');
    r(5, 6, 14, 12, '#96a6a4');
    r(5, 17, 14, 1, '#b8c4bc');
    for (const a of [3, 19])
      for (const b of [3, 17]) {
        r(a, b, 2, 3, '#39484c');
        r(a, b, 2, 1, '#dde5d7');
      }
  } else if (tile === '~') {
    r(0, 0, 24, 24, '#18506a');
    for (let j = 0; j < 6; j++) {
      const a = (rand(17) + tick) % 18,
        b = j * 4 + 1;
      r(a, b, 6, 2, '#276b84');
      r(a + 1, b, 4, 1, '#5192a6');
    }
    if (grid[y - 1]?.[x] !== '~') r(0, 0, 24, 3, '#112f41');
    if (grid[y + 1]?.[x] !== '~') r(0, 22, 24, 2, '#6aa5a1');
    if (grid[y][x - 1] !== '~') r(0, 0, 2, 24, '#112f41');
    if (grid[y][x + 1] !== '~') r(22, 1, 2, 23, '#529198');
  }
  if (tile === '.' && 'X#'.includes(grid[y - 1]?.[x])) r(0, 0, 24, 3, '#131c1d77');
  if (tile === '.' && 'X#'.includes(grid[y][x - 1])) r(0, 0, 2, 24, '#131c1d55');
}

export function swatch(canvas, tile) {
  canvas.width = canvas.height = TILE_SIZE;
  terrain(painter(canvas).rect, [tile], 0, 0, 0);
}

function between(from, to, fraction) {
  return {
    ...from,
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
  };
}

export function animateTurn(start, { state, decisions }) {
  if (['forfeit', 'no contest'].includes(state.result?.reason)) return () => start;
  const flights = [];
  step(start, decisions.map((decision) => decision.action), flights);
  return (progress) => {
    // Give tank movement and each square of shell travel equal time.
    const phase = progress * (1 + flights.length * SHELL_STEP);
    if (phase < 1) {
      const tanks = start.tanks.map((tank, i) => {
        const target = flights[0].tanks[i];
        return { ...between(tank, target, phase), dir: target.dir };
      });
      return { ...start, tanks };
    }
    const travel = (phase - 1) / SHELL_STEP;
    const flight = flights[Math.floor(travel)];
    const shells = flight.shells.map((shell) => ({
      ...shell,
      ...advance(shell, shell.dir, (travel % 1) * SHELL_STEP),
    }));
    const tanks = flight.tanks.map((tank, i) =>
      tank.lives < start.tanks[i].lives ? { ...tank, lives: 0 } : tank,
    );
    return { ...flight, tanks, shells };
  };
}

export function draw(canvas, state, tick = 0) {
  const { ctx, rect: r } = painter(canvas);
  const at = ({ x, y }) => ctx.setTransform(1, 0, 0, 1, Math.round(x * TILE_SIZE), Math.round(y * TILE_SIZE));
  state.grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      at({ x, y });
      terrain(r, state.grid, x, y, tick);
    }
  });
  state.bases.forEach((b, i) => {
    at(b);
    base(r, i, b.alive, tick);
  });
  state.tanks.forEach((t, i) => {
    at(t);
    if (t.lives) tank(ctx, r, t.dir, i);
    else {
      r(5, 5, 14, 14, '#362621');
      r(8, 8, 9, 9, '#cc4d20');
      r(10, 10, 5, 5, '#ffc853');
    }
  });
  for (const shell of state.shells) {
    at(shell);
    ctx.translate(12, 12);
    ctx.rotate(heading(shell.dir));
    r(-2, -3, 5, 11, '#f7843077');
    r(-1, 0, 3, 6, '#ff9740');
    r(-2, -3, 5, 6, '#ffdd56');
    r(-1, -3, 3, 4, '#ffffdf');
  }
}

const paths = {
  edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  undo: 'M9 4 3 10l6 6M3 10h12a5 5 0 0 1 0 10h-3',
  redo: 'M15 4l6 6-6 6m6-6H9a5 5 0 0 0 0 10h3',
  aim: 'M12 2v5m0 10v5M2 12h5m10 0h5 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  chart: 'M4 20V10m7 10V4m7 16v-7M2 20h20',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  flag: 'M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0',
  settings: 'M3 6h5m4 0h9M3 18h9m4 0h5M3 12h12m4 0h2M8 4h4v4H8zM15 10h4v4h-4zM12 16h4v4h-4z',
  play: 'M6 4v16l13-8z',
  pause: 'M5 4h5v16H5zM14 4h5v16h-5z',
  next: 'M5 5v14l10-7zM19 5v14',
  reset: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  terminal: 'M4 6l6 6-6 6m9 0h7',
  close: 'M5 5l14 14M19 5L5 19',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  heart: 'M2 5h3V2h5v3h4V2h5v3h3v8h-3v3h-3v3h-3v3h-2v-3H8v-3H5v-3H2z',
};
export function icon(name) {
  const filled = ['play', 'pause', 'heart'].includes(name);
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="${filled ? 0 : 1.8}"><path d="${paths[name]}"/></svg>`;
}
