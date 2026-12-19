# Code Review — Tank Arena

- **Fixed point:** `HEAD` (`10586e9`, `Initial commit`) vs. current working tree (uncommitted changes)
- **Standards sources:** `AGENTS.md`, `CONTEXT.md`, Fowler smell baseline (*Refactoring*, ch. 3)
- **Spec sources:** `README.md`, `CONTEXT.md`, `docs/adr/0001-compare-pilots-in-simultaneous-duels.md`
- **Issue tracker:** `docs/agents/issue-tracker.md` is missing (run `/setup-matt-pocock-skills` to configure issue-tracker integration)
- **Test run:** `npm test` passes (20/20 tests)

---

## Standards

### Documented-Standard Violations (Hard)

1. **`CONTEXT.md` (Match — _Avoid_: Game) & `AGENTS.md` (use glossary when naming game concepts)**
   - `matches.js:42,46,68,77`: `for (let game = 1; game <= count; game++)` and yielded events `{ type: 'start'|'turn'|'score', game, ... }` use `game` for a match index.
   - `public/app.js:322`: `completed = event.game;` propagates that field name.
   - **Fix:** Rename `game` to `match`. *(Note: "Game rules" in `public/index.html:27,117` is explicitly endorsed by `AGENTS.md`.)*

2. **`AGENTS.md` (`matches.js` — "Use `order[side]` to attribute results after a side swap. Test both assignments.")**
   - `test/matches.test.js:15-58`: The 2-match side-swap test only exercises forfeits (`kills` and `bases` remain `0`).
   - `test/matches.test.js:60-76`: The friendly-fire base test runs only `count: 1` (`[0, 1]`).
   - **Fix:** Add side-swap test coverage for enemy `kills` and `bases` attribution (`matches.js:74-75`) across both `[0, 1]` and `[1, 0]` assignments.

*(All other `AGENTS.md` rules—`engine.js` determinism and replay-frame immutability, offline mocked tests, server-bound keys, and credential-free exports/errors—are satisfied.)*

### Baseline Smells (Judgement Calls)

- **Possible Divergent Change**
  - `public/app.js:1-420`: Combines icon rendering, Arena replay playback, pilot config modal, Benchmark scoring, NDJSON streaming, export, and canvas animation in one module.
  - `pilots.js:1-146`: Mixes LLM HTTP/prompt/response parsing (`decide`, `observation`, `parseAction`) with scripted BFS AI (`scriptedAction`, `aimAt`).
- **Possible Mysterious Name**
  - `public/index.html:175` & `public/app.js:211,234`: `.fast` (`$('.fast', field).checked`) actually controls `noThinking`.
  - `pilots.js:11,44,105`: Parameter `index` means battlefield `side` (ambiguous alongside pilot `id` in `matches.js`).
  - `matches.js:34`: `reported` in `newStats()` obscures that it counts token-reporting calls.
- **Possible Primitive Obsession / Shotgun Surgery**
  - Scripted pilot IDs (`'attack'`/`'guard'`) and display names (`'Vanguard'`/`'Sentinel'`) are raw strings scattered across `matches.js:8`, `pilots.js:111`, `public/index.html:165-166`, and `public/app.js:41,43,228`.
  - Turn limit `100` is duplicated as a bare literal across `engine.js:135`, `pilots.js:4,19`, `public/app.js:112,254`, and `public/index.html:52,123,143`.
- **Possible Duplicated Code**
  - `public/art.js:76,219`: `ctx.rotate((['N', 'E', 'S', 'W'].indexOf(...) * Math.PI) / 2)` is repeated for tanks and shells.
  - `engine.js:20` (`names = ['Blue', 'Orange']`) and `public/app.js:44` (`sides = ['Blue', 'Orange']`).

*(Suppressed: numeric side/pilot indexing `0`/`1` and `order[side]` are endorsed by `AGENTS.md`.)*

---

## Spec

**Winning & scoring audit:** Audited `engine.js:64-155`, `matches.js:36-83`, and `public/app.js:57-86,116-149,244-298`. Base loss, 3-life elimination, simultaneous defeat, turn-100 draw, 3-failure forfeit before resolution, simultaneous-forfeit draw, friendly-fire exclusion from enemy kills/bases, and side-swap scoring all match the spec. Self-base destruction properly loses the match (`engine.js:76-91,122-127`).

### (a) Missing or partial requirements

1. **Base-defense / self-base loss condition omitted from model prompt**
   - Spec (`docs/adr/0001-compare-pilots-in-simultaneous-duels.md:3`, `CONTEXT.md:8`, `README.md:45`): *"Each pilot instead defends its own base"*; *"Losing all three lives or a base ends the match."*
   - `pilots.js:4,7`: States *"Win by destroying the enemy base or taking all three enemy lives"* and *"The first brick, tank or base hit is destroyed, even your own"*, but never tells the model to defend its own base or that losing/destroying its own base loses the match.

2. **Forfeit rules missing or incomplete in model prompt and viewer rules**
   - Spec (`README.md:45`, `CONTEXT.md:39-41`): *"Three consecutive failures forfeit before that turn resolves. Both pilots forfeiting together produces a draw."*
   - `pilots.js:4-8`: Model prompt omits invalid-action skipping and the 3-failure forfeit rule entirely.
   - `public/index.html:143-145`: Viewer rules omit that forfeit triggers before turn resolution and that simultaneous forfeit produces a draw.

3. **Respawn location and shell-crossing omitted in model prompt and viewer rules**
   - Spec (`README.md:43`): *"Shells travel two squares per turn, cross water and one another... A destroyed tank respawns with one fewer life on its starting square or the nearest free square."*
   - `pilots.js:7` and `public/index.html:129-130`: Omit respawn location (starting square or nearest free square).
   - `public/index.html:138-140`: Omits that shells cross one another.

### (b) Scope creep (unasked-for behaviour)

- No material scope creep; UI, benchmark, export, and scripted pilots align with `README.md` and ADR 0001.
- Minor spec-doc gap: `engine.js:138-142` and `pilots.js:7` allow a tank moving onto a live shell to still fire on that turn, which is unstated in `README.md:43`.

### (c) Implemented but looks wrong

1. **Paused live match freezes timeline, step, and export controls**
   - Spec (`README.md:47`): *"**Pause** freezes playback only... Use the timeline and turn log to inspect actions."*
   - `public/app.js:331-334`: When `playing` is `false` during a live single match, `receive()` appends incoming frames without calling `render()`. `#seek.max`, `#seek.disabled`, `#next.disabled`, and `#download.hidden` remain stale until unpausing or match end, preventing timeline inspection of newly arrived turns while paused.

2. **Incomplete `PILOT_*` preset causes runtime HTTP 400**
   - Spec (`README.md:29`): *"Both slots also accept `PILOT_1_MODEL`, `PILOT_1_URL`, `PILOT_1_KEY`, `PILOT_1_NO_THINKING` and their `PILOT_2_` equivalents. An explicit pilot 1 configuration takes precedence over the `OPENAI_` variables."*
   - `server.js:16-24`: Unlike `OPENAI_` (`server.js:8`), `PILOT_${id}_URL` is not checked alongside `PILOT_${id}_MODEL`. Setting `PILOT_*_MODEL` without `PILOT_*_URL` registers a broken preset (`baseURL: undefined`) that fails `/api/run` with HTTP 400.

---

## Summary

- **Standards:** 2 hard violations + 4 baseline smell groups — worst: glossary breach using `game` instead of `match` (`matches.js:42-77`, `public/app.js:322`) and untested side-swap `kills`/`bases` attribution (`test/matches.test.js:15-76`).
- **Spec:** 5 findings (3 missing/partial, 2 wrong) + 1 minor doc gap — worst: pausing a live single match leaves timeline/step/export controls stale (`public/app.js:331-334`) and missing base-defense/self-loss instruction in the model prompt (`pilots.js:4-7`).

---

## Root Cause Analysis: Why `qwen3.5-flash` and `qwen3-8B VL` Repeat Moves & Destroy Their Own Base

While the game engine's win/loss logic itself matches the spec, four design factors in `pilots.js` cause smaller or non-thinking LLMs to loop and self-destruct:

1. **Missing loss/defense objective in system prompt (`pilots.js:4-7`):** The prompt tells the model how to win and mentions friendly fire, but never explicitly instructs it to protect its own base or warns that destroying its own base immediately loses the match.
2. **Completely stateless turns (`pilots.js:68-71`):** Every request sends only `[system: rules, user: observation(state, index)]` with no history of prior turns, previous actions, or `state.events` (e.g., `Blue move blocked`). When a move is blocked or changes nothing, the next prompt is identical apart from `Turn N/100`, locking models into repeating the exact same action.
3. **Tanks, bases, and shells are not drawn on the ASCII grid (`pilots.js:10-25`):** `observation()` renders only raw terrain (`.`/`#`/`X`/`~`). Both tanks and both bases appear as `.` on the 13×13 grid and are listed only as `(x,y)` coordinates above it. Small VLMs (`qwen3-8B VL`) and non-thinking models (`qwen3.5-flash` with `OPENAI_NO_THINKING=1`) struggle to align coordinates onto an unmarked dot grid without reasoning tokens.
4. **Friendly-fire trap beside spawn (`engine.js:1-31`):** Blue spawns at `(4,11)` right next to its own brick-walled base at `(6,12)`. Firing East from `(4,12)` or South from `(6,10)` breaks one brick and then destroys its own base; without grid entity markers or directional safety cues, models routinely misread coordinates and shoot their own base.
