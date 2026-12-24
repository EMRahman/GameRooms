import { TOPICS } from './smuggled-truths-topics.js';

// Players take turns to read out a talk that is mostly lies. Everyone else buzzes when they think
// they have heard one of the truths in it, and the speaker scores for each truth that gets past them.
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
// When listeners see a statement in writing: once the speaker has moved past it, or as it is read out.
export const CAPTIONS = ['after', 'live'];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const playerAt = (state, seat) => state.players.find(player => player.seat === seat && !player.left);
const script = state => TOPICS[state.topic].script;
const isTruth = statement => Boolean(statement.source);
const truthCount = state => script(state).filter(isTruth).length;
const foundCount = state => Object.values(state.calls).filter(call => call.truth).length;

// `last` is the state of the room's previous game, so a rematch starts with topics nobody has heard.
export function makeSmuggledTruths(seats, { captions = CAPTIONS[0] } = {}, names = [], last) {
  // Oldest first, so once every topic has been heard, the ones heard longest ago come back first.
  const heard = (last?.heard ?? []).filter(id => TOPICS[id]);
  const fresh = shuffle(Object.keys(TOPICS).filter(id => !heard.includes(id)));
  const state = {
    captions,
    players: seats.map((seat, index) => ({ seat, name: names[index] ?? `Player ${seat + 1}`, score: 0, smuggled: 0, caught: 0, wrong: 0, left: false })),
    order: shuffle([...seats]), deck: [...fresh, ...heard], heard,
    talk: -1, over: null,
  };
  beginTalk(state, 0);
  return state;
}

function beginTalk(state, talk) {
  Object.assign(state, { talk, phase: 'ready', topic: state.deck.shift(), line: 0, calls: {}, smuggled: null });
}

const speakerOf = state => state.order[state.talk];
const nextTalk = state => state.order.findIndex((seat, index) => index > state.talk && playerAt(state, seat));

function finish(state, reason) {
  const active = state.players.filter(player => !player.left);
  const best = Math.max(...active.map(player => player.score));
  state.over = { reason, winners: active.filter(player => player.score === best).map(player => player.seat) };
}

// The talk is over: every truth that was read out and not caught scores for the speaker.
function reveal(state) {
  const speaker = playerAt(state, speakerOf(state));
  state.smuggled = script(state).filter((statement, index) => isTruth(statement) && index < state.line && !state.calls[index]).length;
  speaker.score += state.smuggled;
  speaker.smuggled += state.smuggled;
  state.phase = 'recap';
  if (nextTalk(state) < 0) finish(state, 'won');
}

// Drops the talk in progress. Points already won or lost by buzzing stand, and nothing counts as smuggled.
function abandon(state) {
  const next = nextTalk(state);
  if (next >= 0) return beginTalk(state, next);
  Object.assign(state, { phase: 'recap', topic: null });
  finish(state, 'won');
}

export function applySmuggledTruths(state, seat, move, { host = false } = {}) {
  // A move names the talk it was made in, so a late tap cannot act on the next one.
  if (state.over || !move || typeof move !== 'object' || move.talk !== state.talk) return false;
  const player = playerAt(state, seat);
  const speaking = Boolean(player) && seat === speakerOf(state);
  switch (move.action) {
    case 'start':
      if (!speaking || state.phase !== 'ready') return false;
      state.phase = 'talk';
      state.heard = [...state.heard.filter(id => id !== state.topic), state.topic];
      return true;
    case 'next':
      if (!speaking || state.phase !== 'talk' || move.line !== state.line) return false;
      state.line++;
      if (state.line === script(state).length) reveal(state);
      return true;
    case 'buzz': {
      const { line } = move;
      // The statement before stays open too, for a buzz that the speaker has just talked past.
      if (!player || speaking || state.phase !== 'talk' || !Number.isInteger(line) || line < 0 ||
          (line !== state.line && line !== state.line - 1)) return false;
      // Somebody else got there first. That is no mistake, so it is accepted and changes nothing.
      if (state.calls[line]) return true;
      const truth = isTruth(script(state)[line]);
      state.calls[line] = { seat, truth };
      state.latest = { talk: state.talk, line };
      player.score += truth ? 1 : -1;
      player[truth ? 'caught' : 'wrong']++;
      // With every truth found, there is nothing left to listen for.
      if (foundCount(state) === truthCount(state)) {
        state.line++;
        reveal(state);
      }
      return true;
    }
    case 'continue': {
      const next = nextTalk(state);
      if (state.phase !== 'recap' || !(host || seat === state.order[next])) return false;
      beginTalk(state, next);
      return true;
    }
    case 'skip':
      if (!host || state.phase === 'recap') return false;
      abandon(state);
      return true;
    default:
      return false;
  }
}

// Takes a player out so the others can carry on. If they were speaking, their talk is dropped.
export function departSmuggledTruths(state, seat) {
  const player = playerAt(state, seat);
  if (!player || state.over) return;
  const speaking = seat === speakerOf(state);
  player.left = true;
  if (state.players.filter(item => !item.left).length < 2) {
    if (state.phase !== 'recap') Object.assign(state, { phase: 'recap', topic: null });
    finish(state, 'left');
  } else if (speaking && state.phase !== 'recap') abandon(state);
  else if (state.phase === 'recap' && nextTalk(state) < 0) finish(state, 'won');
}

// Scores the game as it stands.
export function endSmuggledTruths(state) {
  if (state.over) return;
  if (state.phase !== 'recap') Object.assign(state, { phase: 'recap', topic: null });
  finish(state, 'limit');
}

export function smuggledTruthsView(state, seat) {
  const { phase, talk, line, calls, over, captions, topic } = state;
  const turn = speakerOf(state);
  const player = playerAt(state, seat);
  const next = over ? undefined : state.order[nextTalk(state)];
  const view = {
    phase, talk, turn, next, over, captions,
    talks: state.order.filter((item, index) => index <= talk || playerAt(state, item)).length,
    players: state.players.map(({ seat, name, score, smuggled, caught, wrong, left }) => ({ seat, name, score, smuggled, caught, wrong, left })),
    order: state.order,
    me: player && { seat },
  };
  if (!topic) return view;
  const { title, about } = TOPICS[topic];
  const statements = script(state);
  const speaking = Boolean(player) && seat === turn;
  Object.assign(view, {
    title, about, line, lines: statements.length, truths: truthCount(state), found: foundCount(state), smuggled: state.smuggled,
    latest: state.latest?.talk === talk ? state.latest.line : null,
  });
  // What has been said so far. Whether it was true stays secret until somebody calls it, or the talk is over.
  view.said = phase === 'ready' ? [] : statements.flatMap((statement, index) => {
    const call = calls[index];
    if (index > line || (phase === 'recap' && index === line)) return [];
    const shown = index < line || call || captions === 'live';
    if (!shown) return [];
    const known = call || phase === 'recap';
    return [{
      line: index, text: statement.text, by: call?.seat,
      ...(known && { truth: isTruth(statement) }),
      ...(phase === 'recap' && statement.source && { source: statement.source }),
    }];
  });
  // Only the speaker is sent the script.
  if (speaking && phase !== 'recap') view.script = statements.map(statement => ({ text: statement.text, truth: isTruth(statement) }));
  return view;
}
