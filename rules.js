export const TURN_LIMIT = 100;
export const MAX_BATCH_SIZE = 100;
export const FAILURE_LIMIT = 3;
export const TIMEOUT_SECONDS = 30;
// Bump when a change makes new scores incomparable with old ones, such as a
// change to the prompt, action menu, turn rules or scoring.
export const PROTOCOL_VERSION = 2;
// The only failure attributed to the model. All others come from its endpoint.
export const INVALID_ACTION = 'Invalid action';

export const SIDE_NAMES = ['Blue', 'Orange'];
export const DIRECTIONS = ['N', 'E', 'S', 'W'];
export const STRATEGIES = { attack: 'Attack', defense: 'Defense' };
export const GUARD_ID = 'guard';
export const SCRIPTED_PILOTS = [
  { id: 'attack', name: 'Vanguard' },
  { id: GUARD_ID, name: 'Sentinel' },
];
// Picks at random from the menu a model would get, as a floor to compare against.
export const RANDOM_PILOT = { id: 'random', name: 'Wildcard' };
export const LOCAL_PILOTS = [...SCRIPTED_PILOTS, RANDOM_PILOT];
