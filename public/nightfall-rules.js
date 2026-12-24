// Nightfall: a group deduction game told as Werewolf or Mafia. The server owns this state;
// each phone only ever receives nightfallView() for its own seat.
//
// Phases: reveal -> night -> day -> vote -> verdict -> night ... until one side has won.
// Everyone closes their eyes at night, and `turn` names the one role that is awake.
// Role names here are neutral. The board gives them their Werewolf or Mafia names.

export const THEME_IDS = ['werewolf', 'mafia'];
export const DEFAULT_THEME = 'werewolf';
const NIGHT_TURNS = ['killer', 'seer', 'doctor'];
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 16;
export const NOBODY = -1;
export const WHISPER_LENGTH = 120;
const WHISPERS_KEPT = 40;

export const killerCount = players => players <= 6 ? 1 : players <= 10 ? 2 : players <= 14 ? 3 : 4;

function randomIndex(length) {
  return Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * length);
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function makeNightfall(seats, { theme = DEFAULT_THEME, seer = true, doctor = true, angel = false } = {}, names = []) {
  const roles = Array(killerCount(seats.length)).fill('killer');
  if (seer) roles.push('seer');
  if (doctor) roles.push('doctor');
  if (angel) roles.push('angel');
  while (roles.length < seats.length) roles.push('citizen');
  shuffle(roles);
  return {
    theme, phase: 'reveal', day: 0,
    players: seats.map((seat, index) => ({ seat, name: names[index] ?? `Player ${seat + 1}`, role: roles[index], alive: true, out: null })),
    picks: {}, locked: [], settled: [], whispers: [],
    guarded: null, checks: [], report: null, over: null,
  };
}

// The two games open differently. In the original Mafia the first night is only for the family to meet, and
// nobody goes. In Werewolf the pack strikes from the first night. Takes a state or a view, by night or on the day after.
export const isQuietNight = ({ theme, day }) => theme === 'mafia' && day === 1;

const find = (state, seat) => state.players.find(player => player.seat === seat);
const living = state => state.players.filter(player => player.alive);
export const nightRole = role => role === 'angel' ? 'killer' : role;
const packMembers = state => living(state).filter(player => nightRole(player.role) === 'killer');
// Who has locked in at least once this phase. Changing a night choice unlocks it, and once everyone
// has locked in it is a split pack that does so. Phones are shown this, never `locked`, and at night
// only whether anyone is missing: the pack talks before it agrees, so the last names would be the killers.
// A round that was already running when this was added has no list yet.
const settled = state => state.settled ?? state.locked;

function enter(state, phase) {
  state.phase = phase;
  state.picks = {};
  state.locked = [];
  state.settled = [];
  state.whispers = [];
  delete state.turn;
  // `after` is the last turn taken, so the morning can tell that role to close its eyes.
  if (phase !== 'day') delete state.after;
  if (phase === 'night') {
    state.day++;
    state.report = null;
    state.turn = turnAfter(state);
  }
}

// The next role to wake, if any. A role that is out was named when it went, so skipping it gives nothing away.
// The doctor has nothing to do on a quiet night.
function turnAfter(state, turn) {
  return NIGHT_TURNS.slice(NIGHT_TURNS.indexOf(turn) + 1).find(role => !(role === 'doctor' && isQuietNight(state)) &&
    living(state).some(player => nightRole(player.role) === role && !state.locked.includes(player.seat)));
}

// Whose choice the game is waiting on: everyone living, or only the role whose turn it is.
const due = state => living(state).filter(player => !state.turn || nightRole(player.role) === state.turn);
// On a quiet night the pack only looks at each other, so there is nobody to tap.
const onlyMeeting = (state, player) => state.turn === 'killer' && nightRole(player.role) === 'killer' && isQuietNight(state);

function eliminate(state, seat, how) {
  const player = find(state, seat);
  player.alive = false;
  player.out = { day: state.day, how };
}

function checkWin(state) {
  const bad = living(state).filter(player => player.role === 'killer').length;
  if (bad && bad < living(state).length - bad) return false;
  state.over = { team: bad ? 'killers' : 'citizens', reason: 'won' };
  return true;
}

// Whom a player may choose in this phase.
export function mayPick(state, player, target) {
  if (!player?.alive) return false;
  // A day vote is final once locked in. Night choices can still change, so a split pack can agree.
  if (state.phase === 'vote' && state.locked.includes(player.seat)) return false;
  if (state.phase === 'vote' && target === NOBODY) return true;
  const other = find(state, target);
  if (!other?.alive) return false;
  if (state.phase === 'vote') return other !== player;
  if (state.phase !== 'night') return false;
  if (nightRole(player.role) !== state.turn || onlyMeeting(state, player)) return false;
  if (nightRole(player.role) === 'killer') return nightRole(other.role) !== 'killer';
  if (player.role === 'doctor') return target !== state.guarded;
  return other !== player;
}

// Night choices count once locked in. Day votes are public as they are made, so they count as they
// stand if the host closes the vote early. Returns [[target, votes], ...], most votes first.
function tally(state, voters) {
  const counts = new Map();
  for (const { seat } of voters) {
    if (state.phase === 'vote' ? state.picks[seat] !== undefined : state.locked.includes(seat)) counts.set(state.picks[seat], (counts.get(state.picks[seat]) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

const packAgrees = state => new Set(packMembers(state).map(({ seat }) => state.picks[seat])).size === 1;

function resolveNight(state) {
  const alive = living(state);
  const quiet = isQuietNight(state);
  const choice = role => {
    const player = alive.find(item => item.role === role);
    return player && state.locked.includes(player.seat) ? state.picks[player.seat] : null;
  };
  // The pack normally agrees. If the host moves the night on during a split, a tie is drawn at random.
  const votes = tally(state, packMembers(state));
  const tied = votes.filter(([, count]) => count === votes[0][1]);
  // A host skipping the pack cannot override the Angel's vote.
  const unanimous = !alive.some(player => player.role === 'angel') ||
    (packAgrees(state) && packMembers(state).every(player => state.locked.includes(player.seat)));
  const target = !quiet && unanimous && tied.length ? tied[randomIndex(tied.length)][0] : null;
  const guarded = quiet ? null : choice('doctor');
  const checked = choice('seer');
  if (checked !== null) state.checks.push({ day: state.day, seat: checked, killer: find(state, checked).role === 'killer' });
  const out = target !== null && target !== guarded ? target : null;
  if (out !== null) eliminate(state, out, 'night');
  state.guarded = guarded;
  enter(state, 'day');
  state.report = { kind: 'night', out };
  checkWin(state);
}

function resolveVote(state) {
  const [first, second] = tally(state, living(state));
  const out = first && first[0] !== NOBODY && first[1] !== second?.[1] ? first[0] : null;
  const votes = { ...state.picks };
  if (out !== null) eliminate(state, out, 'vote');
  enter(state, 'verdict');
  state.report = { kind: 'vote', out, votes };
  checkWin(state);
}

function advance(state) {
  if (state.phase === 'night') {
    // Picks and locks are kept from turn to turn, and the night is settled once after the last one.
    const turn = state.turn && turnAfter(state, state.turn);
    if (state.turn) state.after = state.turn;
    if (turn) state.turn = turn;
    else resolveNight(state);
  } else if (state.phase === 'vote') resolveVote(state);
  else enter(state, state.phase === 'day' ? 'vote' : 'night');
}

// Moves on by itself once everyone due has locked in, and the pack has settled on one name.
function advanceIfReady(state) {
  if (!['reveal', 'night', 'vote'].includes(state.phase)) return;
  if (!due(state).every(({ seat }) => state.locked.includes(seat))) return;
  if (state.phase === 'night' && state.turn === 'killer' && !isQuietNight(state) && !packAgrees(state)) return;
  advance(state);
}

// Moves name the phase, day and night turn they were made in, so a tap that crosses with a change is refused.
export function applyNightfall(state, seat, move, { host = false } = {}) {
  if (!move || state.over || move.phase !== state.phase || move.day !== state.day || move.turn !== state.turn) return false;
  if (move.action === 'next') {
    if (!host) return false;
    advance(state);
    return true;
  }
  const player = find(state, seat);
  if (!player?.alive) return false;
  if (move.action === 'pick') {
    if (!mayPick(state, player, move.target)) return false;
    state.picks[seat] = move.target;
    state.locked = state.locked.filter(item => item !== seat);
    return true;
  }
  // Private messages between living killers while they vote. They are wiped when the night ends.
  if (move.action === 'whisper') {
    const text = typeof move.text === 'string' ? move.text.trim() : '';
    if (state.phase !== 'night' || state.turn !== 'killer' || nightRole(player.role) !== 'killer' || packMembers(state).length < 2 ||
        !text || text.length > WHISPER_LENGTH) return false;
    state.whispers = [...(state.whispers ?? []), { seat, text }].slice(-WHISPERS_KEPT);
    return true;
  }
  if (move.action === 'lock') {
    if (!['reveal', 'night', 'vote'].includes(state.phase) || state.locked.includes(seat)) return false;
    if (state.phase === 'night' && nightRole(player.role) !== state.turn) return false;
    if (state.phase !== 'reveal' && state.picks[seat] === undefined && !onlyMeeting(state, player)) return false;
    state.settled = [...new Set([...settled(state), seat])];
    state.locked.push(seat);
    advanceIfReady(state);
    return true;
  }
  return false;
}

// A player who leaves is out, and the game carries on without them.
export function departNightfall(state, seat) {
  const player = find(state, seat);
  if (!player?.alive || state.over) return;
  eliminate(state, seat, 'left');
  // Anyone who had chosen them needs to choose again.
  const undone = [seat, ...Object.keys(state.picks).map(Number).filter(voter => state.picks[voter] === seat)];
  for (const voter of undone) delete state.picks[voter];
  state.settled = settled(state).filter(item => !undone.includes(item));
  state.locked = state.locked.filter(item => !undone.includes(item));
  if (checkWin(state)) return;
  // The pack had already closed its eyes on someone who has now left, so it is woken to choose again.
  if (state.turn && state.turn !== 'killer' && packMembers(state).some(player => undone.includes(player.seat))) {
    state.after = state.turn;
    state.turn = 'killer';
  }
  advanceIfReady(state);
}

// The room chat reaches everyone, so it rests at night, and eliminated players only read it.
export function mayChatNightfall(state, seat) {
  return Boolean(state.over) || (['day', 'vote', 'verdict'].includes(state.phase) && Boolean(find(state, seat)?.alive));
}

export function endNightfall(state) {
  state.over = { team: null, reason: 'limit' };
}

// Someone who joined after the deal has no player here, and gets only what is public.
export function nightfallView(state, seat) {
  const me = find(state, seat);
  const inPack = nightRole(me?.role) === 'killer';
  // Eliminated players may watch with every role visible, as they would with their eyes open.
  const seesAll = Boolean(state.over) || (me && !me.alive);
  const roles = {};
  for (const { role } of state.players) roles[role] = (roles[role] ?? 0) + 1;
  const night = state.phase === 'night' && !state.over;
  const view = {
    theme: state.theme, phase: state.phase, day: state.day, report: state.report, over: state.over, roles,
    waiting: due(state).some(player => !settled(state).includes(player.seat)),
    // Whose turn it is was called out loud, so every phone may know it.
    turn: state.turn, after: state.after,
    players: state.players.map(player => ({
      seat: player.seat, name: player.name, alive: player.alive, out: player.out,
      ...(night ? {} : { ready: settled(state).includes(player.seat) }),
      ...(seesAll || !player.alive || player === me ? { role: player.role }
        : inPack && nightRole(player.role) === 'killer' ? { role: 'killer' } : {}),
    })),
    me: me && {
      role: me.role, alive: me.alive, pick: state.picks[seat] ?? null, locked: state.locked.includes(seat),
      targets: [...state.players.map(player => player.seat), NOBODY].filter(target => mayPick(state, me, target)),
    },
  };
  // The day vote is open: every phone sees who is voting for whom as it happens.
  if (state.phase === 'vote') view.votes = { ...state.picks };
  if (me?.role === 'seer') view.me.checks = state.checks;
  // Only whom they chose last night, which they know already. Never whether it saved anyone.
  if (me?.role === 'doctor' && me.alive && state.phase === 'night') view.me.guarded = state.guarded;
  if (inPack && me.alive && state.phase === 'night' && state.turn === 'killer') {
    const pack = packMembers(state);
    const quiet = isQuietNight(state);
    view.pack = pack.map(player => ({ seat: player.seat, pick: quiet ? null : state.picks[player.seat] ?? null, locked: state.locked.includes(player.seat) }));
    view.whispers = state.whispers ?? [];
    view.split = !quiet && pack.every(player => state.locked.includes(player.seat)) && !packAgrees(state);
  }
  return view;
}
