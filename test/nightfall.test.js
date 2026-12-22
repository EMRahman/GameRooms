import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NOBODY, applyNightfall, departNightfall, endNightfall, killerCount, makeNightfall, mayChatNightfall, nightfallView,
} from '../public/nightfall-rules.js';

// The board module listens for the page being hidden; its wording needs no page.
globalThis.document ??= { addEventListener() {} };
const { bestHunches, nightfallNarration, voteReason } = await import('../public/nightfall-board.js');

// Seats are given the listed roles in order.
function game(...roles) {
  const state = makeNightfall(roles.map((_, seat) => seat), { theme: 'mafia' }, roles.map((_, seat) => `P${seat}`));
  roles.forEach((role, seat) => { state.players[seat].role = role; });
  return state;
}
const act = (state, seat, action, fields = {}, host = false) =>
  applyNightfall(state, seat, { action, phase: state.phase, day: state.day, ...fields }, { host });
const next = state => act(state, 0, 'next', {}, true);
function choose(state, seat, target) {
  assert.ok(act(state, seat, 'pick', { target }), `seat ${seat} picks ${target}`);
  assert.ok(act(state, seat, 'lock'), `seat ${seat} locks`);
}
// Nobody can be eliminated on the first night, so most of these tests start on the second.
function toNight2(state) {
  for (let i = 0; i < 5; i++) next(state);
  assert.deepEqual([state.phase, state.day], ['night', 2]);
}
const K = 'killer', S = 'seer', D = 'doctor', C = 'citizen';

test('deals one seer, one doctor and a pack sized to the group', () => {
  for (let n = 4; n <= 16; n++) {
    const { players } = makeNightfall(Array.from({ length: n }, (_, i) => i));
    const count = role => players.filter(player => player.role === role).length;
    assert.equal(count(K), killerCount(n));
    assert.ok(count(K) < n - count(K));
    assert.deepEqual([count(S), count(D)], [1, 1]);
  }
});

test('plays a full game: reveal, night, day, vote, verdict, win', () => {
  const state = game(K, S, D, C, C, C);
  for (let seat = 0; seat < 6; seat++) act(state, seat, 'lock');
  assert.equal(state.phase, 'night');
  for (let seat = 0; seat < 6; seat++) choose(state, seat, seat ? 0 : 5);
  assert.deepEqual([state.phase, state.report.out], ['day', null], 'a quiet first night');
  next(state); next(state); next(state);
  assert.deepEqual([state.phase, state.day], ['night', 2]);
  choose(state, 0, 5);
  choose(state, 1, 0);
  choose(state, 2, 1);
  choose(state, 3, 0);
  choose(state, 4, 0);
  assert.equal(state.phase, 'night', 'waits for the last player');
  choose(state, 5, 2);
  assert.equal(state.phase, 'day');
  assert.deepEqual(state.report, { kind: 'night', out: 5, suspicions: [] }, 'the morning says nothing about who suspected whom');
  assert.equal(nightfallView(state, 1).hunches, undefined, 'hunches stay secret during the game');
  assert.deepEqual(nightfallView(state, 1).me.checks, [{ day: 1, seat: 0, killer: true }, { day: 2, seat: 0, killer: true }]);
  assert.equal(act(state, 5, 'lock'), false, 'eliminated players cannot act');
  assert.equal(act(state, 1, 'next'), false, 'only the host opens the vote');
  next(state);
  assert.equal(state.phase, 'vote');
  choose(state, 0, 1);
  for (const seat of [1, 2, 3, 4]) choose(state, seat, 0);
  assert.equal(state.phase, 'verdict');
  assert.equal(state.report.out, 0);
  assert.deepEqual(state.over, { team: 'citizens', reason: 'won' });
  assert.equal(next(state), false);
  // On night 2 seats 3 and 4 suspected the killer, and seat 5 the doctor.
  assert.deepEqual(nightfallView(state, 2).hunches.slice(3), [{ seat: 3, right: true }, { seat: 4, right: true }, { seat: 5, right: false }]);
  assert.equal(bestHunches(nightfallView(state, 2), seat => `P${seat}`), 'Best instincts: P3 and P4, who suspected the Mafia on 2 nights.');
  assert.equal(bestHunches({ theme: 'mafia' }, String), '', 'nothing to say about a round from before this was added');
});

test('nobody is eliminated on the first night, and only the seer’s choice counts', () => {
  const state = game(K, K, S, D, C, C, C, C);
  next(state);
  act(state, 0, 'whisper', { text: 'Lie low tomorrow' });
  choose(state, 0, 4);
  choose(state, 1, 5);
  assert.equal(nightfallView(state, 1).split, false, 'the pack has nothing to agree on yet');
  assert.deepEqual(nightfallView(state, 1).pack, [{ seat: 0, pick: null, locked: true }, { seat: 1, pick: null, locked: true }]);
  assert.equal(nightfallView(state, 1).whispers.length, 1, 'but it can talk');
  choose(state, 2, 0);
  choose(state, 3, 6);
  for (const seat of [4, 5, 6, 7]) choose(state, seat, 1);
  assert.equal(state.phase, 'day', 'different names from the pack do not hold up the morning');
  assert.equal(state.report.out, null);
  assert.ok(state.players.every(player => player.alive));
  assert.deepEqual(nightfallView(state, 2).me.checks, [{ day: 1, seat: 0, killer: true }]);
  next(state); next(state); next(state);
  assert.ok(nightfallView(state, 3).me.targets.includes(6), 'the doctor can protect anyone on night 2');
  choose(state, 0, 6); choose(state, 1, 6);
  next(state);
  assert.equal(state.report.out, 6, 'the second night is not quiet');
});

test('the pack sees each other’s votes and must agree before the night ends', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
  assert.deepEqual(nightfallView(state, 0).pack, [{ seat: 0, pick: 4, locked: true }, { seat: 1, pick: 5, locked: true }]);
  assert.equal(nightfallView(state, 0).split, true);
  choose(state, 2, 0);
  choose(state, 3, 3);
  for (const seat of [4, 5, 6, 7]) choose(state, seat, 0);
  assert.equal(state.phase, 'night');
  choose(state, 1, 4);
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, 4);
});

test('a killer changing their pick during a split changes nothing on any other phone', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
  choose(state, 2, 0);
  choose(state, 3, 3);
  for (const seat of [4, 5, 6, 7]) choose(state, seat, 0);
  const outsiders = () => [2, 3, 4, 5, 6, 7].map(seat => structuredClone(nightfallView(state, seat)));
  const before = outsiders();
  assert.ok(before.every(view => view.waiting === false));

  assert.ok(act(state, 0, 'pick', { target: 6 }));
  assert.deepEqual(outsiders(), before, 're-picking');
  // The waiting line sits outside the cover, so the pack's own phones must not differ in it either.
  for (const seat of [0, 1]) assert.equal(nightfallView(state, seat).waiting, false);
  assert.equal(nightfallView(state, 0).me.locked, false);
  assert.deepEqual(nightfallView(state, 1).pack[0], { seat: 0, pick: 6, locked: false });
  assert.equal(nightfallView(state, 1).split, false);

  assert.ok(act(state, 0, 'lock'));
  assert.equal(state.phase, 'night', 'still split');
  assert.deepEqual(outsiders(), before, 're-locking');
  assert.equal(nightfallView(state, 1).split, true);

  act(state, 0, 'pick', { target: 5 });
  assert.equal(state.phase, 'night', 'agreeing is not enough until it is locked in');
  assert.deepEqual(outsiders(), before);
  act(state, 0, 'lock');
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, 5);
  assert.ok(nightfallView(state, 2).players.every(player => player.ready === false), 'reset for the next phase');
});

test('at night no phone is told who is still choosing, or how many', () => {
  const state = game(K, K, S, D, C, C, C, C);
  next(state);
  act(state, 0, 'whisper', { text: 'Go with my pick' });
  choose(state, 2, 0);
  choose(state, 3, 3);
  for (const seat of [4, 5, 6, 7]) choose(state, seat, 0);
  // The pack is still talking, so the two names missing are exactly the killers.
  for (let seat = 0; seat < 8; seat++) {
    const view = nightfallView(state, seat);
    assert.equal(view.waiting, true);
    assert.ok(view.players.every(player => !('ready' in player)), `seat ${seat}`);
  }
  next(state); next(state);
  choose(state, 2, 0);
  assert.deepEqual(nightfallView(state, 5).players.filter(player => player.ready).map(player => player.seat), [2], 'a day vote is public');
});

test('someone who arrives after the deal sees only what is public', () => {
  const state = game(K, K, S, D, C, C, C, C);
  next(state);
  choose(state, 0, 4);
  act(state, 1, 'whisper', { text: 'Too obvious' });
  const view = nightfallView(state, 9);
  assert.equal(view.me, undefined);
  assert.ok(view.players.every(player => !('role' in player)));
  for (const key of ['pack', 'whispers', 'split', 'votes', 'hunches']) assert.ok(!(key in view), key);
  assert.equal(act(state, 9, 'pick', { target: 0 }), false);
  assert.equal(mayChatNightfall(state, 9), false);
});

test('the narrator says only what every phone shows', () => {
  const state = game(K, K, S, D, C, C, C, C);
  const nameOf = seat => `P${seat}`;
  const heard = () => {
    const lines = new Set([0, 2, 3, 4, 9].map(seat => nightfallNarration(nightfallView(state, seat), nameOf)));
    assert.equal(lines.size, 1, `the same for every role in ${state.phase}`);
    const [line] = lines;
    assert.ok(line && !/undefined|null/.test(line), line);
    return line;
  };
  heard();
  next(state);
  assert.match(heard(), /^Night falls\. The town sleeps\..* Nobody is eliminated on the first night\.$/);
  next(state);
  assert.match(heard(), /^Morning comes\. A quiet first night\./);
  next(state); next(state); next(state);
  assert.match(heard(), /not a word until morning\.$/);
  choose(state, 0, 4); choose(state, 1, 4);
  next(state);
  assert.match(heard(), /^Morning comes\. P4 was hit in the night\. P4 was a Citizen\./);
  next(state);
  heard();
  choose(state, 2, 0);
  next(state);
  assert.match(heard(), /^P0 was run out of town\. P0 was Mafia\./);
});

test('a player leaving during a split makes everyone who chose them pick again', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
  choose(state, 2, 4);
  choose(state, 3, 3);
  for (const seat of [4, 5, 6, 7]) choose(state, seat, 0);
  act(state, 0, 'pick', { target: 6 });
  act(state, 6, 'pick', { target: 4 });
  departNightfall(state, 4);
  assert.equal(state.phase, 'night');
  const waiting = () => nightfallView(state, 7).waiting;
  assert.equal(waiting(), true, 'locked in or not, whoever chose the player who left must choose again');
  assert.deepEqual([2, 6].map(seat => nightfallView(state, seat).me.pick), [null, null]);
  assert.equal(nightfallView(state, 2).me.pick, null);
  choose(state, 2, 0);
  choose(state, 6, 0);
  assert.equal(waiting(), false);
  assert.equal(state.phase, 'night');
  choose(state, 0, 5);
  assert.equal(state.phase, 'day');
});

test('day votes show live, can change until locked in, and count as they stand', () => {
  const state = game(K, S, D, C, C, C);
  next(state);
  act(state, 0, 'pick', { target: 3 });
  for (let seat = 0; seat < 6; seat++) assert.equal(nightfallView(state, seat).votes, undefined, 'night choices are never in the live count');
  next(state);
  assert.equal(nightfallView(state, 1).votes, undefined);
  next(state);
  act(state, 1, 'pick', { target: 2 });
  act(state, 3, 'pick', { target: NOBODY });
  for (let seat = 0; seat < 6; seat++) assert.deepEqual(nightfallView(state, seat).votes, { 1: 2, 3: NOBODY });
  assert.ok(act(state, 1, 'pick', { target: 0 }), 'free to switch before locking in');
  assert.ok(act(state, 1, 'lock'));
  assert.equal(act(state, 1, 'pick', { target: 2 }), false, 'final once locked in');
  assert.deepEqual(nightfallView(state, 1).me.targets, []);
  assert.deepEqual(nightfallView(state, 5).votes, { 1: 0, 3: NOBODY });
  act(state, 2, 'pick', { target: 0 });
  next(state);
  assert.equal(state.report.out, 0, 'an unlocked vote still counts when the host closes early');
  assert.deepEqual(state.report.votes, { 1: 0, 2: 0, 3: NOBODY });
  assert.equal(nightfallView(state, 1).votes, undefined);
});

test('only living killers can write or read the private night messages', () => {
  const state = game(K, K, K, S, D, C, C, C, C, C, C);
  const say = (seat, text = 'Too obvious') => act(state, seat, 'whisper', { text });
  assert.equal(say(0), false, 'not before the first night');
  next(state);
  assert.ok(say(0, '  Go with my pick '));
  for (const text of ['', '  ', 'x'.repeat(121), 7, undefined]) assert.equal(act(state, 0, 'whisper', { text }), false);
  for (const seat of [3, 4, 5]) assert.equal(say(seat), false, 'other roles cannot write');
  for (const seat of [0, 1, 2]) assert.deepEqual(nightfallView(state, seat).whispers, [{ seat: 0, text: 'Go with my pick' }]);
  departNightfall(state, 2);
  departNightfall(state, 10);
  for (const seat of [2, 3, 4, 5, 10]) assert.ok(!JSON.stringify(nightfallView(state, seat)).includes('Go with'), `seat ${seat} is sent nothing`);
  assert.equal(say(2), false, 'an eliminated killer is cut off');
  for (let i = 0; i < 60; i++) say(1, `m${i}`);
  assert.equal(state.whispers.length, 40);
  next(state);
  assert.deepEqual(state.whispers, []);
  for (let seat = 0; seat < 11; seat++) assert.equal(nightfallView(state, seat).whispers, undefined);
  assert.equal(say(0), false, 'not by day');
  const alone = game(K, S, D, C);
  next(alone);
  assert.equal(act(alone, 0, 'whisper', { text: 'hello?' }), false);
});

test('the room chat rests at night and is read-only for eliminated players', () => {
  const state = game(K, S, D, C, C, C);
  assert.equal(mayChatNightfall(state, 1), false);
  toNight2(state);
  assert.equal(mayChatNightfall(state, 0), false);
  choose(state, 0, 3);
  next(state);
  assert.equal(mayChatNightfall(state, 1), true);
  assert.equal(mayChatNightfall(state, 3), false);
  endNightfall(state);
  assert.equal(mayChatNightfall(state, 3), true);
});

test('the doctor saves a target but not the same person twice running', () => {
  const state = game(K, S, D, C, C, C);
  toNight2(state);
  choose(state, 0, 3);
  choose(state, 2, 3);
  next(state);
  assert.equal(state.report.out, null);
  assert.ok(state.players.every(player => player.alive));
  next(state); next(state); next(state);
  assert.equal(state.phase, 'night');
  assert.equal(state.day, 3);
  assert.equal(act(state, 2, 'pick', { target: 3 }), false);
  assert.equal(act(state, 2, 'pick', { target: 2 }), true);
});

test('only the doctor is told whom they protected last night, and never whether it worked', () => {
  const night3 = attacked => {
    const state = game(K, S, D, C, C, C, C);
    next(state);
    assert.equal(nightfallView(state, 2).me.guarded, null, 'nobody on the first night');
    choose(state, 2, 3);
    next(state); next(state); next(state); next(state);
    assert.equal(nightfallView(state, 2).me.guarded, null, 'and that choice protected nobody, so it blocks nobody');
    choose(state, 0, attacked);
    choose(state, 2, 3);
    next(state);
    assert.ok(!('guarded' in nightfallView(state, 2).me), 'not by day');
    next(state); next(state); next(state);
    return state;
  };
  const saved = night3(3), missed = night3(4);
  for (const state of [saved, missed]) {
    assert.equal(nightfallView(state, 2).me.guarded, 3);
    assert.ok(!nightfallView(state, 2).me.targets.includes(3));
    for (const seat of [0, 1, 3, 4, 5]) assert.ok(!JSON.stringify(nightfallView(state, seat)).includes('guarded'), `seat ${seat}`);
  }
  const { targets, ...me } = nightfallView(saved, 2).me;
  assert.deepEqual(Object.keys(me).sort(), ['alive', 'guarded', 'locked', 'pick', 'role'], 'nothing about the result');
});

test('the verdict explains why a vote removed nobody', () => {
  const nameOf = seat => ['Ana', 'Ben', 'Cy', 'Dee', 'Eli', 'Fay'][seat];
  const verdict = votes => {
    const state = game(K, S, D, C, C, C);
    next(state); next(state); next(state);
    for (const [seat, target] of votes) assert.ok(act(state, seat, 'pick', { target }));
    next(state);
    assert.equal(state.report.out, null);
    return voteReason(nightfallView(state, 1).report.votes, nameOf);
  };
  assert.equal(verdict([[0, 2], [1, 2], [2, 0], [3, 0], [4, 1]]), 'Tied between Ana and Cy, 2 votes each.');
  assert.equal(verdict([[0, 4], [1, 2], [2, 0]]), 'Tied between Ana, Cy and Eli, 1 vote each.');
  assert.equal(verdict([[0, NOBODY], [1, NOBODY], [2, 0], [3, 0]]), 'Tied between Ana and “Nobody”, 2 votes each.');
  assert.equal(verdict([[0, NOBODY], [1, NOBODY], [2, 0]]), '“Nobody” got the most votes.');
  assert.equal(verdict([]), 'No votes were cast.');
});

test('illegal picks and taps from an earlier phase are refused', () => {
  const state = game(K, K, S, D, C, C, C, C);
  next(state);
  assert.equal(act(state, 0, 'pick', { target: 1 }), false, 'packmate');
  assert.equal(act(state, 4, 'pick', { target: 4 }), false, 'self');
  for (const target of [NOBODY, 99, '4', null, undefined]) assert.equal(act(state, 0, 'pick', { target }), false);
  assert.equal(act(state, 0, 'lock'), false, 'nothing chosen');
  next(state);
  assert.equal(applyNightfall(state, 0, { action: 'next', phase: 'night', day: 1 }, { host: true }), false);
  assert.equal(state.phase, 'day');
});

test('a tied vote, or a vote for nobody, eliminates nobody', () => {
  const tied = game(K, S, D, C, C, C);
  next(tied); next(tied); next(tied);
  choose(tied, 0, 3); choose(tied, 3, 0);
  next(tied);
  assert.equal(tied.report.out, null);
  const skipped = game(K, S, D, C, C, C);
  next(skipped);
  assert.ok(!nightfallView(skipped, 1).me.targets.includes(NOBODY), 'not a night choice');
  next(skipped); next(skipped);
  assert.deepEqual(nightfallView(skipped, 1).me.targets, [0, 2, 3, 4, 5, NOBODY], 'phones offer Nobody in the vote');
  choose(skipped, 0, NOBODY); choose(skipped, 1, NOBODY); choose(skipped, 2, 0);
  next(skipped);
  assert.equal(skipped.report.out, null);
  assert.equal(skipped.phase, 'verdict');
});

test('the killers win once they match the others', () => {
  const state = game(K, S, D, C);
  toNight2(state);
  choose(state, 0, 3);
  next(state);
  assert.equal(state.over, null);
  next(state);
  choose(state, 0, 1); choose(state, 2, 1);
  next(state);
  assert.equal(state.over.team, 'killers');
});

test('views never reveal a living player’s role, or the pack’s choices, to anyone outside the pack', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 7);
  choose(state, 2, 0);
  for (const seat of [2, 3, 4]) {
    const view = nightfallView(state, seat);
    assert.deepEqual(view.players.filter(player => 'role' in player).map(player => player.seat), [seat]);
    assert.equal(view.pack, undefined);
    assert.equal(view.split, undefined);
  }
  assert.equal(nightfallView(state, 4).me.checks, undefined);
  assert.deepEqual(nightfallView(state, 0).players.filter(player => player.role).map(player => player.seat), [0, 1]);
  next(state);
  assert.equal(nightfallView(state, 4).players[7].role, C, 'an eliminated player’s role is public');
  assert.equal(nightfallView(state, 7).players[0].role, K, 'eliminated players may watch');
});

test('a player leaving frees anyone who chose them and can decide the game', () => {
  const state = game(K, S, D, C, C, C);
  next(state);
  choose(state, 0, 3);
  departNightfall(state, 3);
  assert.equal(state.players[3].out.how, 'left');
  assert.equal(nightfallView(state, 0).me.pick, null);
  assert.equal(nightfallView(state, 0).me.locked, false);
  assert.equal(state.over, null);
  departNightfall(state, 0);
  assert.equal(state.over.team, 'citizens');
  const limited = game(K, S, D, C);
  endNightfall(limited);
  assert.deepEqual(limited.over, { team: null, reason: 'limit' });
});

// Eyes closed, the night is taken in turns. Seats are given the listed roles in order.
function closedGame(...roles) {
  const state = makeNightfall(roles.map((_, seat) => seat), { theme: 'werewolf', eyes: 'closed' });
  roles.forEach((role, seat) => { state.players[seat].role = role; });
  return state;
}
const move = (state, seat, action, fields = {}, host = false) => act(state, seat, action, { turn: state.turn, ...fields }, host);
const skip = state => move(state, 0, 'next', {}, true);
function take(state, seat, target) {
  assert.ok(move(state, seat, 'pick', { target }), `seat ${seat} picks ${target}`);
  assert.ok(move(state, seat, 'lock'), `seat ${seat} locks`);
}
// Skips the quiet night and the day after it.
function toClosedNight2(state) {
  skip(state);
  while (state.phase === 'night') skip(state);
  skip(state); skip(state); skip(state);
  assert.deepEqual([state.phase, state.day, state.turn], ['night', 2, 'killer']);
}

test('with eyes closed the roles wake one at a time and only they can tap', () => {
  const state = closedGame(K, S, D, C, C, C);
  skip(state);
  assert.equal(state.turn, 'killer');
  assert.deepEqual(nightfallView(state, 0).me.targets, [], 'nobody to tap on the quiet night');
  assert.equal(move(state, 1, 'pick', { target: 0 }), false, 'the seer waits');
  assert.equal(move(state, 3, 'lock'), false);
  assert.ok(move(state, 0, 'lock'), 'the pack is done without a name');
  assert.equal(state.turn, 'seer');
  take(state, 1, 0);
  assert.equal(state.phase, 'day', 'the doctor sleeps through the first night');
  assert.deepEqual(state.checks, [{ day: 1, seat: 0, killer: true }]);

  skip(state); skip(state); skip(state);
  take(state, 0, 3);
  assert.equal(state.turn, 'seer');
  assert.equal(move(state, 0, 'pick', { target: 4 }), false, 'the pack has closed its eyes');
  take(state, 1, 4);
  assert.equal(state.turn, 'doctor');
  take(state, 2, 5);
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, 3);
  assert.equal(state.turn, undefined);
  assert.deepEqual(state.hunches, []);
});

test('with eyes closed a role that is out is not called, and a skip moves on one turn', () => {
  const state = closedGame(K, S, D, C, C, C, C);
  toClosedNight2(state);
  take(state, 0, 1);
  take(state, 1, 0);
  take(state, 2, 3);
  assert.equal(state.players[1].alive, false, 'the seer is gone');
  skip(state); skip(state); skip(state);
  assert.equal(state.turn, 'killer');
  skip(state);
  assert.equal(state.turn, 'doctor');
  assert.equal(act(state, 0, 'next', { turn: 'killer' }, true), false, 'a late tap does not skip the next role');
  skip(state);
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, null);
});

test('with eyes closed a split pack keeps its turn until it agrees', () => {
  const state = closedGame(K, K, S, D, C, C, C, C);
  toClosedNight2(state);
  take(state, 0, 4);
  take(state, 1, 5);
  assert.equal(state.turn, 'killer');
  assert.equal(nightfallView(state, 1).split, true);
  take(state, 1, 4);
  assert.equal(state.turn, 'seer');
  assert.equal(nightfallView(state, 0).pack, undefined, 'the pack channel shuts with the pack’s eyes');
});

test('with eyes closed the pack wakes again if the player it chose leaves', () => {
  const state = closedGame(K, S, D, C, C, C, C);
  toClosedNight2(state);
  take(state, 0, 3);
  departNightfall(state, 3);
  assert.equal(state.turn, 'killer');
  take(state, 0, 4);
  take(state, 1, 0);
  take(state, 2, 5);
  assert.equal(state.report.out, 4);
});

test('with eyes closed the narrator calls each role, the same on every phone', () => {
  const state = closedGame(K, S, D, C, C, C);
  const heard = () => {
    const lines = new Set([0, 1, 2, 3, 9].map(seat => nightfallNarration(nightfallView(state, seat), seat => `P${seat}`)));
    assert.equal(lines.size, 1);
    return [...lines][0];
  };
  skip(state);
  assert.match(heard(), /^Night falls\..*close your eyes.*\nWerewolf, open your eyes\./);
  skip(state);
  assert.match(heard(), /^Werewolf, close your eyes\.\nSeer, open your eyes\./);
  skip(state);
  assert.match(heard(), /^Seer, close your eyes\.\nEveryone, open your eyes\. Morning comes\./);
  skip(state);
  assert.doesNotMatch(heard(), /eyes/);
});
