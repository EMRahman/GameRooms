import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NOBODY, applyNightfall, departNightfall, endNightfall, killerCount, makeNightfall, mayChatNightfall, nightfallView,
} from '../public/nightfall-rules.js';

// The board module listens for the page being hidden; its wording needs no page.
globalThis.document ??= { addEventListener() {} };
const { THEMES, nightfallNarration, voteReason } = await import('../public/nightfall-board.js');

// Seats are given the listed roles in order. The Mafia's first night is quiet, and the werewolves' is not.
function game(...roles) { return deal('mafia', roles); }
function wolves(...roles) { return deal('werewolf', roles); }
function deal(theme, roles) {
  const state = makeNightfall(roles.map((_, seat) => seat), { theme }, roles.map((_, seat) => `P${seat}`));
  roles.forEach((role, seat) => { state.players[seat].role = role; });
  return state;
}
const act = (state, seat, action, fields = {}, host = false) =>
  applyNightfall(state, seat, { action, phase: state.phase, day: state.day, turn: state.turn, ...fields }, { host });
const next = state => act(state, 0, 'next', {}, true);
function choose(state, seat, target) {
  assert.ok(act(state, seat, 'pick', { target }), `seat ${seat} picks ${target}`);
  assert.ok(act(state, seat, 'lock'), `seat ${seat} locks`);
}
// The host moves on, one night turn at a time, until this phase or turn begins.
function until(state, stage) {
  do assert.ok(next(state), `on the way to ${stage}`); while (state.phase !== stage && state.turn !== stage);
}
function toNight2(state) {
  until(state, 'verdict');
  next(state);
  assert.deepEqual([state.phase, state.day, state.turn], ['night', 2, 'killer']);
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
  const state = wolves(K, S, D, C, C, C);
  for (let seat = 0; seat < 6; seat++) act(state, seat, 'lock');
  assert.deepEqual([state.phase, state.turn], ['night', 'killer']);
  choose(state, 0, 5);
  assert.equal(state.turn, 'seer');
  choose(state, 1, 0);
  assert.equal(state.turn, 'doctor');
  choose(state, 2, 1);
  assert.equal(state.phase, 'day', 'nobody else is waited for');
  assert.deepEqual(state.report, { kind: 'night', out: 5 }, 'werewolves strike from the first night');
  assert.deepEqual(nightfallView(state, 1).me.checks, [{ day: 1, seat: 0, killer: true }]);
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
});

test('the Mafia only meets on the first night, and only the seer’s choice counts', () => {
  const state = game(K, K, S, D, C, C, C, C);
  next(state);
  assert.deepEqual(nightfallView(state, 0).me.targets, [], 'nobody to tap');
  assert.ok(act(state, 0, 'whisper', { text: 'Lie low tomorrow' }), 'but the pack can talk');
  assert.deepEqual(nightfallView(state, 1).pack, [{ seat: 0, pick: null, locked: false }, { seat: 1, pick: null, locked: false }]);
  assert.ok(act(state, 0, 'lock'), 'done without a name');
  assert.equal(nightfallView(state, 1).split, false);
  assert.equal(state.turn, 'killer', 'waits for the whole pack');
  act(state, 1, 'lock');
  assert.equal(state.turn, 'seer');
  choose(state, 2, 0);
  assert.equal(state.phase, 'day', 'the doctor sleeps through a quiet night');
  assert.equal(state.report.out, null);
  assert.ok(state.players.every(player => player.alive));
  assert.deepEqual(nightfallView(state, 2).me.checks, [{ day: 1, seat: 0, killer: true }]);
  until(state, 'night');
  choose(state, 0, 6); choose(state, 1, 6);
  until(state, 'day');
  assert.equal(state.report.out, 6, 'the second night is not quiet');
});

test('werewolves can eliminate, and the healer can save, on the first night', () => {
  for (const saved of [false, true]) {
    const state = wolves(K, S, D, C);
    next(state);
    choose(state, 0, 3);
    choose(state, 1, 2);
    choose(state, 2, saved ? 3 : 2);
    assert.equal(state.report.out, saved ? null : 3);
    assert.equal(state.over, null, 'even the smallest game reaches its first vote');
  }
  for (let n = 4; n <= 16; n++) assert.ok(killerCount(n) < n - 1 - killerCount(n), `${n} players`);
});

test('only the role whose turn it is can tap', () => {
  const state = wolves(K, S, D, C, C, C);
  next(state);
  const awake = seat => {
    for (let other = 0; other < 6; other++) {
      assert.equal(nightfallView(state, other).me.targets.length > 0, other === seat, `seat ${other}`);
      if (other !== seat) for (const action of ['pick', 'lock']) assert.equal(act(state, other, action, { target: 4 }), false);
    }
  };
  awake(0); choose(state, 0, 3);
  awake(1); choose(state, 1, 4);
  awake(2); choose(state, 2, 5);
  assert.deepEqual([state.phase, state.report.out, state.turn], ['day', 3, undefined]);
});

test('the pack sees each other’s votes, and keeps its turn until it agrees', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
  assert.deepEqual(nightfallView(state, 0).pack, [{ seat: 0, pick: 4, locked: true }, { seat: 1, pick: 5, locked: true }]);
  assert.equal(nightfallView(state, 0).split, true);
  assert.equal(state.turn, 'killer');
  choose(state, 1, 4);
  assert.equal(state.turn, 'seer');
  assert.equal(nightfallView(state, 0).pack, undefined, 'the pack channel shuts with the pack’s eyes');
  choose(state, 2, 0);
  choose(state, 3, 3);
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, 4);
});

test('a killer changing their pick during a split changes nothing on any other phone', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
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
  assert.equal(state.turn, 'killer', 'still split');
  assert.deepEqual(outsiders(), before, 're-locking');
  assert.equal(nightfallView(state, 1).split, true);

  act(state, 0, 'pick', { target: 5 });
  assert.equal(state.turn, 'killer', 'agreeing is not enough until it is locked in');
  assert.deepEqual(outsiders(), before);
  act(state, 0, 'lock');
  assert.equal(state.turn, 'seer');
  until(state, 'day');
  assert.equal(state.report.out, 5);
  assert.ok(nightfallView(state, 2).players.every(player => player.ready === false), 'reset for the next phase');
});

test('at night no phone is told who is still choosing, or how many', () => {
  const state = wolves(K, K, S, D, C, C, C, C);
  next(state);
  act(state, 0, 'whisper', { text: 'Go with my pick' });
  choose(state, 0, 4);
  // The pack is still talking, so the one name missing is a killer.
  for (let seat = 0; seat < 8; seat++) {
    const view = nightfallView(state, seat);
    assert.equal(view.waiting, true);
    assert.ok(view.players.every(player => !('ready' in player)), `seat ${seat}`);
  }
  until(state, 'vote');
  choose(state, 2, 0);
  assert.deepEqual(nightfallView(state, 5).players.filter(player => player.ready).map(player => player.seat), [2], 'a day vote is public');
});

test('someone who arrives after the deal sees only what is public', () => {
  const state = wolves(K, K, S, D, C, C, C, C);
  next(state);
  choose(state, 0, 4);
  act(state, 1, 'whisper', { text: 'Too obvious' });
  const view = nightfallView(state, 9);
  assert.equal(view.me, undefined);
  assert.ok(view.players.every(player => !('role' in player)));
  for (const key of ['pack', 'whispers', 'split', 'votes']) assert.ok(!(key in view), key);
  assert.equal(act(state, 9, 'pick', { target: 0 }), false);
  assert.equal(mayChatNightfall(state, 9), false);
});

test('the narrator calls each role, and says only what every phone shows', () => {
  const nameOf = seat => `P${seat}`;
  const heard = state => {
    const lines = new Set([...state.players.map(player => player.seat), 99].map(seat => nightfallNarration(nightfallView(state, seat), nameOf)));
    assert.equal(lines.size, 1, `the same for every role in ${state.phase}`);
    const [line] = lines;
    assert.ok(line && !/undefined|null/.test(line), line);
    return line;
  };
  const wolf = wolves(K, S, D, C, C, C);
  heard(wolf);
  next(wolf);
  assert.match(heard(wolf), /^Night falls\. The village sleeps\. Everyone, close your eyes.*\nWerewolf, open your eyes\. Choose who to eliminate, without a sound\.$/);
  choose(wolf, 0, 4);
  assert.match(heard(wolf), /^Werewolf, close your eyes\.\nSeer, open your eyes\./);
  next(wolf);
  assert.match(heard(wolf), /^Seer, close your eyes\.\nHealer, open your eyes\./);
  next(wolf);
  assert.match(heard(wolf), /^Healer, close your eyes\.\nEveryone, open your eyes\. Morning comes\. P4 was taken in the night\. P4 was a Villager\./);
  next(wolf);
  assert.doesNotMatch(heard(wolf), /eyes/);
  choose(wolf, 1, 0);
  next(wolf);
  assert.match(heard(wolf), /P0 was sent away by the village\. P0 was a werewolf\./);

  const mafia = game(K, K, S, D, C, C, C, C);
  next(mafia);
  assert.match(heard(mafia), /\nMafiosi, open your eyes\. Find each other without a sound\.$/);
  until(mafia, 'day');
  assert.match(heard(mafia), /^Detective, close your eyes\.\nEveryone, open your eyes\. Morning comes\. A quiet first night\./);
  until(mafia, 'night');
  assert.match(heard(mafia), /\nMafiosi, open your eyes\. Choose who to eliminate/);
});

test('a player leaving during a split makes whoever chose them pick again', () => {
  const state = game(K, K, S, D, C, C, C, C);
  toNight2(state);
  choose(state, 0, 4);
  choose(state, 1, 5);
  departNightfall(state, 4);
  assert.equal(state.turn, 'killer');
  const waiting = () => nightfallView(state, 7).waiting;
  assert.equal(waiting(), true);
  assert.deepEqual([0, 1].map(seat => nightfallView(state, seat).me.pick), [null, 5]);
  choose(state, 0, 6);
  assert.equal(waiting(), false);
  assert.equal(state.turn, 'killer', 'still split');
  choose(state, 0, 5);
  assert.equal(state.turn, 'seer');
});

test('the pack wakes again if the player it chose leaves', () => {
  const state = wolves(K, S, D, C, C, C, C);
  next(state);
  choose(state, 0, 3);
  departNightfall(state, 3);
  assert.equal(state.turn, 'killer');
  choose(state, 0, 4);
  choose(state, 1, 0);
  choose(state, 2, 5);
  assert.equal(state.report.out, 4);
});

test('a role that is out is not called, and a skip moves on one turn', () => {
  const state = wolves(K, S, D, C, C, C, C);
  next(state);
  choose(state, 0, 1);
  choose(state, 1, 0);
  choose(state, 2, 3);
  assert.equal(state.players[1].alive, false, 'the seer is gone');
  until(state, 'killer');
  next(state);
  assert.equal(state.turn, 'doctor');
  assert.equal(act(state, 0, 'next', { turn: 'killer' }, true), false, 'a late tap does not skip the next role');
  next(state);
  assert.equal(state.phase, 'day');
  assert.equal(state.report.out, null);
});

test('day votes show live, can change until locked in, and count as they stand', () => {
  const state = wolves(K, S, D, C, C, C);
  next(state);
  act(state, 0, 'pick', { target: 3 });
  for (let seat = 0; seat < 6; seat++) assert.equal(nightfallView(state, seat).votes, undefined, 'night choices are never in the live count');
  until(state, 'day');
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
  assert.equal(say(0), false, 'not once the pack has closed its eyes');
  until(state, 'day');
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
  until(state, 'day');
  assert.equal(mayChatNightfall(state, 1), true);
  assert.equal(mayChatNightfall(state, 3), false);
  endNightfall(state);
  assert.equal(mayChatNightfall(state, 3), true);
});

test('the doctor saves a target but not the same person twice running', () => {
  const state = game(K, S, D, C, C, C);
  toNight2(state);
  choose(state, 0, 3);
  until(state, 'doctor');
  choose(state, 2, 3);
  assert.equal(state.report.out, null);
  assert.ok(state.players.every(player => player.alive));
  until(state, 'night');
  until(state, 'doctor');
  assert.equal(state.day, 3);
  assert.equal(act(state, 2, 'pick', { target: 3 }), false);
  assert.equal(act(state, 2, 'pick', { target: 2 }), true);
});

test('only the doctor is told whom they protected last night, and never whether it worked', () => {
  const night3 = attacked => {
    const state = game(K, S, D, C, C, C, C);
    next(state);
    assert.equal(nightfallView(state, 2).me.guarded, null, 'nobody on the first night');
    until(state, 'verdict');
    next(state);
    choose(state, 0, attacked);
    until(state, 'doctor');
    choose(state, 2, 3);
    assert.ok(!('guarded' in nightfallView(state, 2).me), 'not by day');
    until(state, 'doctor');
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
    until(state, 'vote');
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
  const state = wolves(K, K, S, D, C, C, C, C);
  next(state);
  assert.equal(act(state, 0, 'pick', { target: 1 }), false, 'packmate');
  for (const target of [NOBODY, 99, '4', null, undefined]) assert.equal(act(state, 0, 'pick', { target }), false);
  assert.equal(act(state, 0, 'lock'), false, 'nothing chosen');
  next(state);
  assert.equal(act(state, 2, 'pick', { target: 2 }), false, 'self');
  until(state, 'day');
  assert.equal(applyNightfall(state, 0, { action: 'next', phase: 'night', day: 1, turn: 'doctor' }, { host: true }), false);
  assert.equal(state.phase, 'day');
});

test('a tied vote, or a vote for nobody, eliminates nobody', () => {
  const tied = game(K, S, D, C, C, C);
  until(tied, 'vote');
  choose(tied, 0, 3); choose(tied, 3, 0);
  next(tied);
  assert.equal(tied.report.out, null);
  const skipped = game(K, S, D, C, C, C);
  until(skipped, 'seer');
  assert.ok(!nightfallView(skipped, 1).me.targets.includes(NOBODY), 'not a night choice');
  until(skipped, 'vote');
  assert.deepEqual(nightfallView(skipped, 1).me.targets, [0, 2, 3, 4, 5, NOBODY], 'phones offer Nobody in the vote');
  choose(skipped, 0, NOBODY); choose(skipped, 1, NOBODY); choose(skipped, 2, 0);
  next(skipped);
  assert.equal(skipped.report.out, null);
  assert.equal(skipped.phase, 'verdict');
});

test('the killers win once they match the others', () => {
  const state = wolves(K, S, D, C);
  next(state);
  choose(state, 0, 3);
  until(state, 'day');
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
  for (const seat of [2, 3, 4]) {
    const view = nightfallView(state, seat);
    assert.deepEqual(view.players.filter(player => 'role' in player).map(player => player.seat), [seat]);
    assert.equal(view.pack, undefined);
    assert.equal(view.split, undefined);
  }
  assert.equal(nightfallView(state, 4).me.checks, undefined);
  assert.deepEqual(nightfallView(state, 0).players.filter(player => player.role).map(player => player.seat), [0, 1]);
  until(state, 'day');
  assert.equal(nightfallView(state, 4).players[7].role, C, 'an eliminated player’s role is public');
  assert.equal(nightfallView(state, 7).players[0].role, K, 'eliminated players may watch');
});

test('a player leaving frees anyone who chose them and can decide the game', () => {
  const state = game(K, S, D, C, C, C);
  toNight2(state);
  act(state, 0, 'pick', { target: 3 });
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

test('optional roles fill one seat each and unused seats become citizens', () => {
  for (const seer of [true, false]) {
    for (const doctor of [true, false]) {
      for (const angel of [true, false]) {
        const { players } = makeNightfall([0, 1, 2, 3, 4, 5, 6], { seer, doctor, angel });
        const expected = [K, K, seer ? S : C, doctor ? D : C, angel ? 'angel' : C, C, C];
        assert.deepEqual(players.map(player => player.role).sort(), expected.sort());
      }
    }
  }
});

test('every optional role is explained to the host in both stories', () => {
  for (const [theme, { place, roles }] of Object.entries(THEMES)) {
    for (const role of ['seer', 'doctor', 'angel']) {
      const explanation = roles[role][4];
      assert.ok(explanation, `${theme} explains the ${role}`);
      assert.ok(explanation.startsWith(`Helps the ${place}. `), `${theme} says whose side the ${role} is on`);
      assert.doesNotMatch(explanation, /\byou/i, 'the host is not the one playing the role');
    }
  }
  // The Mafia's first night is quiet, so only there does the Doctor start on the second.
  assert.match(THEMES.mafia.roles.doctor[4], /after the first/);
  assert.doesNotMatch(THEMES.werewolf.roles.doctor[4], /after the first/);
});

test('the Angel joins the pack secretly and a skipped split kills nobody', () => {
  const state = wolves(K, 'angel', C, C);
  next(state);
  assert.equal(nightfallView(state, 0).players[1].role, K);
  assert.equal(nightfallView(state, 1).me.role, 'angel');
  assert.equal(nightfallView(state, 2).players[1].role, undefined);
  assert.equal(act(state, 0, 'pick', { target: 1 }), false);
  choose(state, 0, 2);
  choose(state, 1, 3);
  assert.equal(nightfallView(state, 1).split, true);
  next(state);
  assert.equal(state.report.out, null);
  departNightfall(state, 2);
  assert.equal(state.over, null);
  departNightfall(state, 3);
  assert.equal(state.over.team, 'killers');
});

test('the Angel wins with the town and joins the quiet Mafia meeting', () => {
  const state = game(K, 'angel', C, C);
  next(state);
  assert.equal(act(state, 0, 'lock'), true);
  assert.equal(state.turn, K);
  assert.equal(act(state, 1, 'lock'), true);
  assert.equal(state.phase, 'day');
  departNightfall(state, 0);
  assert.equal(state.over.team, 'citizens');
});
