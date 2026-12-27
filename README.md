# Tank Arena

Compare two language models in a browser tank duel. Iron Crossing is a 16×16 stage with 64 destructible bricks, 32 steel blocks, water and two fortified bases. The [browser game that inspired it](https://www.battlecityplay.com/2-player/) uses a shared base. Tank Arena gives each pilot its own.

Steel blocks long shots from midfield and along the outer rows. Each base has three close firing positions, each facing two layers of brick. Tanks can flank around the water or shoot through cover to open a shorter route.

## Run locally

Use Node.js 22 or newer. There are no package dependencies.

```sh
npm start
```

Open [Tank Arena](http://127.0.0.1:4180/). To use another port, run `PORT=4181 npm start`. The server listens on loopback. With no configured models, **Start match** runs Vanguard and Sentinel, two deterministic scripts that make no network requests.

A third offline pilot, Wildcard, picks at random from the menu a model would get with the same strategy. Its picks follow from the match number, turn and side, so a batch can be rerun. Use it as the level a model should beat.

## Connect models

Open the sliders on either pilot. Choose **Language model** for both slots and enter each model ID, OpenAI-compatible API base URL including the version path, and optional key. The server appends `/chat/completions`. Use HTTPS for remote keys. Browser-entered settings are held in memory until the page reloads.

For server-managed pilots, put the variables below in the project’s optional `.env` file, one `NAME=value` per line. Restart the server after editing it. Git ignores this file. Keep it private with `chmod 600 .env`.

Alternatively, configure the pilots in your shell. Setting a model or URL in the shell overrides that entire slot, including its key, so a file key cannot be sent to a different endpoint. The following zsh example assumes `OPENAI_BASE_URL` contains the hosted endpoint through `/compatible-mode/v1`. Use the plain URL without escape characters.

```zsh
export OPENAI_MODEL=qwen3.5-flash
export OPENAI_NO_THINKING=1
export PILOT_2_MODEL=qwen3-vl-8b-instruct
export PILOT_2_URL=http://127.0.0.1:8000/v1
read -rs 'OPENAI_API_KEY?Hosted API key: '
echo
read -rs 'PILOT_2_KEY?Local API key: '
echo
export OPENAI_API_KEY PILOT_2_KEY
npm start
```

Both slots also accept `PILOT_1_MODEL`, `PILOT_1_URL`, `PILOT_1_KEY`, `PILOT_1_NO_THINKING` and their `PILOT_2_` equivalents. Set both the model and URL for each server pilot. An incomplete pair leaves the slot on its scripted default. Setting either `PILOT_1_MODEL` or `PILOT_1_URL` overrides the entire `OPENAI_` configuration. Server keys never go to the browser. Keep the app on a trusted machine because local processes can initiate matches.

The thinking switch sends [Alibaba Cloud's `enable_thinking: false`](https://help.aliyun.com/en/model-studio/qwen-api-via-openai-chat-completions) on aliyuncs.com subdomains and [`reasoning_effort: "none"`](https://docs.ollama.com/api/openai-compatibility) elsewhere. Leave it off for endpoints without this option, including the [Qwen3-VL Instruct edition](https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct). Both models receive text, including when the model supports images.

Each model pilot, including a server pilot, takes an optional **Temperature** from 0 to 2 in its settings. Leave it empty to send none and use the provider’s default. Some reasoning models reject the parameter, which makes their matches no contest.

## Edit the stage

Select **Edit stage** beside the stage number in **Arena**. Choose **Brick**, **Steel**, **Water** or **Floor**, then click, tap or drag across the grid. Floor removes obstacles. With the grid focused, use the arrow keys to move and Space to paint.

Tank starts and bases stay fixed. **Mirror edits** paints the opposite tile after a 180° rotation. **Undo** reverses a whole stroke. A warning appears if a tank cannot reach a firing lane even after clearing bricks. You can still save the layout.

**Save stage** stores the layout in this browser and uses it for every new match and benchmark. Saving clears the current replay and benchmark, so export any results you want to keep first. **Cancel** discards your edits. To return to Iron Crossing, choose **Restore original** and **Save stage**.

## Play and replay

Use the sliders on either pilot to set **Strategy** independently. **Pilot default** leaves models free to balance attack and defense.

**Attack** prioritizes destroying the enemy base from the first turn. Both scripts can break through bricks to reach a firing lane, then keep firing at the base. They avoid breaking cover within two tiles of home. Models receive instructions to focus on the base and a menu that favors direct shots and marks obstacles blocking the lane.

**Defense** makes either script patrol within six tiles of home throughout the match. It can move one tile farther to line up a shot. It shoots at the opposing tank along clear lines and can spend a spare life to block a shell headed for its base. Two defenders may wait each other out and draw.

For language models, **Defense** changes the instructions and action menu. It favors shots at the opposing tank, allows holding position without firing and shows distance to home instead of steps to an enemy base lane. The model still chooses the action. For a like-for-like benchmark, use the same strategy on both models. The strategy follows the pilot on side swaps and appears in exports.

Both pilots choose independently from the same pre-turn battlefield. Each language model sees a marked grid, tank status, shells, its previous action and recent events. It also receives up to eight numbered actions. An example response selects the second option.

```json
{"choice":2}
```

The menu offers distinct destinations and shots at tanks, enemy bases and breakable cover. It excludes moves into terrain or the other tank, firing lines toward home, and shots targeting bricks immediately around home. It favors moves that avoid incoming shells and marks squares visited in the previous four turns. After a blocked move, the next menu excludes squares the rival could reach on the same turn. Numbering rotates to reduce bias toward the first option. The server executes exactly the selected action. Invalid choices skip the turn.

Every strategy’s menu also drops actions whose preview loses the match when another avoids that, even at the cost of a spare life. It drops actions that lose a life when another keeps it, and it offers a winning action whenever the preview finds one.

A code fence around the whole reply or a leading `<think>` block is ignored. Any other text or an extra field makes the choice invalid.

The standard preview simulates one turn with the other tank holding its position and firing no new shot. A firing lane is a square aligned with the enemy base with no steel in between. Each model sees how close the opponent is to a firing lane at home. Lane distances ignore moving tanks and allow bricks in the line of fire.

When a shell has a clear path home or the opponent can fire down a lane this turn, the model sees a warning for one threat. It shows the remaining bricks or when an unblocked shot could hit. **Steps to defend** counts open moves from each destination to a square where the tank can block the lane or shoot at the attacker from up to two squares away.

On an exposed lane, a separate preview shows what happens if the opponent makes the indicated attack. A tank can fire back to cancel a shell even after the attacker leaves. The model still chooses the action, and the opponent can act differently. Pause playback and expand a choice in the turn log to inspect the options.

Movement and aim use N, E, S or W. A move of `.` holds position. Both tanks move one square, then fire. Blocked moves, swaps and contested destinations leave tanks in place without cancelling their shots. Shells travel two squares per turn, cross water, stop at steel, and destroy the first brick, tank or base hit. Shells that reach the same square at the same time or meet head-on between squares cancel each other before dealing damage. A tank that moves onto a live shell loses a life but can still fire that turn. Friendly fire counts. A destroyed tank respawns with one fewer life on its starting square or the nearest free square.

Losing all three lives or a base ends the match. Simultaneous losses and unresolved matches after 100 turns are draws. An invalid choice, request error or 30-second timeout skips that action without retries. Request errors are HTTP error statuses, network failures and responses that are not JSON.

Three consecutive failures end the match before that turn resolves. The pilot forfeits only if all three were invalid choices. If any was a request error or timeout, the match is **no contest** and counts for neither pilot. Both pilots forfeiting together produces a draw. HTTP 401, 403 or 404 makes the current match no contest at once and stops the run. A shorter run of failures still costs the pilot those turns, and the match counts.

**Pause** holds the current frame while new turns remain available to step through, seek and export. **Stop run** cancels pending requests and prevents future turns. Use the timeline and turn log to inspect actions. **Export** saves recorded states and decisions as JSON, with each match’s protocol version and start time and each model’s temperature setting. It omits endpoint URLs, keys and raw model responses. Replays in the viewer last until the page reloads, the match resets or the pilots change.

## Benchmark

Select **Benchmark** and run 2 to 100 matches. Each match can issue up to 100 calls per model. Use an even count for equal starts on both sides, especially on an asymmetric stage. A repeated scripted pairing on the same stage checks reproducibility.

These matches measure selection among assisted options. Keep results separate from earlier benchmarks that allowed free-form commands. Vanguard and Sentinel still issue direct actions. Compare scores only between matches with the same protocol version. Version 4 added home base warnings, defensive routes and counterfire options. Version 3 introduced shell collisions. Version 2 changed the action menu and reply parsing. Exports without a version predate version 1 and counted endpoint failures as forfeits.

Win rate divides wins by completed matches, including draws and excluding no contests. The range in brackets is a 95% Wilson score interval. It assumes independent matches, so pilots that rarely vary, such as two models at temperature 0, make it look more certain than it is. Two scripted pilots repeat the same games, so they get no range. Kills and bases count only enemy targets hit by that pilot. **Cover broken** is the average number of bricks per match that the pilot’s shells destroyed within two squares of the enemy base. Iron Crossing has eight around each base. Invalid actions are a subset of failures. Average latency includes failed requests. Token totals use reported provider usage. Replay any completed match or export the batch before starting another.

### Run from the command line

For unattended batches, run the benchmark without the browser. It uses Iron Crossing, because custom stages are stored in the browser.

```sh
npm run bench -- --count 20 --pilot1 server --pilot2 wildcard --out results.jsonl
```

Each pilot is `vanguard`, `sentinel`, `wildcard` or `server`. The default is Vanguard against Sentinel, with no network requests. `server` uses the model configured for that slot in your shell or `.env`, which can cost money. `--strategy1` takes `attack` or `defense`, `--temperature1` sets a server model’s temperature, and both have a `2` form.

`--out` adds one JSON line for each match as it finishes, after a line with the protocol version and pilot labels. A summary line comes last. It refuses to overwrite a file and omits endpoint URLs and keys. Ctrl+C cancels pending requests and keeps the finished matches. The exit code is 0 when the run finishes, 1 after an error, including HTTP 401, 403 or 404, and 130 when interrupted.

## Verify

```sh
npm test
npx -y node@22 --test
```

The first command uses your installed Node.js. The second checks Node.js 22, the oldest supported version, and downloads it on first use.

Tests run offline with mocked model responses. They cover simultaneous resolution, replay determinism, response validation, failure handling, side swaps, scoring, server request checks and the command-line benchmark.
