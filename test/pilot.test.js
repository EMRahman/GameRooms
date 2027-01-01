import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { makeBoard, playLine } from '../public/dots-rules.js';
import { makeFourfoldBoard, dropCounter } from '../public/fourfold-rules.js';
import { makeMemoryBoard, flipCard, memoryWinner } from '../public/memory-rules.js';

test('closing a box scores and keeps the turn', () => {
  let board = makeBoard(4);
  const play = (axis, row, col) => { board = playLine(board, board.turn, { axis, row, col }); };
  play('h', 0, 0);
  play('v', 0, 0);
  play('v', 0, 1);
  assert.equal(board.turn, 1);
  play('h', 1, 0);
  assert.deepEqual(board.scores, [0, 1]);
  assert.equal(board.boxes[0], 1);
  assert.equal(board.turn, 1);
  assert.equal(playLine(board, 1, { axis: 'h', row: 1, col: 0 }), board);
});

const runtime = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' };
    }
    return nextResolve(specifier, context);
  },
});
const { default: worker, Budget } = await import('../worker/index.js');
const { GameRoom } = await import('../worker/room.js');
const { roomOptions, minSeats } = await import('../worker/protocol.js');
runtime.deregister();

function storage() {
  const db = new DatabaseSync(':memory:');
  const kv = new Map();
  let alarm;
  return {
    kv: {
      get: key => structuredClone(kv.get(key)),
      put: (key, value) => kv.set(key, structuredClone(value)),
    },
    sql: {
      exec(query, ...params) {
        const stmt = db.prepare(query);
        const rows = stmt.columns().length ? stmt.all(...params) : (stmt.run(...params), []);
        return { toArray: () => rows, one: () => rows[0] };
      },
    },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async setAlarm(value) { alarm = value; },
    async getAlarm() { return alarm; },
  };
}

test('public room creation stops at ten even with a higher setting', async () => {
  const budget = new Budget({ storage: storage() }, { DAILY_ROOM_LIMIT: '99' });
  const roomObjects = new Map();
  const env = {
    OWNER_KEY: 'test-owner-key',
    BUDGET: { getByName: () => budget },
    ROOM: { getByName: code => {
      if (!roomObjects.has(code)) roomObjects.set(code, new GameRoom(roomContext(), {}));
      return roomObjects.get(code);
    } },
  };
  const create = async (index, key = '', game = 'dots_and_boxes', options = undefined) => worker.fetch(new Request('https://games.example/api/rooms', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': `192.0.2.${index}`, 'X-Owner-Key': key },
    body: JSON.stringify({ game, options, clientId: crypto.randomUUID() }),
  }), env);
  // Node lacks the Worker-specific method. Preserve equal-length constant-time comparison.
  const { timingSafeEqual } = await import('node:crypto');
  crypto.subtle.timingSafeEqual = (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b));
  try {
    assert.equal((await create(1, env.OWNER_KEY)).status, 201);
    // Only two public rooms a day may be unlimited Landlord. A refusal uses no room slot.
    const unlimited = await Promise.all([30, 31, 32].map(i => create(i, '', 'landlord', { rounds: 0 })));
    assert.deepEqual(unlimited.map(res => res.status), [201, 201, 429]);
    assert.equal((await unlimited[2].json()).reason, 'unlimited');
    assert.equal((await create(33, '', 'landlord', { rounds: 40 })).status, 201);
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => create(i + 2, '', ['dots_and_boxes', 'fourfold', 'go', 'memory_match'][i % 4])));
    assert.equal(results.filter(res => res.status === 201).length, 6);
    const refused = results.find(res => res.status === 429);
    assert.ok((await refused.json()).resetsAt > Date.now());
    assert.equal((await create(20, 'wrong-key')).status, 429);
    assert.equal((await create(20, env.OWNER_KEY)).status, 201);
    assert.equal((await create(21, env.OWNER_KEY, 'landlord', { rounds: 0 })).status, 201);
  } finally {
    delete crypto.subtle.timingSafeEqual;
  }
});

function roomContext() {
  globalThis.WebSocketRequestResponsePair ??= class {};
  return { storage: storage(), setWebSocketAutoResponse() {}, getWebSockets: () => [] };
}

function socket(sockets) {
  let attachment;
  const ws = {
    readyState: WebSocket.OPEN,
    deserializeAttachment: () => attachment,
    serializeAttachment: data => { attachment = data; },
    messages: [],
    send(raw) { this.messages.push(JSON.parse(raw)); },
    close() { this.readyState = WebSocket.CLOSED; },
  };
  sockets.push(ws);
  return ws;
}

test('two seats finish a full game, reconnect, chat and rematch', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  assert.equal(room.info(), null);
  await room.initialize(ids[0], 'dots_and_boxes', { size: 4 });
  const a = socket(sockets);
  const b = socket(sockets);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  await send(a, 'hello', { clientId: ids[0] });
  await send(b, 'hello', { clientId: ids[1] });
  await send(b, 'chat', { text: 'Good luck' });
  let board = makeBoard(4);
  let seq = 0;
  for (const axis of ['h', 'v']) {
    for (let row = 0; row < (axis === 'h' ? 5 : 4); row++) {
      for (let col = 0; col < (axis === 'h' ? 4 : 5); col++) {
        const data = { axis, row, col };
        await send([a, b][board.turn], 'move', { round: 1, seq: ++seq, data });
        const msg = a.messages.at(-1);
        assert.deepEqual(msg, b.messages.at(-1));
        assert.equal(msg.t, 'move');
        board = playLine(board, msg.seat, msg.data);
      }
    }
  }
  assert.equal(board.scores[0] + board.scores[1], 16);
  const reconnected = socket(sockets);
  await send(reconnected, 'hello', { clientId: ids[1] });
  const welcome = reconnected.messages[0];
  assert.equal(welcome.log.length, 40);
  assert.equal(welcome.chat[0].text, 'Good luck');
  assert.equal(welcome.seat, 1);
  await send(a, 'rematch');
  assert.equal(reconnected.messages.at(-1).round, 2);
  assert.equal(reconnected.messages.at(-1).t, 'started');
});


test('Fourfold stops accepting drops into a full column', () => {
  let board = makeFourfoldBoard();
  for (let i = 0; i < 6; i++) board = dropCounter(board, board.turn, { col: 3 });
  assert.equal(board.moves, 6);
  assert.equal(dropCounter(board, board.turn, { col: 3 }), board);
  assert.equal(dropCounter(board, 1 - board.turn, { col: 4 }), board);
});

test('Fourfold relays a win to both seats and rebuilds it on reconnect', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await room.initialize(ids[0], 'fourfold', {});
  assert.equal(room.info().game, 'fourfold');

  const players = [socket(sockets), socket(sockets)];
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'move', { round: 1, seq: 1, data: { col: 7 } });
  assert.equal(players[0].messages.at(-1).code, 'bad_request');

  const columns = [0, 0, 1, 1, 2, 2, 3];
  let board = makeFourfoldBoard();
  for (const [index, col] of columns.entries()) {
    await send(players[board.turn], 'move', { round: 1, seq: index + 1, data: { col } });
    const msg = players[0].messages.at(-1);
    assert.deepEqual(msg, players[1].messages.at(-1));
    board = dropCounter(board, msg.seat, msg.data);
  }
  assert.equal(board.winner, 0);
  assert.equal(board.winningCells.length, 4);

  const peer = socket(sockets);
  await send(peer, 'hello', { clientId: ids[1] });
  const welcome = peer.messages[0];
  assert.equal(welcome.game, 'fourfold');
  assert.deepEqual(welcome.log.reduce((state, move) => dropCounter(state, move.seat, move.data), makeFourfoldBoard()), board);
  await send(players[0], 'rematch');
  assert.equal(peer.messages.at(-1).round, 2);
});

test('Memory Match keeps turns on a match and rotates through the occupied seats on a miss', () => {
  let board = makeMemoryBoard({ level: 'expert' }, 1234, [1, 3, 4]);
  assert.deepEqual(board.deck, makeMemoryBoard({ level: 'expert' }, 1234, [1, 3, 4]).deck);
  assert.equal(board.deck.length, 36);
  const first = 0;
  const wrong = board.deck.findIndex(pair => pair !== board.deck[first]);
  board = flipCard(board, 1, { card: first });
  board = flipCard(board, 1, { card: wrong });
  assert.equal(board.turn, 3);
  assert.equal(board.revealed, null);
  assert.equal(flipCard(board, 1, { card: first }), board);
  for (let pair = 0; pair < 18; pair++) {
    for (const [card, value] of board.deck.entries()) {
      if (value === pair) board = flipCard(board, 3, { card });
    }
    assert.equal(board.turn, 3);
  }
  assert.equal(board.scores[3], 18);
  assert.equal(memoryWinner(board), 3);
});

test('Memory Match fixes the round roster and replays the shared deck on reconnect', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'memory_match', { level: 'classic' });
  assert.equal(room.info().maxSeats, 5);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = [socket(sockets), socket(sockets), socket(sockets)];
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'start');
  const started = players[0].messages.at(-1);
  assert.deepEqual(started.roundSeats, [0, 1, 2]);
  assert.deepEqual(players[2].messages.at(-1), started);
  await send(players[0], 'move', { round: 1, seq: 1, data: { card: 4 } });
  const extra = socket(sockets);
  await send(extra, 'hello', { clientId: ids[3] });
  assert.equal(extra.readyState, WebSocket.CLOSED);

  players[2].close();
  await send(players[0], 'vacate', { seat: 2 });
  const replacement = socket(sockets);
  await send(replacement, 'hello', { clientId: ids[4] });
  const welcome = replacement.messages[0];
  assert.equal(welcome.seat, 2);
  assert.equal(welcome.seed, started.seed);
  assert.deepEqual(welcome.roundSeats, started.roundSeats);
  const replay = welcome.log.reduce((state, move) => flipCard(state, move.seat, move.data),
    makeMemoryBoard(welcome.options, welcome.seed, welcome.roundSeats));
  assert.equal(replay.revealed, 4);
  await send(players[0], 'rematch');
  assert.equal(replacement.messages.at(-1).round, 2);
  assert.deepEqual(replacement.messages.at(-1).roundSeats, started.roundSeats);
});


test('Northstar keeps fleets private while validating deployment, shots and reconnects', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await room.initialize(ids[0], 'northstar', {});
  const players = [socket(sockets), socket(sockets)];
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  const [a, b] = players.map(ws => ws.messages.at(-1));
  assert.equal(a.seed, null);
  assert.equal(a.view.stage, 'deployment');
  assert.deepEqual(a.view.fleet.map(ship => ship.cells.length), [5, 4, 3, 3, 2]);
  assert.deepEqual(Object.keys(a.view).sort(), [
    'enemySunk', 'fleet', 'incoming', 'lastShot', 'locked', 'outgoing', 'stage', 'sunkShips', 'turn', 'winner',
  ]);

  let seq = 1;
  async function action(seat, data, accepted = true) {
    await send(players[seat], 'move', { round: 1, seq, data });
    const msg = players[seat].messages.at(-1);
    if (accepted) {
      assert.equal(msg.t, 'state');
      assert.equal(msg.seq, seq++);
    } else assert.equal(msg.code, 'bad_request');
    return msg.view;
  }

  const enemy = b.view.fleet.flatMap(ship => ship.cells);
  const miss = b.view.incoming.findIndex((_, point) => !enemy.includes(point));
  await action(0, { action: 'fire', point: miss }, false);
  await action(0, { action: 'lock' });
  await action(0, { action: 'shuffle' }, false);
  await action(1, { action: 'lock' });
  await action(1, { action: 'fire', point: 0 }, false);
  assert.deepEqual((await action(0, { action: 'fire', point: enemy[0] })).sunkShips, []);
  await action(0, { action: 'fire', point: enemy[0] }, false);
  assert.equal((await action(0, { action: 'fire', point: miss })).turn, 1);

  const peer = socket(sockets);
  await send(peer, 'hello', { clientId: ids[0] });
  const welcome = peer.messages[0];
  assert.deepEqual(welcome.log, []);
  assert.deepEqual(welcome.view.fleet, a.view.fleet);
  assert.equal(welcome.view.outgoing[enemy[0]], 'hit');
  assert.equal(welcome.view.outgoing[miss], 'miss');
  players[0] = peer;

  const ownPoints = a.view.fleet.flatMap(ship => ship.cells);
  const replyMiss = a.view.incoming.findIndex((_, point) => !ownPoints.includes(point));
  await action(1, { action: 'fire', point: replyMiss });
  const first = b.view.fleet[0];
  for (const point of first.cells.slice(1)) await action(0, { action: 'fire', point });
  assert.deepEqual(peer.messages.at(-1).view.sunkShips, [first]);
  for (const point of enemy.slice(first.cells.length)) await action(0, { action: 'fire', point });
  assert.equal(peer.messages.at(-1).view.winner, 0);
  assert.equal(peer.messages.at(-1).view.enemySunk.length, 5);
  await send(peer, 'rematch');
  assert.equal(peer.messages.at(-1).round, 2);
  assert.equal(peer.messages.at(-1).view.stage, 'deployment');
});

test('Iron Routes sends each seat only its own hand and accepts simultaneous ticket choices', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'iron_routes', {});
  assert.equal(room.info().maxSeats, 5);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'start');
  const views = players.map(ws => ws.messages.at(-1).view);
  assert.equal(players[0].messages.at(-1).seed, null);
  assert.ok(views.every((view, seat) => view.me.pending.length === 3 && view.setup && view.players[seat].cards === 4));
  assert.notDeepEqual(views[0].me.pending, views[1].me.pending);
  for (const view of views) assert.ok(view.players.every(player => !('hand' in player) && !('pending' in player)));

  // Every seat answers from the same starting seq. The server orders them and accepts all three.
  for (const [seat, ws] of players.entries()) {
    await send(ws, 'move', { round: 1, seq: 1, data: { action: 'tickets', keep: views[seat].me.pending.slice(0, 2) } });
  }
  const after = players.map(ws => ws.messages.at(-1));
  assert.ok(after.every(msg => msg.t === 'state' && msg.seq === 3));
  assert.equal(after[0].view.setup, false);
  assert.equal(after[0].view.turn, 0);
  assert.deepEqual(after[1].view.me.tickets, views[1].me.pending.slice(0, 2));

  await send(players[1], 'move', { round: 1, seq: 4, data: { action: 'draw', source: 'deck' } });
  assert.equal(players[1].messages.at(-1).code, 'bad_request');
  await send(players[0], 'move', { round: 1, seq: 4, data: { action: 'draw', source: 'deck' } });
  assert.equal(players[2].messages.at(-1).view.players[0].cards, 5);
  assert.equal(players[2].messages.at(-1).view.phase, 'draw2');

  const peer = socket(sockets);
  await send(peer, 'hello', { clientId: ids[0] });
  const welcome = peer.messages[0];
  assert.deepEqual(welcome.log, []);
  assert.equal(welcome.view.me.tickets.length, 2);
  assert.equal(Object.values(welcome.view.me.hand).reduce((a, b) => a + b, 0), 5);
  await send(peer, 'rematch');
  assert.equal(peer.messages.at(-1).code, 'bad_request');
});

test('Landlord runs on the server with the chosen game length and hides deck order', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'landlord', { rounds: 15 });
  assert.equal(room.info().maxSeats, 6);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'start');
  const started = players[1].messages.at(-1);
  assert.equal(started.t, 'started');
  assert.equal(started.seed, null);
  assert.equal(started.view.rounds, 15);
  assert.equal(started.view.me, 1);
  assert.equal(started.view.turn, 0);
  assert.equal(started.view.decks, undefined);

  await send(players[1], 'move', { round: 1, seq: 1, data: { action: 'roll' } });
  assert.equal(players[1].messages.at(-1).code, 'bad_request');
  await send(players[0], 'move', { round: 1, seq: 1, data: { action: 'roll' } });
  const after = players[2].messages.at(-1);
  assert.equal(after.t, 'state');
  assert.equal(after.view.rolled, 1);
  assert.ok(after.view.dice.every(die => die >= 1 && die <= 6));
});


test('Conquest runs on the server and keeps hands and deployments private', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await room.initialize(ids[0], 'conquest', { rounds: 10 });
  assert.equal(room.info().maxSeats, 6);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'start');
  const started = players[1].messages.at(-1);
  assert.equal(started.t, 'started');
  assert.equal(started.seed, null);
  assert.equal(started.view.rounds, 10);
  assert.equal(started.view.phase, 'setup');
  assert.equal(started.view.deck, 51);
  assert.equal(started.view.players[0].cards, 0);
  assert.ok(!('deploy' in started.view.players[0]));
  const own = started.view.owner.indexOf(1);
  await send(players[1], 'move', { round: 1, seq: 1, data: { action: 'deploy', place: { [own]: started.view.pool } } });
  const other = players[0].messages.at(-1);
  assert.equal(other.t, 'state');
  assert.equal(other.view.armies[own], 1, 'the other seat saw a hidden deployment');
  assert.equal(other.view.players[1].ready, true);
  assert.equal(other.view.turn, 0);
  await send(players[1], 'rematch');
  assert.equal(players[1].messages.at(-1).code, 'bad_request');
});

test('a server-run game still in progress is scored when the room reaches its limit', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await room.initialize(ids[0], 'conquest', {});
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (const [seat, ws] of players.entries()) await send(ws, 'hello', { clientId: ids[seat] });
  await send(players[0], 'start');
  const setCount = count => { const r = room.room; r.count = count; room.room = r; };

  // A chat message that uses the last of the allowance ends the game too.
  setCount(3999);
  await send(players[1], 'chat', { text: 'last word' });
  const scored = players[0].messages.at(-1);
  assert.equal(scored.t, 'state');
  assert.equal(scored.seq, 1);
  assert.equal(scored.view.over.reason, 'limit');
  assert.ok(scored.view.winner === 0 || scored.view.winner === 1);
  await send(players[0], 'chat', { text: 'one more' });
  assert.equal(players[0].messages.at(-1).code, 'room_limit');
  await send(players[0], 'rematch');
  assert.equal(players[0].messages.at(-1).code, 'room_limit');

  // A move that reaches the limit is applied, then the game is scored.
  await send(players[0], 'end');
  setCount(0);
  await send(players[0], 'start');
  setCount(3999);
  const view = players[1].messages.at(-1).view;
  await send(players[1], 'move', { round: 2, seq: 1, data: { action: 'deploy', place: { [view.owner.indexOf(1)]: view.pool } } });
  const after = players[0].messages.at(-1);
  assert.equal(after.view.players[1].ready, false, 'setup ended, so nobody is waiting to deploy');
  assert.equal(after.view.over.reason, 'limit');
});

test('Nightfall needs four players, keeps roles private and carries on when someone leaves', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 6 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'nightfall', { theme: 'mafia' });
  assert.equal(room.info().maxSeats, 16);
  assert.deepEqual(roomOptions('nightfall', { theme: 'mafia' }), { theme: 'mafia' });
  assert.deepEqual(roomOptions('nightfall', { eyes: 'open' }), { theme: 'werewolf' }, 'a page from before eyes were always closed');
  assert.equal(roomOptions('nightfall', { theme: 'vampire' }), null);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (const seat of [0, 1, 2]) await send(players[seat], 'hello', { clientId: ids[seat], name: `Name ${seat}` });
  await send(players[0], 'start');
  assert.equal(players[0].messages.at(-1).code, 'bad_request');
  for (const seat of [3, 4, 5]) await send(players[seat], 'hello', { clientId: ids[seat], name: `Name ${seat}` });
  assert.equal(players[5].messages[0].minSeats, 4);
  await send(players[0], 'start');
  const { view } = players[4].messages.at(-1);
  assert.equal(view.theme, 'mafia');
  assert.equal(view.players[2].name, 'Name 2');
  assert.deepEqual(view.players.filter(player => player.role).map(player => player.seat), [4]);

  const next = { action: 'next', phase: 'reveal', day: 0 };
  await send(players[1], 'move', { round: 1, seq: 1, data: next });
  assert.equal(players[1].messages.at(-1).code, 'bad_request', 'only the host moves the game on');
  await send(players[1], 'end');
  assert.equal(players[1].messages.at(-1).code, 'bad_request', 'only the host ends the game');
  await send(players[0], 'move', { round: 1, seq: 1, data: next });
  assert.equal(players[3].messages.at(-1).view.phase, 'night');

  const heard = players[0].messages.length;
  await send(players[1], 'chat', { text: 'psst' });
  assert.equal(players[1].messages.at(-1).code, 'bad_request', 'the room chat rests at night');
  assert.ok(!players[0].messages.slice(heard).some(msg => msg.t === 'chat'));

  // A citizen leaves; the round continues and the next seq follows on.
  const leaver = room.room.state.players.findLast(player => player.role === 'citizen').seat;
  await send(players[leaver], 'leave');
  const other = players.find((_, seat) => seat !== leaver);
  const state = other.messages.at(-1);
  assert.equal(state.t, 'state');
  assert.equal(state.seq, 2);
  assert.equal(state.roundSeats.length, 5);
  assert.equal(state.view.players[leaver].out.how, 'left');
  assert.equal(room.room.phase, 'playing');

  // An offline player can be taken out by the host too.
  const host = room.room.hostSeat;
  const offline = room.room.state.players.findLast(player => player.alive && player.seat !== host).seat;
  players[offline].close();
  await send(players[host], 'vacate', { seat: offline });
  assert.equal(players[host].messages.at(-1).view.players[offline].alive, false);
  await send(players[host], 'end');
  assert.equal(room.room.phase, 'lobby');
});

test('Nightfall lets latecomers watch, takes leavers back and starts without anyone offline', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 7 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'nightfall', { theme: 'werewolf' });
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const enter = async (index, name) => {
    const ws = socket(sockets);
    await send(ws, 'hello', { clientId: ids[index], name });
    return ws;
  };
  const players = [];
  for (let index = 0; index < 5; index++) players.push(await enter(index, `Name ${index}`));
  await send(players[0], 'start');
  const next = async () => {
    const { phase, day } = room.room.state;
    await send(players[0], 'move', { round: room.room.round, seq: 1, data: { action: 'next', phase, day } });
  };
  await next();

  // One player leaves. A newcomer must not be given that seat, which would show them every role.
  const leaver = room.room.state.players.findLast(player => player.role !== 'killer').seat;
  if (leaver === 0) players[0] = players.splice(1, 1, players[0])[0];
  await send(players.find(ws => ws.deserializeAttachment().seat === leaver), 'leave');
  const late = await enter(5, 'Late');
  const { seat, view } = late.messages.find(msg => msg.t === 'welcome');
  assert.equal(seat, 5);
  assert.equal(view.me, undefined);
  assert.deepEqual(view.players.filter(player => 'role' in player).map(player => player.seat), [leaver], 'only the card turned face up');
  assert.deepEqual(room.room.roundSeats.includes(5), false, 'not part of this round');
  // The one who left may come back to watch, in a seat of their own.
  const back = await enter(leaver, 'Back');
  assert.equal(back.messages.find(msg => msg.t === 'welcome').seat, 6);

  // The next round deals in everyone who is here, and nobody who is not.
  const { endNightfall } = await import('../public/nightfall-rules.js');
  const { room: saved } = room;
  endNightfall(saved.state);
  room.room = saved;
  const asleep = [0, 1, 2, 3, 4].find(index => index !== leaver && index !== saved.hostSeat);
  players.find(ws => ws.deserializeAttachment().seat === asleep).close();
  const host = sockets.find(ws => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment()?.seat === saved.hostSeat);
  await send(host, 'chat', { text: 'Sorry about that' });
  await new Promise(resolve => setTimeout(resolve, 5));
  await send(host, 'rematch');
  assert.equal(room.room.round, 2);
  assert.deepEqual(room.room.roundSeats, [0, 1, 2, 3, 4, 5, 6].filter(index => index !== leaver && index !== asleep));
  assert.ok(late.messages.at(-1).view.me.role);
  const awake = await enter(asleep, 'Awake');
  const welcome = awake.messages.find(msg => msg.t === 'welcome');
  assert.ok(welcome.chat.at(-1).ts < welcome.startedAt, 'talk from the last game can be told apart');
  assert.deepEqual([welcome.seat, welcome.view.me], [asleep, undefined], 'back in their own seat, to watch until the next deal');
});

test('A Nightfall round begun before a deploy still keeps a leaver\'s seat from latecomers', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 6 }, () => crypto.randomUUID());
  await room.initialize(ids[0], 'nightfall', { theme: 'werewolf' });
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  for (let seat = 0; seat < 5; seat++) await send(players[seat], 'hello', { clientId: ids[seat], name: `Name ${seat}` });
  await send(players[0], 'start');
  // Rounds saved by the earlier Worker have neither of these.
  const { room: saved } = room;
  delete saved.dealt;
  delete saved.startedAt;
  room.room = saved;
  const leaver = saved.state.players.findLast(player => player.role !== 'killer' && player.seat).seat;
  await send(players[leaver], 'leave');
  await send(players[5], 'hello', { clientId: ids[5], name: 'Late' });
  const { seat, view } = players[5].messages.find(msg => msg.t === 'welcome');
  assert.deepEqual(view.players.filter(player => 'role' in player).map(player => player.seat), [leaver], 'only the card turned face up');
  assert.deepEqual([seat, view.me], [5, undefined]);
});

test('Smuggled Truths sends the script only to the speaker, and a rematch brings new topics', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = Array.from({ length: 4 }, () => crypto.randomUUID());
  assert.deepEqual(roomOptions('smuggled_truths', {}), { captions: 'after' });
  assert.equal(roomOptions('smuggled_truths', { captions: 'never' }), null);
  await room.initialize(ids[0], 'smuggled_truths', { captions: 'after' });
  assert.equal(room.info().maxSeats, 8);
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const players = ids.map(() => socket(sockets));
  const viewOf = seat => players[seat].messages.findLast(msg => msg.view).view;
  const move = (seat, data) => send(players[seat], 'move', { round: room.room.round, seq: 1, data: { talk: room.room.state.talk, ...data } });
  for (const seat of [0, 1]) await send(players[seat], 'hello', { clientId: ids[seat], name: `Name ${seat}` });
  await send(players[0], 'start');
  assert.equal(players[0].messages.at(-1).code, 'bad_request', 'two players are not enough');
  await send(players[2], 'hello', { clientId: ids[2], name: 'Name 2' });
  await send(players[0], 'start');

  const topics = [];
  const playThrough = async () => {
    while (!room.room.state.over) {
      const { turn } = viewOf(0);
      topics.push(room.room.state.topic);
      await move(turn, { action: 'start' });
      for (const seat of [0, 1, 2]) assert.equal('script' in viewOf(seat), seat === turn);
      while (room.room.state.phase === 'talk') await move(turn, { action: 'next', line: room.room.state.line });
      if (!room.room.state.over) await move(0, { action: 'continue' });
    }
  };
  const first = viewOf(0).turn;
  await move(first, { action: 'start' });
  const listener = (first + 1) % 3;
  const text = viewOf(first).script[0].text;
  assert.ok(!JSON.stringify(viewOf(listener)).includes(text), 'the statement being read is not sent out');
  await move(listener, { action: 'buzz', line: 0 });
  assert.ok(JSON.stringify(viewOf(listener)).includes(text), 'until somebody calls it');

  // A latecomer watches: no part in the game, and none of its secrets.
  await send(players[3], 'hello', { clientId: ids[3], name: 'Late' });
  assert.equal(viewOf(3).me, undefined);
  assert.ok(!('script' in viewOf(3)));
  await move(3, { action: 'buzz', line: 0 });
  assert.equal(players[3].messages.at(-1).code, 'bad_request');
  players[3].close();

  topics.push(room.room.state.topic);
  while (room.room.state.phase === 'talk') await move(first, { action: 'next', line: room.room.state.line });
  await move(0, { action: 'continue' });
  await playThrough();
  for (let round = 2; round <= 3; round++) {
    await send(players[0], 'rematch');
    assert.equal(room.room.round, round);
    await playThrough();
  }
  assert.equal(topics.length, 9);
  assert.equal(new Set(topics).size, 9, 'no topic comes round twice while there are new ones');

  // The game goes on without a leaver, until only one player is left.
  await send(players[0], 'rematch');
  const leaver = viewOf(0).turn;
  await send(players[leaver], 'leave');
  assert.equal(room.room.phase, 'playing');
  const [stays, goes] = [0, 1, 2].filter(seat => seat !== leaver);
  assert.notEqual(viewOf(stays).turn, leaver);
  await send(players[goes], 'leave');
  assert.deepEqual(viewOf(stays).over, { reason: 'left', winners: [stays] });
});

test('relay games keep the 2,000-message allowance', async () => {
  const { messageLimit } = await import('../worker/protocol.js');
  assert.equal(messageLimit('dots_and_boxes'), 2000);
  assert.equal(messageLimit('go'), 2000);
  assert.equal(messageLimit('conquest'), 4000);
  assert.equal(messageLimit('northstar'), 4000);
});

test('End game and leave return the room to the lobby without replaying old moves', async () => {
  const context = roomContext();
  const sockets = [];
  context.getWebSockets = () => sockets;
  const room = new GameRoom(context, {});
  const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await room.initialize(ids[0], 'dots_and_boxes', { size: 4 });
  const send = (ws, t, fields) => room.webSocketMessage(ws, JSON.stringify({ t, v: 1, ...fields }));
  const a = socket(sockets);
  const b = socket(sockets);
  await send(a, 'hello', { clientId: ids[0] });
  await send(b, 'hello', { clientId: ids[1] });
  assert.equal(b.messages.at(-1).t, 'started');
  await send(a, 'move', { round: 1, seq: 1, data: { axis: 'h', row: 0, col: 0 } });

  // Any seated player can end the game; it does not start again by itself.
  await send(b, 'end');
  assert.equal(a.messages.at(-1).t, 'ended');
  assert.equal(room.room.phase, 'lobby');
  assert.equal(room.room.roundSeats, undefined);
  assert.ok(!a.messages.some(msg => msg.t === 'started' && msg.round === 2));

  // The host starts again by hand from the lobby.
  await send(a, 'start');
  assert.equal(b.messages.at(-1).round, 2);

  // Leaving mid-game ends it for the remaining player.
  await send(b, 'leave');
  assert.equal(b.readyState, WebSocket.CLOSED);
  assert.equal(a.messages.at(-2).t, 'ended');
  assert.equal(room.room.phase, 'lobby');

  // Rejoining the lobby sends no old moves to replay. The next arrival completes a round.
  const c = socket(sockets);
  await send(c, 'hello', { clientId: ids[1] });
  assert.equal(c.messages[0].t, 'welcome');
  assert.equal(c.messages[0].phase, 'lobby');
  assert.deepEqual(c.messages[0].log, []);
  assert.equal(a.messages.at(-1).t, 'started');
  assert.equal(a.messages.at(-1).round, 3);
  assert.equal(c.messages.at(-1).t, 'started');
  assert.equal(c.messages.at(-1).round, 3);
});

test('room stats count today\'s rooms and the rooms with someone connected', async () => {
  const budget = new Budget({ storage: storage() }, { DAILY_ROOM_LIMIT: '4' });
  assert.deepEqual(await budget.stats().then(({ roomsToday, inUse, dailyLimit }) => ({ roomsToday, inUse, dailyLimit })),
    { roomsToday: 0, inUse: 0, dailyLimit: 4 });
  await budget.claim('192.0.2.1', false);
  await budget.claim('192.0.2.2', false);
  await budget.setLive('ABCDE', true);
  await budget.setLive('ABCDE', true);
  await budget.setLive('FGHJK', true);
  await budget.setLive('FGHJK', false);
  const stats = await budget.stats();
  assert.equal(stats.roomsToday, 2);
  assert.equal(stats.remaining, 2);
  assert.equal(stats.inUse, 1);
});

test('GitHub Pages can access production rooms while other origins remain blocked', async () => {
  const endpoint = 'https://gamerooms.ehsanr-web.workers.dev/api/stats';
  const env = { BUDGET: { getByName: () => ({ stats: async () => ({ remaining: 5 }) }) } };
  const headers = { Origin: 'https://emrahman.github.io' };
  const preflight = await worker.fetch(new Request(endpoint, { method: 'OPTIONS', headers }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), headers.Origin);
  const response = await worker.fetch(new Request(endpoint, { headers }), env);
  assert.equal(response.headers.get('access-control-allow-origin'), headers.Origin);
  assert.equal((await response.json()).remaining, 5);
  const denied = await worker.fetch(new Request(endpoint, { headers: { Origin: 'https://example.com' } }), env);
  assert.equal(denied.status, 403);
  const otherDeployment = await worker.fetch(new Request('https://other.workers.dev/api/stats', { headers }), env);
  assert.equal(otherDeployment.status, 403);
});

test('Angel rooms require enough players for two attackers', () => {
  const options = roomOptions('nightfall', { angel: true, seer: false, doctor: false });
  assert.deepEqual(options, { theme: 'werewolf', angel: true, seer: false, doctor: false });
  assert.equal(minSeats('nightfall', options), 7);
  assert.equal(minSeats('nightfall', { angel: false }), 4);
  assert.equal(roomOptions('nightfall', { angel: 'true' }), null);
});
