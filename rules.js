export const TURN_LIMIT = 100;
export const MAX_BATCH_SIZE = 100;
export const FAILURE_LIMIT = 3;
export const TIMEOUT_SECONDS = 30;

export const SIDE_NAMES = ['Blue', 'Orange'];
export const DIRECTIONS = ['N', 'E', 'S', 'W'];
export const STRATEGIES = { attack: 'Attack', defense: 'Defense' };
export const GUARD_ID = 'guard';
export const SCRIPTED_PILOTS = [
  { id: 'attack', name: 'Vanguard' },
  { id: GUARD_ID, name: 'Sentinel' },
];
