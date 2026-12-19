# Tank Arena

## Preserve fair comparisons

- Before changing turn timing, observations or victory conditions, read [the duel design decision](docs/adr/0001-compare-pilots-in-simultaneous-duels.md). Use [the glossary](CONTEXT.md) when naming game concepts.
- Keep `engine.js` deterministic. Both pilots choose from the same pre-turn state. Resolving their actions must leave earlier replay frames unchanged.
- When changing a rule, check the model instructions in `pilots.js`, the game rules in `public/index.html` and [the README](README.md#play-and-replay) for agreement.
- In `matches.js`, game state is indexed by side and cumulative scores by pilot. Use `order[side]` to attribute results after a side swap. Test both assignments. A win by friendly fire earns no enemy kill or base destruction.

## Verify changes

- Run `npm test` for code changes. Keep automated tests offline by mocking provider responses.
- For viewer changes, run `npm start` and select **Vanguard** and **Sentinel** before starting a match. Server presets can default to paid models. Check the affected controls and replay, including the second match of a batch when changing side labels or scores.
- Use live endpoints only for requested model runs. **Pause** stops playback while requests continue. Use **Stop run** to cancel inference requests.
- When changing provider setup, follow [Connect models](README.md#connect-models). Keep server keys bound to their configured endpoints. Exclude credentials from source, logs, fixtures and exports.
