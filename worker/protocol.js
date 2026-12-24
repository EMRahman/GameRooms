import { validLine } from '../public/dots-rules.js';
import { validDrop } from '../public/fourfold-rules.js';
import { GO_SIZES, goMoveData } from '../public/go-rules.js';
import { MEMORY_LEVELS, validFlip } from '../public/memory-rules.js';
import { ROUND_CHOICES } from '../public/landlord-rules.js';
import { ROUND_CHOICES as CONQUEST_ROUNDS } from '../public/conquest-rules.js';
import { THEME_IDS, DEFAULT_THEME, MIN_PLAYERS, MAX_PLAYERS } from '../public/nightfall-rules.js';
import { CAPTIONS, MIN_PLAYERS as MIN_TELLERS, MAX_PLAYERS as MAX_TELLERS } from './smuggled-truths.js';
import { MAP_IDS, DEFAULT_MAP } from '../public/iron-routes-rules.js';

import { authoritative } from './authoritative.js';

export const defaultGame = 'dots_and_boxes';
// Lifetime moves and chat messages per room. Server-run games overwrite one stored state
// instead of adding a row per move, so they get a larger allowance.
export const messageLimit = game => authoritative[game] ? 4000 : 2000;
export const maxSeats = game => ({ memory_match: 5, iron_routes: 5, landlord: 6, conquest: 6, nightfall: MAX_PLAYERS, smuggled_truths: MAX_TELLERS })[game] ?? 2;
export const minSeats = (game, options) => {
  if (game === 'smuggled_truths') return MIN_TELLERS;
  if (game !== 'nightfall') return 2;
  // A lone attacker would know the only other pack member is the Angel.
  return options?.angel ? 7 : MIN_PLAYERS;
};
export const clientIdValid = id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);

export function roomOptions(game, options) {
  if (game === 'fourfold' || game === 'northstar') return {};
  if (game === 'iron_routes') {
    const map = options?.map ?? DEFAULT_MAP;
    return MAP_IDS.includes(map) ? { map } : null;
  }
  if (game === 'landlord') {
    const rounds = options?.rounds ?? 25;
    return ROUND_CHOICES.includes(rounds) ? { rounds } : null;
  }
  if (game === 'conquest') {
    const rounds = options?.rounds ?? 20;
    return CONQUEST_ROUNDS.includes(rounds) ? { rounds } : null;
  }
  if (game === 'nightfall') {
    const theme = options?.theme ?? DEFAULT_THEME;
    if (!THEME_IDS.includes(theme)) return null;
    const settings = { theme };
    for (const role of ['seer', 'doctor', 'angel']) {
      if (options?.[role] === undefined) continue;
      if (typeof options[role] !== 'boolean') return null;
      settings[role] = options[role];
    }
    return settings;
  }
  if (game === 'smuggled_truths') {
    const captions = options?.captions ?? CAPTIONS[0];
    return CAPTIONS.includes(captions) ? { captions } : null;
  }
  if (game === 'memory_match') {
    const level = options?.level ?? 'easy';
    return typeof level === 'string' && Object.hasOwn(MEMORY_LEVELS, level) ? { level } : null;
  }
  if (game === 'go') {
    const size = options?.size ?? GO_SIZES[0];
    return GO_SIZES.includes(size) ? { size } : null;
  }
  if (game !== defaultGame) return null;
  const size = options?.size ?? 4;
  return [4, 5, 6].includes(size) ? { size } : null;
}

export function roomMove(game, options, move) {
  if (game === 'memory_match') return validFlip(options.level, move) ? { card: move.card } : null;
  if (game === 'go') return goMoveData(options.size, move);
  if (game === 'fourfold') return validDrop(move) ? { col: move.col } : null;
  if (!validLine(options.size, move)) return null;
  const { axis, row, col } = move;
  return { axis, row, col };
}
