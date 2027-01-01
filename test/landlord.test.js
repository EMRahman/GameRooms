import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SP, PROPS, makeLandlord, applyLandlord, landlordView, actor, buildReason, owned, endLandlord, netWorth, worthPoints, worthGap,
} from '../public/landlord-rules.js';
import { roomOptions, messageLimit } from '../worker/protocol.js';

const seatOf = (state, pid) => state.seats[pid];

// Plays a plausible legal move for whoever must act next.
function autoplay(state, turn) {
  const pid = actor(state);
  const seat = seatOf(state, pid);
  const p = state.players[pid];
  const play = move => applyLandlord(state, seat, move);
  if (state.trade) return play({ action: 'respond', accept: turn % 2 === 0 });
  if (state.auction) {
    const bid = state.auction.bid + 10;
    return turn % 3 && bid <= p.cash ? play({ action: 'bid', amount: bid }) : play({ action: 'pass' });
  }
  if (state.phase === 'debt') {
    if (play({ action: 'pay' })) return true;
    if (play({ action: 'raise' }) && play({ action: 'pay' })) return true;
    return play({ action: 'bankrupt' });
  }
  if (state.phase === 'buy') return play({ action: p.cash > 400 && p.cash >= SP[state.offer].p && turn % 4 ? 'buy' : 'auction' });
  if (state.phase === 'pre' && p.jail && turn % 2) return play({ action: 'bail' }) || play({ action: 'roll' });
  if (state.phase === 'pre' || state.again) {
    const street = owned(state, pid).find(i => !buildReason(state, pid, i));
    if (street !== undefined && p.cash > 500) return play({ action: 'build', i: street });
    return play({ action: 'roll' });
  }
  return play({ action: 'end' });
}

function checkInvariants(state) {
  for (const p of state.players) {
    if (!p.out) assert.ok(p.cash >= 0 || state.phase === 'debt', `negative cash ${p.cash}`);
  }
  const built = PROPS.reduce((sum, i) => sum + (state.props[i].h === 5 ? 0 : state.props[i].h), 0);
  const hotels = PROPS.filter(i => state.props[i].h === 5).length;
  assert.equal(state.houses + built, 36);
  assert.equal(state.hotels + hotels, 14);
  assert.equal(state.decks.fortune.length + state.decks.fund.length +
    state.players.reduce((n, p) => n + p.cards.length, 0), 28);
}

test('random games finish without breaking the bank or the decks', () => {
  for (let game = 0; game < 30; game++) {
    const state = makeLandlord([0, 2, 3, 5].slice(0, 2 + game % 3), { rounds: game % 2 ? 15 : 25 });
    let turn = 0;
    while (!state.over && turn < 20000) {
      assert.ok(autoplay(state, turn++), `stuck in phase ${state.phase}`);
      checkInvariants(state);
    }
    assert.ok(state.over, `game did not finish: ${state.phase} round ${state.round}`);
  }
});

test('the longest games fit the room allowance', () => {
  let longest = 0;
  for (let game = 0; game < 20; game++) {
    const state = makeLandlord([0, 1, 2, 3, 4, 5], { rounds: 40 });
    let moves = 0;
    while (!state.over && moves < 20000) {
      assert.ok(autoplay(state, moves));
      moves++;
    }
    longest = Math.max(longest, moves);
  }
  assert.ok(longest < messageLimit('landlord') - 600, `a six-player, 40-round game took ${longest} moves`);
});

test('the room can end a game mid-auction, and the richest player wins', () => {
  const state = makeLandlord([0, 1, 2]);
  state.phase = 'buy';
  state.offer = 1;
  assert.ok(applyLandlord(state, 0, { action: 'auction' }));
  state.players[2].cash = 3000;
  endLandlord(state);
  assert.deepEqual(state.over, { winner: 2, reason: 'limit' });
  assert.equal(state.auction, null);
  assert.equal(landlordView(state, 0).winner, 2);
  assert.equal(applyLandlord(state, 0, { action: 'pass' }), false);
  assert.ok(netWorth(state, 2) > netWorth(state, 0));
});

test('only the acting player can move, and malformed moves are refused', () => {
  const state = makeLandlord([0, 1]);
  assert.equal(applyLandlord(state, 1, { action: 'roll' }), false);
  assert.equal(applyLandlord(state, 7, { action: 'roll' }), false);
  assert.equal(applyLandlord(state, 0, null), false);
  assert.equal(applyLandlord(state, 0, { action: 'build', i: 'x' }), false);
  assert.equal(applyLandlord(state, 0, { action: 'trade', to: 1, give: [99], get: [], cg: 0, ct: 0 }), false);
  assert.equal(applyLandlord(state, 0, { action: 'trade', to: 1, give: [], get: [], cg: 5, ct: 0 }), false);
  assert.ok(applyLandlord(state, 0, { action: 'roll' }));
});

test('a trade waits for the other player, who can accept it', () => {
  const state = makeLandlord([0, 1]);
  state.props[1].o = 0;
  state.props[3].o = 1;
  assert.ok(applyLandlord(state, 0, { action: 'trade', to: 1, give: [1], get: [3], cg: 50, ct: 0 }));
  assert.equal(actor(state), 1);
  assert.equal(applyLandlord(state, 0, { action: 'roll' }), false);
  assert.equal(applyLandlord(state, 0, { action: 'respond', accept: true }), false);
  assert.ok(applyLandlord(state, 1, { action: 'respond', accept: true }));
  assert.equal(state.props[1].o, 1);
  assert.equal(state.props[3].o, 0);
  assert.equal(state.players[0].cash, 1550);
  assert.equal(state.players[1].cash, 1650);
});

test('an auction passes between bidders until one remains', () => {
  const state = makeLandlord([0, 1, 2]);
  state.phase = 'buy';
  state.offer = 1;
  assert.ok(applyLandlord(state, 0, { action: 'auction' }));
  assert.equal(applyLandlord(state, 1, { action: 'bid', amount: 10 }), false);
  assert.ok(applyLandlord(state, 0, { action: 'bid', amount: 10 }));
  assert.equal(applyLandlord(state, 1, { action: 'bid', amount: 10 }), false);
  assert.ok(applyLandlord(state, 1, { action: 'bid', amount: 40 }));
  assert.ok(applyLandlord(state, 2, { action: 'pass' }));
  assert.ok(applyLandlord(state, 0, { action: 'pass' }));
  assert.equal(state.auction, null);
  assert.equal(state.props[1].o, 1);
  assert.equal(state.players[1].cash, 1560);
  assert.equal(state.phase, 'post');
});

test('the view hides deck order and reports the acting seat', () => {
  const state = makeLandlord([2, 4]);
  const view = landlordView(state, 4);
  assert.equal(view.decks, undefined);
  assert.equal(view.me, 1);
  assert.equal(view.turn, 2);
  assert.equal(view.scores[4], '$1,600');
  assert.equal(SP.length, 40);
});

test('the view scores net worth, not just cash', () => {
  const state = makeLandlord([0, 1]);
  state.props[1].o = 0;
  state.players[0].cash = 1000;
  const view = landlordView(state, 0);
  assert.equal(view.scores[0], `$${(1000 + SP[1].p).toLocaleString('en-US')}`);
  assert.equal(view.scoreNotes[0], 'net worth · $1,000\u00a0cash');
});

test('net worth is recorded once a round, up to the final score', () => {
  for (let game = 0; game < 30; game++) {
    const state = makeLandlord([0, 1, 2, 3].slice(0, 2 + game % 3), { rounds: 15 });
    let turn = 0;
    while (!state.over) {
      assert.ok(autoplay(state, turn++));
      const view = landlordView(state, 0);
      assert.deepEqual(view.history.map(h => h.round), view.history.map((_, i) => i));
      assert.equal(view.history.length, state.round);
      const points = worthPoints(view);
      assert.ok(points.every((p, i) => !i || p.x > points[i - 1].x), 'points run left to right');
      assert.deepEqual(points.at(-1).worth, view.players.map(p => p.out ? null : p.worth));
    }
  }
});

test('the gap compares the leader with you, or with second place', () => {
  const state = makeLandlord([0, 1, 2]);
  state.history = [0, 1, 2, 3, 4].map(round => ({ round, worth: [1600, 1600 + round * 100, 1500] }));
  state.players.forEach((p, pid) => { p.cash = [1700, 1900, 1400][pid]; });
  assert.deepEqual(worthGap(landlordView(state, 1)), { leader: 1, rival: 0, gap: 200, since: 1, before: 100 });
  assert.deepEqual(worthGap(landlordView(state, 2)), { leader: 1, rival: 2, gap: 500, since: 1, before: 200 });
  state.players[0].out = state.players[2].out = true;
  assert.equal(worthGap(landlordView(state, 1)), null);
});

test('a game that began before the graph existed starts its history at the next round', () => {
  const state = makeLandlord([0, 1]);
  delete state.history;
  state.round = 7;
  assert.equal(worthPoints(landlordView(state, 0)).length, 1);
  assert.equal(worthGap(landlordView(state, 0)).before, null);
  while (state.round === 7) assert.ok(autoplay(state, 1));
  assert.deepEqual(state.history.map(h => h.round), [7]);
});

test('a timed game that finished before the graph existed still has its final score to draw', () => {
  const state = makeLandlord([0, 1], { rounds: 15 });
  while (!state.over) assert.ok(applyLandlord(state, state.seats[state.cur], { action: 'end' }) || (state.phase = 'post'));
  assert.equal(state.over.reason, 'time');
  delete state.history;
  assert.deepEqual(worthPoints(landlordView(state, 0)), [{ x: 15, worth: [1600, 1600] }]);
});

test('an unlimited game runs past every timed length until one player is left', () => {
  const state = makeLandlord([0, 1], { rounds: 0 });
  assert.equal(state.rounds, 0);
  state.round = 500;
  state.cur = 1;
  state.phase = 'post';
  assert.ok(applyLandlord(state, 1, { action: 'end' }));
  assert.equal(state.over, null);
  assert.equal(state.round, 501);
  state.debt = { pid: 0, amt: 9999, payees: [{ to: 1, amt: 9999 }], after: null };
  state.phase = 'debt';
  assert.ok(applyLandlord(state, 0, { action: 'bankrupt' }));
  assert.equal(state.over.winner, 1);
});

test('a very long game keeps a short history with its start and latest rounds', () => {
  const state = makeLandlord([0, 1], { rounds: 0 });
  for (let round = 1; round <= 1500; round++) {
    state.cur = 1;
    state.phase = 'post';
    assert.ok(applyLandlord(state, 1, { action: 'end' }));
    const rounds = state.history.map(h => h.round);
    assert.ok(rounds.length <= 120);
    assert.equal(rounds[0], 0);
    assert.deepEqual(rounds.slice(-4), [round - 3, round - 2, round - 1, round].filter(r => r >= 0));
    assert.ok(rounds.every((r, i) => !i || r > rounds[i - 1]));
  }
});

test('room options accept only the offered game lengths', () => {
  assert.deepEqual(roomOptions('landlord', {}), { rounds: 25 });
  assert.deepEqual(roomOptions('landlord', { rounds: 40 }), { rounds: 40 });
  assert.deepEqual(roomOptions('landlord', { rounds: 0 }), { rounds: 0 });
  assert.equal(roomOptions('landlord', { rounds: -1 }), null);
  assert.equal(roomOptions('landlord', { rounds: 7 }), null);
});
