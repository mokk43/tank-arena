# Tank Arena

Tank Arena tests how two language models play a tank game.

## Language

**Pilot**:
A player controlling one tank and defending its own base. A pilot can be a language model, a scripted opponent or a random baseline.
_Avoid_: Bot, controller

**Random baseline**:
A pilot that picks at random from the options a language model would get. It marks the level a model should beat.
_Avoid_: Random bot, dummy

**Cover**:
The bricks within two squares of a base.
_Avoid_: Wall, fortification

**Match**:
A head-to-head contest between two pilots on one stage.
_Avoid_: Game, round

**Stage**:
The battlefield layout and starting positions of both tanks and bases.
_Avoid_: Map, level

**Turn**:
One simultaneous decision by both pilots from the same battlefield state.
_Avoid_: Tick, round

**Observation**:
The text grid, coordinates and tank status available to a pilot at the start of a turn.
_Avoid_: Screenshot, view

**Replay**:
A record of a match that lets a spectator revisit each turn and both pilots’ decisions.
_Avoid_: Recording

**Batch**:
A group of matches run automatically to compare two pilots.
_Avoid_: Tournament

**Action**:
A combination of movement, aim and whether to fire for one turn.
_Avoid_: Command, move

**Choice**:
A pilot’s selection of a numbered action from the options presented for the current turn.
_Avoid_: Strategy, plan

**Firing lane**:
A square aligned with the enemy base with no steel in the way. Bricks in the lane may still need to be cleared.

**Forfeit**:
A loss triggered by three consecutive invalid choices from one pilot. Both pilots forfeiting on the same turn produces a draw.
_Avoid_: Disqualification

**No contest**:
A match that counts for neither pilot because a pilot’s endpoint failed.
_Avoid_: Void match, draw
