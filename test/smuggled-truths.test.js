import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applySmuggledTruths, departSmuggledTruths, endSmuggledTruths, makeSmuggledTruths, smuggledTruthsView,
} from '../worker/smuggled-truths.js';
import { TOPICS } from '../worker/smuggled-truths-topics.js';
import { GRACE, buzzLine, opening, smuggledTruthsOutcome, smuggledTruthsStatus } from '../public/smuggled-truths-board.js';

// Seats speak in order, and the first talk is about penguins.
function game(count = 3, options) {
  const seats = Array.from({ length: count }, (_, seat) => seat);
  const state = makeSmuggledTruths(seats, options, seats.map(seat => `P${seat}`));
  state.order = seats;
  state.topic = 'penguins';
  state.deck = Object.keys(TOPICS).filter(id => id !== 'penguins');
  return state;
}
const act = (state, seat, action, fields = {}, host = false) =>
  applySmuggledTruths(state, seat, { action, talk: state.talk, ...fields }, { host });
const speaker = state => state.order[state.talk];
const lines = (state, truth) => TOPICS[state.topic].script.flatMap((statement, index) => statement.truth === truth ? [index] : []);
const score = (state, seat) => state.players[seat].score;
function readTo(state, line) {
  if (state.phase === 'ready') assert.ok(act(state, speaker(state), 'start'));
  while (state.phase === 'talk' && state.line < line) assert.ok(act(state, speaker(state), 'next', { line: state.line }));
}

test('there are ten talks, each with five truths, four myths and three jokes', () => {
  assert.equal(Object.keys(TOPICS).length, 10);
  const patterns = new Set();
  for (const [id, { title, about, script }] of Object.entries(TOPICS)) {
    assert.ok(title && about, id);
    assert.equal(script.length, 12, id);
    assert.equal(script.filter(statement => statement.truth).length, 5, id);
    assert.equal(script.filter(statement => !statement.truth && statement.fact).length, 4, id);
    for (const { text, truth, fact, source } of script) {
      assert.match(text, /^[A-Z].*[.”]$/, text);
      assert.ok(text.length <= 140, `short enough to say in one breath: ${text}`);
      if (fact) assert.match(fact, /^[A-Z].*\.$/, fact);
      assert.equal(Boolean(source), Boolean(truth || fact), `a truth or a correction needs a source: ${text}`);
      if (source) assert.equal(new URL(source).protocol, 'https:');
    }
    patterns.add(script.map(statement => statement.truth ? 'T' : 'L').join(''));
  }
  assert.equal(patterns.size, 10, 'the truths are never in the same places');
  const texts = Object.values(TOPICS).flatMap(topic => topic.script.map(statement => statement.text));
  assert.equal(new Set(texts).size, 120);
});

test('a truth called scores, a lie called costs, and the speaker scores for the rest', () => {
  const state = game();
  const [firstTruth, secondTruth] = lines(state, true);
  const [firstLie] = lines(state, false);
  readTo(state, firstLie);
  assert.ok(act(state, 1, 'buzz', { line: firstLie }));
  assert.equal(score(state, 1), -1);
  readTo(state, firstTruth);
  assert.ok(act(state, 2, 'buzz', { line: firstTruth }));
  assert.equal(score(state, 2), 1);
  assert.ok(act(state, 1, 'buzz', { line: firstTruth }), 'second to the buzzer is no mistake');
  assert.equal(score(state, 1), -1, 'and costs nothing');
  assert.equal(state.calls[firstTruth].seat, 2);
  readTo(state, secondTruth + 1);
  assert.ok(act(state, 1, 'buzz', { line: secondTruth }), 'the statement before is still open');
  assert.equal(score(state, 1), 0);
  readTo(state, 12);
  assert.equal(state.phase, 'recap');
  assert.equal(state.smuggled, 3);
  assert.deepEqual([0, 1, 2].map(seat => score(state, seat)), [3, 0, 1]);
});

test('only listeners may buzz, and only on what has just been said', () => {
  const state = game();
  assert.equal(act(state, 1, 'buzz', { line: 0 }), false, 'not before the talk begins');
  assert.equal(act(state, 1, 'start'), false, 'only the speaker starts');
  readTo(state, 5);
  assert.equal(act(state, 0, 'buzz', { line: 5 }), false, 'not the speaker');
  for (const line of [3, 6, -1, 1.5, '5', undefined]) assert.equal(act(state, 1, 'buzz', { line }), false, `line ${line}`);
  assert.equal(act(state, 1, 'next', { line: 5 }), false, 'listeners cannot move the talk on');
  assert.equal(act(state, 0, 'next', { line: 4 }), false, 'a double tap does not skip a statement');
  assert.equal(applySmuggledTruths(state, 1, { action: 'buzz', talk: 1, line: 5 }), false, 'another talk');
  for (const move of [null, undefined, 'buzz', {}, { action: 'constructor', talk: 0 }]) assert.equal(applySmuggledTruths(state, 1, move), false);
  assert.ok(state.players.every(player => player.score === 0));
});

test('a talk ends as soon as every truth has been found', () => {
  const state = game();
  const truths = lines(state, true);
  for (const line of truths) {
    readTo(state, line);
    act(state, 1, 'buzz', { line });
  }
  assert.equal(state.phase, 'recap');
  assert.equal(state.smuggled, 0);
  assert.equal(score(state, 1), 5);
  assert.equal(smuggledTruthsView(state, 2).said.length, truths.at(-1) + 1, 'nothing that was never said');
});

test('listeners are never sent an answer before it is called', () => {
  for (const captions of ['after', 'live']) {
    const state = game(3, { captions });
    assert.equal('script' in smuggledTruthsView(state, 1), false);
    assert.equal(smuggledTruthsView(state, 0).script.length, 12, 'the speaker can prepare');
    readTo(state, 6);
    act(state, 2, 'buzz', { line: 5 });
    const { script } = TOPICS.penguins;
    for (const seat of [1, 7]) {
      const view = smuggledTruthsView(state, seat);
      assert.equal('script' in view, false);
      assert.deepEqual(view.said.filter(statement => 'truth' in statement).map(statement => statement.line), [5]);
      const sent = JSON.stringify(view);
      assert.ok(!sent.includes('http'), 'only truths and myths have a source');
      assert.ok(!script.some(({ fact }) => fact && sent.includes(fact)), 'a correction would give a lie away');
      script.forEach(({ text }, index) => assert.equal(sent.includes(text), index < 6 || (index === 6 && captions === 'live'), `${captions} ${index}`));
    }
    readTo(state, 12);
    const { said } = smuggledTruthsView(state, 1);
    assert.equal(said.filter(statement => statement.truth && statement.source).length, 5);
    assert.equal(said.filter(statement => statement.truth === false && statement.fact && statement.source).length, 4, 'the myths are put right');
  }
});

test('everyone speaks once, then the best score wins', () => {
  for (let count = 3; count <= 8; count++) {
    const state = game(count);
    const spoke = [];
    while (!state.over) {
      spoke.push(speaker(state));
      readTo(state, 12);
      if (state.over) break;
      const { next } = smuggledTruthsView(state, 0);
      const other = state.order.find(seat => seat !== next);
      assert.equal(act(state, other, 'continue'), false, 'only the host or the next speaker');
      assert.ok(act(state, next, 'continue'));
    }
    assert.deepEqual(spoke, state.order);
    assert.equal(new Set(state.heard).size, count, 'a new topic each time');
    assert.deepEqual(state.over, { reason: 'won', winners: state.order }, 'five smuggled truths each');
    assert.equal(act(state, 0, 'continue', {}, true), false);
  }
});

test('topics come back only when all have been heard, oldest first', () => {
  const heard = Object.keys(TOPICS).reverse();
  const next = makeSmuggledTruths([0, 1, 2], {}, [], { heard: heard.slice(0, 8) });
  assert.deepEqual([next.topic, next.deck[0]].sort(), heard.slice(8).sort());
  assert.equal(next.deck[1], heard[0]);
});

test('the host can skip a talk, and buzzes already made still count', () => {
  const state = game();
  readTo(state, 3);
  act(state, 1, 'buzz', { line: 2 });
  assert.equal(act(state, 0, 'skip'), false);
  assert.ok(act(state, 1, 'skip', {}, true));
  assert.deepEqual([state.phase, state.talk, score(state, 0), score(state, 1)], ['ready', 1, 0, 1]);
  assert.ok(act(state, 1, 'skip', {}, true));
  assert.ok(act(state, 1, 'skip', {}, true), 'the last talk too');
  assert.deepEqual(state.over, { reason: 'won', winners: [1] });
  assert.equal(smuggledTruthsView(state, 0).title, undefined);
});

test('the game carries on without someone who leaves', () => {
  const state = game(4);
  readTo(state, 4);
  departSmuggledTruths(state, 0);
  assert.deepEqual([state.phase, speaker(state)], ['ready', 1], 'their own talk is dropped');
  departSmuggledTruths(state, 2);
  assert.equal(speaker(state), 1, 'a listener leaving changes nothing else');
  assert.equal(smuggledTruthsView(state, 2).me, undefined);
  readTo(state, 12);
  assert.equal(smuggledTruthsView(state, 1).next, 3);
  departSmuggledTruths(state, 3);
  assert.deepEqual(state.over, { reason: 'left', winners: [1] });

  const last = game(3);
  last.talk = 1;
  readTo(last, 12);
  departSmuggledTruths(last, 2);
  assert.equal(last.over.reason, 'won', 'the last speaker leaves while the talk before is being discussed');
});

test('a room at its message limit is scored as it stands', () => {
  const state = game();
  readTo(state, 3);
  act(state, 2, 'buzz', { line: 2 });
  endSmuggledTruths(state);
  assert.deepEqual(state.over, { reason: 'limit', winners: [2] });
  assert.equal(smuggledTruthsView(state, 1).title, undefined);
});

test('a buzz just after the speaker moves on is for the statement before', () => {
  const view = { line: 4, said: [{ line: 3 }] };
  assert.equal(buzzLine(view, GRACE - 1), 3);
  assert.equal(buzzLine(view, GRACE), 4);
  assert.equal(buzzLine({ line: 0, said: [] }, 0), 0);
  assert.equal(buzzLine({ line: 4, said: [{ line: 3, by: 1 }] }, 0), null, 'already called, so not a guess at the next one');
});

test('the words on screen name the speaker and the winners', () => {
  const state = game();
  assert.equal(smuggledTruthsStatus(smuggledTruthsView(state, 1), 1), 'P0 is getting ready');
  assert.equal(opening(smuggledTruthsView(state, 0)), 'Good evening. My talk is about penguins.');
  const players = [{ seat: 0, name: 'Ana', score: 1 }, { seat: 1, name: 'Bo', score: 1 }, { seat: 2, name: 'Cy', score: -1 }];
  assert.equal(smuggledTruthsOutcome({ players, over: { winners: [0] } }), 'Ana wins with 1 point');
  assert.equal(smuggledTruthsOutcome({ players, over: { winners: [0, 1] } }), 'Ana and Bo tie with 1 point');
  assert.equal(smuggledTruthsOutcome({ players, over: { winners: [2] } }), 'Cy wins with −1 points');
});
