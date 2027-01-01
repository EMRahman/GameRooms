import { makeBoard, playLine } from './dots-rules.js';
import { makeFourfoldBoard, dropCounter } from './fourfold-rules.js';
import { drawFourfold } from './fourfold-board.js';
import { GO_SIZES, makeGoBoard, playGo } from './go-rules.js';
import { drawGo } from './go-board.js';
import { MEMORY_LEVELS, makeMemoryBoard, flipCard, memoryWinner } from './memory-rules.js';
import { drawMemory } from './memory-board.js';
import { drawNorthstar } from './northstar-board.js';
import { drawIronRoutes, drawMapPreview, mapPeek } from './iron-routes-board.js';
import { MAPS, MAP_IDS, DEFAULT_MAP } from './iron-routes-rules.js';
import { ROUND_CHOICES } from './landlord-rules.js';
import { drawLandlord } from './landlord-board.js';
import { ROUND_CHOICES as CONQUEST_ROUNDS } from './conquest-rules.js';
import { drawConquest } from './conquest-board.js';
import { THEME_IDS, DEFAULT_THEME, mayChatNightfall } from './nightfall-rules.js';
import { THEMES, drawNightfall, isNight, nightfallOutcome, nightfallStatus } from './nightfall-board.js';
import { drawSmuggledTruths, smuggledTruthsOutcome, smuggledTruthsStatus } from './smuggled-truths-board.js';

const apiOrigin = location.origin === 'https://emrahman.github.io' && location.pathname.startsWith('/GameRooms/')
  ? 'https://gamerooms.ehsanr-web.workers.dev' : location.origin;
const apiUrl = path => new URL(path, apiOrigin);

const $ = id => document.getElementById(id);
const inviteCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
const codePattern = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{5}$/;
const games = {
  dots_and_boxes: {
    title: 'Boxed In',
    players: '2 players',
    subtitle: 'Dots and Boxes',
    rules: 'Draw a line between two dots. Close a box to score and go again. Most boxes wins.',
    sizes: [4, 5, 6],
    make: ({ size }) => makeBoard(size),
    move: playLine,
    result: board => board.boxes.includes(null) ? undefined : dotsWinner(board.scores),
  },
  fourfold: {
    title: 'Fourfold',
    players: '2 players',
    subtitle: 'Four in a Row',
    rules: 'Choose a column to drop a counter. Connect four horizontally, vertically, or diagonally to win.',
    make: makeFourfoldBoard,
    move: dropCounter,
    result: board => board.finished ? board.winner : undefined,
    draw: (container, board, submit) => drawFourfold(container, submit),
  },
  go: {
    title: 'Go',
    players: '2 players',
    subtitle: 'Area scoring · 6.5 komi',
    rules: 'Black moves first. Surround territory and capture stones. Two passes score the board as it stands.',
    sizes: GO_SIZES,
    make: makeGoBoard,
    move: playGo,
    result: board => board.winner,
    draw: (container, board, submit) => drawGo(container, board.size, submit),
  },
  memory_match: {
    title: 'Memory Match',
    players: '2–5 players',
    subtitle: 'Find matching pairs',
    rules: 'Flip two cards. Find a pair to score and go again. A miss passes the turn.',
    setting: {
      key: 'level', label: 'Table size',
      choices: Object.entries(MEMORY_LEVELS).map(([key, level]) => [level.label, key]),
    },
    make: makeMemoryBoard,
    move: flipCard,
    result: memoryWinner,
    draw: drawMemory,
  },
  northstar: {
    title: 'Northstar',
    players: '2 players',
    subtitle: 'Hidden fleet battle',
    rules: 'Lock your fleet, then fire at the target grid. A hit earns another shot. Sink all five opposing ships to win.',
    authoritative: true,
    result: view => view.stage === 'finished' ? view.winner : undefined,
    status: (view, seat) => view.stage !== 'deployment' ? undefined
      : view.locked[seat] ? 'Waiting for the other fleet to lock' : 'Deploy your fleet',
    draw: (container, view, submit, seat) => drawNorthstar(container, seat, submit),
  },
  iron_routes: {
    title: 'Iron Routes',
    players: '2–5 players',
    subtitle: 'Railway building · 2–5 players',
    rules: 'Each turn, draw two train cards, claim a route with matching cards, take destination tickets, or build a station that borrows a rival’s track. Dashed tunnels can cost extra cards. Finished tickets score; unfinished ones cost their value. The longest line earns 12 points.',
    authoritative: true,
    setting: {
      key: 'map', label: 'Map', fallback: DEFAULT_MAP,
      choices: MAP_IDS.map(id => [MAPS[id].name, id]),
      // Each map choice shows a small preview above its name, and a magnifier to see it full size.
      decorate: decorateMap,
      className: 'map-options',
    },
    result: view => view.over ? view.winner : undefined,
    status: (view, seat) => !view.setup ? undefined
      : view.me?.pending.length ? 'Choose your starting tickets' : 'Waiting for others to choose tickets',
    draw: (container, view, submit, seat, nameOf) => drawIronRoutes(container, seat, submit, nameOf),
  },
  landlord: {
    title: 'Landlord',
    players: '2–6 players',
    subtitle: 'Property trading · 2–6 players',
    rules: 'Roll, move and buy streets. Unbought property goes to auction. Own a whole colour group to build houses and charge more rent. Trade on your turn. Bankrupt players are out; the richest player when time runs out wins. In an unlimited game, play goes on until one player is left; two unlimited rooms can open each day.',
    authoritative: true,
    setting: { key: 'rounds', label: 'Game length', choices: ROUND_CHOICES.map(n => [n ? `${n} rounds` : 'Unlimited', n]), fallback: 25 },
    result: view => view.over ? view.winner : undefined,
    status: (view, seat) => view.trade ? (view.turn === seat ? 'A trade offer for you' : 'Trade offer waiting')
      : view.auction ? (view.turn === seat ? 'Your bid' : 'Auction in progress') : undefined,
    draw: (container, view, submit, seat, nameOf) => drawLandlord(container, seat, submit, nameOf),
  },
  conquest: {
    title: 'Conquest',
    players: '2–6 players',
    subtitle: 'World domination · 2–6 players',
    rules: 'Territories are dealt at random. Each turn, reinforce, attack neighbours with dice, then fortify. Hold whole regions for bonus armies and trade card sets for more. Conquer the world, or hold the most territory when time runs out.',
    authoritative: true,
    setting: { key: 'rounds', label: 'Game length', choices: CONQUEST_ROUNDS.map(n => [`${n} rounds`, n]), fallback: 20 },
    result: view => view.over ? view.winner : undefined,
    status: (view, seat) => view.phase !== 'setup' ? undefined
      : view.turn === seat ? 'Place your starting armies' : 'Waiting for everyone to deploy',
    draw: (container, view, submit, seat, nameOf) => drawConquest(container, seat, submit, nameOf),
  },
  nightfall: {
    title: 'Nightfall',
    players: '4–16 players',
    subtitle: 'Werewolf or Mafia · 4–16 players',
    rules: 'For a group in one room, each with a phone, tablet or computer. Your device deals you a secret role. Whoever leads the game is the narrator: at night everyone closes their eyes, and the leader’s device calls each role in turn to open theirs, so keep its sound on and turned up. Other devices can read aloud too. The werewolves or Mafia pick someone to eliminate. Then everyone wakes, talks it over and votes someone out. Werewolves strike from the first night; the Mafia only meet on theirs. Best with six or more.',
    authoritative: true,
    // Playing in person: names matter, screens stay awake, and the invite steps aside during play.
    party: true,
    setting: { key: 'theme', label: 'Story', choices: THEME_IDS.map(id => [THEMES[id].title, id]), fallback: DEFAULT_THEME },
    guide: ({ theme }) => `./nightfall-demo.html#${theme}`,
    // "Mafia" alone, above a Citizen's card, reads like the player's own role.
    titleFor: options => `A game of ${THEMES[options.theme].title}`,
    result: view => view.over ? view.over.team : undefined,
    outcome: nightfallOutcome,
    status: nightfallStatus,
    mayChat: (view, seat) => mayChatNightfall(view, seat),
    draw: (container, view, submit) => drawNightfall(container, view, submit),
  },
  smuggled_truths: {
    title: 'Smuggled Truths',
    players: '3–8 players',
    subtitle: 'Bluffing talks · 3–8 players',
    rules: 'Take turns to read out a ready-made talk that is mostly lies, with five truths hidden in it. Everyone else has a buzzer. Call a truth to win a point, but call a lie and you lose one. The speaker scores a point for every truth that gets past the group. Play in one room or over a call: you need to hear each other.',
    authoritative: true,
    party: true,
    setting: {
      key: 'captions', label: 'Show each statement to listeners', fallback: 'after',
      choices: [['After it is said', 'after'], ['While it is said', 'live']],
    },
    result: view => view.over ? view.over.winners : undefined,
    outcome: smuggledTruthsOutcome,
    status: smuggledTruthsStatus,
    draw: (container, view, submit) => drawSmuggledTruths(container, view, submit),
  },
};

const pageGame = location.pathname.split('/').pop().replace(/\.html$/, '');
// The chosen size and table are remembered per page visit; each game falls back to its first option.
const chosen = { size: games.dots_and_boxes.sizes[0], level: Object.keys(MEMORY_LEVELS)[0], rounds: 25, map: DEFAULT_MAP, theme: DEFAULT_THEME, captions: 'after' };

function pickOption(container, options, value, onPick, decorate) {
  container.replaceChildren(...options.map(([label, option]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(option === value));
    button.textContent = label;
    button.onclick = () => {
      onPick(option);
      renderSetup();
    };
    // A decoration may wrap the button, and returns what goes in the list.
    return decorate?.(button, option) ?? button;
  }));
}

// Everything in the setup panel depends on the chosen game.
function renderSetup() {
  const game = $('game').value;
  const meta = games[game];
  $('setup-kicker').textContent = meta.subtitle;
  $('setup-title').textContent = meta.title;
  $('setup-rules').textContent = meta.rules;
  $('size-field').hidden = !meta.sizes;
  if (meta.sizes) {
    pickOption($('size-options'), meta.sizes.map(size => [`${size} × ${size}`, size]), chosen.size, value => { chosen.size = value; });
  }
  const { setting } = meta;
  $('level-field').hidden = !setting;
  if (setting) {
    // Games can share a setting key (Landlord and Conquest both use `rounds`) with different choices.
    if (!setting.choices.some(([, option]) => option === chosen[setting.key])) chosen[setting.key] = setting.fallback ?? setting.choices[0][1];
    $('level-label').textContent = setting.label;
    $('level-options').className = `segments ${setting.className ?? ''}`.trim();
    pickOption($('level-options'), setting.choices, chosen[setting.key], value => { chosen[setting.key] = value; }, setting.decorate);
  }
  $('nightfall-roles').hidden = game !== 'nightfall';
  if (game === 'nightfall') {
    for (const role of ['seer', 'doctor', 'angel']) {
      const [name, , , , explanation] = THEMES[chosen.theme].roles[role];
      $('nightfall-' + role).nextElementSibling.textContent = name;
      $(`nightfall-${role}-note`).textContent = explanation;
    }
  }
  $('no-options').hidden = Boolean(meta.sizes || setting);
  requireName(meta.party);
  showGuide($('setup-guide'), meta, chosen);
}

// ---------- Iron Routes map choices and full-size peek ----------
const mapStats = data => `${Object.keys(data.cities).length} cities · ${data.trains ?? 40} trains`;

function decorateMap(button, id) {
  const data = MAPS[id];
  const stats = document.createElement('small');
  stats.textContent = mapStats(data);
  button.prepend(drawMapPreview(id));
  button.append(stats);
  const peek = document.createElement('button');
  peek.type = 'button';
  peek.className = 'peek-btn';
  peek.setAttribute('aria-label', `See the ${data.name} map full size`);
  peek.title = 'See the map full size';
  peek.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M14.5 14.5L20 20M10 7v6M7 10h6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  peek.onclick = () => openPeek(id);
  const choice = document.createElement('div');
  choice.className = 'map-choice';
  choice.append(button, peek);
  return choice;
}

const peekView = mapPeek();
$('peek-map').replaceWith(peekView.element);
peekView.element.id = 'peek-map';
let peekId = DEFAULT_MAP;
function openPeek(id) {
  const data = MAPS[id];
  peekId = id;
  $('peek-title').textContent = data.name;
  $('peek-info').textContent = `${mapStats(data)} · ${data.routes.length} routes · ${data.tickets.length} tickets · ${data.blurb}`;
  $('peek-choose').textContent = id === chosen.map ? 'Use this map' : 'Choose this map';
  $('map-peek').showModal();
  peekView.show(id);
}
$('peek-choose').onclick = () => {
  chosen.map = peekId;
  renderSetup();
  $('map-peek').close();
  $('level-options').querySelector(`[aria-checked="true"]`)?.focus();
};
$('peek-close').onclick = $('peek-back').onclick = () => $('map-peek').close();
$('map-peek').onclick = event => {
  if (event.target === $('map-peek')) $('map-peek').close();
};

// Opens in a new tab, so nobody drops out of a room to read it.
function showGuide(link, meta, options) {
  link.hidden = !meta.guide;
  if (meta.guide) link.href = meta.guide(options);
}

// Players point fingers by name in a party game, so "Player 7" will not do.
function requireName(required = false) {
  $('name').required = required;
  $('name-optional').hidden = required;
}

function selectGame(game) {
  $('game').value = game;
  chosen.size = games[game].sizes?.[0] ?? chosen.size;
  renderSetup();
}

for (const card of document.querySelectorAll('.game-card')) {
  card.onclick = () => openSetup(card);
  card.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      card.onclick();
    }
  };
}

// Choosing a game opens its setup sheet, headed by a copy of the card's artwork.
function openSetup(card) {
  selectGame(card.dataset.game);
  const art = card.querySelector('.game-art').cloneNode(true);
  // The originals keep the ids, so the copy's gradient references still resolve.
  for (const element of art.querySelectorAll('[id]')) element.removeAttribute('id');
  $('setup-art').replaceChildren(art);
  createNotice();
  $('setup-dialog').showModal();
}
$('setup-close').onclick = () => $('setup-dialog').close();
// A click on the dialog itself, rather than its contents, landed on the backdrop.
$('setup-dialog').onclick = event => {
  if (event.target === $('setup-dialog')) $('setup-dialog').close();
};
selectGame(Object.hasOwn(games, pageGame) ? pageGame : 'dots_and_boxes');
$('name').value = localStorage.getItem('gamerooms-name') ?? '';
$('name').addEventListener('change', () => localStorage.setItem('gamerooms-name', $('name').value.trim()));
// The demonstration page links back to #nightfall, which opens that game's setup.
const linkedCard = [...document.querySelectorAll('.game-card')].find(card => `#${card.dataset.game}` === location.hash);
if (linkedCard && !inviteCode) openSetup(linkedCard);

// Touch screens have no hover, so these cards play when they scroll into view.
if (matchMedia('(hover: none)').matches) {
  const watcher = new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle('playing', entry.isIntersecting);
  }, { threshold: .7 });
  for (const card of document.querySelectorAll('[data-game="conquest"], [data-game="nightfall"], [data-game="smuggled_truths"]')) watcher.observe(card);
}
const id = () => localStorage.getItem('gamerooms-id') ?? createId();

function dotsWinner([first, second]) {
  if (first === second) return null;
  return first > second ? 0 : 1;
}

function createId() {
  const value = crypto.randomUUID();
  localStorage.setItem('gamerooms-id', value);
  return value;
}
function notice(text = '') {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}
// Create errors show inside the setup sheet, which covers the page notice.
function createNotice(text = '') {
  $('create-notice').hidden = !text;
  $('create-notice').textContent = text;
}
function inviteUrl(code) {
  const url = new URL('./', location.href);
  url.searchParams.set('room', code);
  return url;
}
// Shows how many rooms are left today and how many are in use right now.
async function loadRoomStats() {
  try {
    const stats = await (await fetch(apiUrl('/api/stats'), { cache: 'no-store' })).json();
    const resets = new Date(stats.resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
    $('room-stats').textContent = stats.remaining > 0
      ? `${stats.remaining} of ${stats.dailyLimit} rooms left today · ${stats.inUse} in use`
      : `All ${stats.dailyLimit} rooms for today are used · ${stats.inUse} in use · new rooms open at ${resets} UTC`;
    $('room-stats').hidden = false;
  } catch {
    // The create form still reports the limit if it is reached.
  }
}
if (!inviteCode) {
  loadRoomStats();
  setInterval(loadRoomStats, 60000);
}

$('join').onsubmit = event => {
  event.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  if (codePattern.test(code)) location.href = inviteUrl(code);
  else notice('Enter the five-character room code.');
};
$('create').onsubmit = async event => {
  event.preventDefault();
  const button = event.submitter;
  const game = $('game').value;
  button.disabled = true;
  createNotice();
  try {
    const headers = { 'Content-Type': 'application/json' };
    const key = $('owner-key').value.trim();
    if (key) headers['X-Owner-Key'] = key;
    const options = {};
    if (games[game].sizes) options.size = chosen.size;
    const { setting } = games[game];
    if (setting) options[setting.key] = chosen[setting.key];
    if (game === 'nightfall') {
      for (const role of ['seer', 'doctor', 'angel']) options[role] = $('nightfall-' + role).checked;
    }
    const res = await fetch(apiUrl('/api/rooms'), {
      method: 'POST', headers,
      body: JSON.stringify({ game, clientId: id(), options }),
    });
    const body = await res.json();
    if (!res.ok) {
      const opens = new Date(body.resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      createNotice(body.reason === 'unlimited' ? `Today’s unlimited games are used up. Choose a number of rounds, or try again at ${opens}.`
        : body.resetsAt ? `Room creation reopens at ${opens}.` : body.error);
      return;
    }
    location.href = new URL(`./${game}.html?room=${body.code}`, location.href);
  } catch {
    createNotice('Service busy. Try again shortly.');
  } finally {
    button.disabled = false;
  }
};

let session;
if (inviteCode) {
  document.querySelector('.intro').hidden = true;
  $('entry-actions').hidden = true;
  $('invite').insertBefore($('name').closest('.name-row'), $('invite').querySelector('button'));
  if (codePattern.test(inviteCode)) {
    $('invite').hidden = false;
    $('invite-title').textContent = `Join room ${inviteCode}`;
    $('invite').onsubmit = event => {
      event.preventDefault();
      session ??= enterRoom(inviteCode);
    };
    const autoJoin = sessionStorage.getItem(`playing:${inviteCode}`) || Object.hasOwn(games, pageGame);
    if (autoJoin) session = enterRoom(inviteCode);
    else {
      requireName(false);
      fetch(apiUrl(`/api/rooms/${inviteCode}`)).then(res => res.json())
        .then(info => requireName(games[info.game]?.party))
        .catch(() => {}); // Joining reports any problem with the room.
    }
  } else notice('That room code is invalid.');
}

// Draws the invite link as a QR code with a quiet zone, scaled to a crisp square.
function drawInvite(code) {
  const qr = globalThis.qrcode(0, 'M');
  qr.addData(inviteUrl(code).href);
  qr.make();
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Scan to join room ${code}`);
  const count = qr.getModuleCount();
  const quietZone = 4;
  const scale = Math.max(2, Math.floor(200 / (count + quietZone * 2)));
  canvas.width = canvas.height = (count + quietZone * 2) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) ctx.fillRect((col + quietZone) * scale, (row + quietZone) * scale, scale, scale);
    }
  }
  $('qr').replaceChildren(canvas);
}

function enterRoom(code) {
  let ws, retryTimer, pingTimer, board, seat, hostSeat, round, seq, phase;
  let game, renderBoard, previewTimer;
  let preview = [];
  let maxSeats = 2, minSeats = 2, roundSeats, wakeLock;
  let players = [];
  let checkingRoom = false;
  let retries = 0, terminal = false, ready = false, pending = false, unread = 0;
  if (matchMedia('(max-width: 710px)').matches) $('chat-panel').open = false;
  // Kept for a reload, which joins again without asking.
  if ($('name').value.trim()) localStorage.setItem('gamerooms-name', $('name').value.trim());
  $('room-code').textContent = code;
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl(code).href);
      $('copy').textContent = 'Link copied';
    } catch {
      notice(inviteUrl(code).href);
    }
  };
  drawInvite(code);

  function send(t, fields = {}) {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ t, v: 1, ...fields }));
    return true;
  }
  function submitMove(data) {
    if (!ready || phase !== 'playing' || pending || preview.length) return;
    if (games[game].authoritative) {
      notice();
      pending = send('move', { round, seq: seq + 1, data });
      render();
      return pending;
    }
    const next = games[game].move(board, seat, data);
    if (next === board) {
      if (game === 'go' && board.turn === seat && board.winner === undefined && !board.cells[data.point]) {
        notice('That move would leave no liberties or repeat an earlier position.');
      }
      return;
    }
    notice();
    pending = send('move', { round, seq: seq + 1, data });
    render();
  }
  function drawDots(container, size) {
    container.setAttribute('aria-label', 'Dots and Boxes board');
    container.replaceChildren();
    const edgeButtons = [];
    const boxNodes = [];
    const place = (node, row, col) => {
      node.style.top = `${row / size * 100}%`;
      node.style.left = `${col / size * 100}%`;
      container.append(node);
    };
    for (let row = 0; row <= size; row++) {
      for (let col = 0; col <= size; col++) {
        const dot = document.createElement('i');
        dot.className = 'dot';
        place(dot, row, col);
        if (row < size && col < size) {
          const box = document.createElement('span');
          box.className = 'box';
          box.style.width = box.style.height = `${100 / size}%`;
          place(box, row, col);
          boxNodes.push(box);
        }
        for (const axis of ['h', 'v']) {
          if (axis === 'h' ? col === size : row === size) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = `edge ${axis}`;
          button.setAttribute('aria-label', `${axis === 'h' ? 'Horizontal' : 'Vertical'} line, row ${row + 1}, column ${col + 1}`);
          button.style[axis === 'h' ? 'width' : 'height'] = `${100 / size}%`;
          place(button, row, col);
          const line = { axis, row, col };
          button.onclick = () => submitMove(line);
          const index = row * (axis === 'h' ? size : size + 1) + col;
          edgeButtons.push({ button, axis, index });
        }
      }
    }
    return (board, canMove) => {
      for (const { button, axis, index } of edgeButtons) {
        const owner = (axis === 'h' ? board.horizontal : board.vertical)[index];
        mark(button, owner);
        button.disabled = !canMove || owner !== null;
      }
      boxNodes.forEach((node, index) => mark(node, board.boxes[index]));
    };
  }
  function clearPreview() {
    clearTimeout(previewTimer);
    preview = [];
  }
  // The news is at the top of the board, and whoever has just scrolled down to a button would miss it.
  function showNews(before) {
    if (!games[game].party || !board || (before?.phase === board.phase && before.day === board.day && !before.over === !board.over)) return;
    if ($('turn').getBoundingClientRect().top < 0) $('turn').scrollIntoView();
  }
  function resetBoard(options, seed, view) {
    clearPreview();
    board = games[game].authoritative ? view : games[game].make(options, seed, roundSeats ?? []);
    const container = $('board');
    container.classList.toggle('fourfold-board', game === 'fourfold');
    $('paper').classList.toggle('fourfold-paper', game === 'fourfold');
    container.classList.toggle('go-board', game === 'go');
    $('paper').classList.toggle('go-paper', game === 'go');
    container.classList.toggle('memory-board', game === 'memory_match');
    $('paper').classList.toggle('memory-paper', game === 'memory_match');
    container.classList.toggle('northstar-board', game === 'northstar');
    $('paper').classList.toggle('northstar-paper', game === 'northstar');
    container.classList.toggle('iron-board', game === 'iron_routes');
    $('paper').classList.toggle('iron-paper', game === 'iron_routes');
    container.classList.toggle('landlord-board', game === 'landlord');
    $('paper').classList.toggle('landlord-paper', game === 'landlord');
    container.classList.toggle('conquest-board', game === 'conquest');
    $('paper').classList.toggle('conquest-paper', game === 'conquest');
    container.classList.toggle('nightfall-board', game === 'nightfall');
    $('paper').classList.toggle('nightfall-paper', game === 'nightfall');
    container.classList.toggle('smuggled-board', game === 'smuggled_truths');
    $('paper').classList.toggle('smuggled-paper', game === 'smuggled_truths');
    const nameOf = index => players.find(player => player.seat === index)?.name ?? `Player ${index + 1}`;
    renderBoard = games[game].draw?.(container, board, submitMove, seat, nameOf) ?? drawDots(container, board.size);
  }
  function mark(node, owner) {
    if (owner == null) delete node.dataset.seat;
    else node.dataset.seat = owner;
  }
  function render() {
    const host = seat === hostSeat;
    const winner = board ? games[game].result(board) : undefined;
    const finished = winner !== undefined;
    const connected = players.filter(player => player.connected).length;
    const playing = phase === 'playing';
    const { party } = games[game] ?? {};
    // A party starts with whoever is here. Anyone offline can watch until the game after.
    const canStart = connected >= minSeats && (party || connected === (roundSeats?.length ?? players.length));
    // The board lists the players of a party game, and there is no use showing a dozen open seats.
    $('players').hidden = Boolean(party && playing);
    const partyOn = Boolean(party && playing && !finished);
    $('share').hidden = partyOn;
    $('room').classList.toggle('solo', partyOn);
    // Everyone reads the room chat, so it is out of reach at night, away from the pack's private messages.
    $('chat-panel').hidden = partyOn && isNight(board);
    const mayChat = !partyOn || (games[game].mayChat?.(board, seat) ?? true);
    $('message').disabled = !mayChat;
    $('message').placeholder = mayChat ? 'Write a message…' : `You are ${board?.me ? 'out' : 'watching'}, so you can only read`;
    $('rules').hidden = partyOn;
    if (!unread) $('chat-summary').textContent = chatTitle();
    if (party) document.body.dataset.time = playing && isNight(board) ? 'night' : 'day';
    const shownSeats = party ? players.map(player => player.seat) : playing && roundSeats ? roundSeats : Array.from({ length: maxSeats }, (_, index) => index);
    $('players').classList.toggle('memory-players', maxSeats > 2);
    $('players').replaceChildren(...shownSeats.map(index => {
      const player = players.find(item => item.seat === index);
      const card = document.createElement('div');
      card.className = `player player-${index}${playing && !finished && board?.stage !== 'deployment' && board?.turn === index ? ' active' : ''}`;
      card.textContent = player ? player.name + (index === seat ? ' (you)' : '') + (player.connected ? '' : ' · offline') : 'Open seat';
      if (game === 'go') {
        const color = document.createElement('small');
        color.className = 'go-player-color';
        color.textContent = index === 0 ? 'Black' : 'White';
        card.prepend(color);
      }
      if (playing && board?.scores?.[index] !== undefined) {
        const score = document.createElement('strong');
        score.textContent = board.scores[index];
        card.append(score);
        if (board.scoreNotes?.[index]) {
          const note = document.createElement('small');
          note.className = 'score-note';
          note.textContent = board.scoreNotes[index];
          card.append(note);
        }
      }
      return card;
    }));
    const name = index => players.find(player => player.seat === index)?.name ?? 'Other player';
    let status = canStart ? 'Ready to play' : 'Waiting for a friend';
    if (party && !playing) {
      const missing = minSeats - connected;
      const offline = players.filter(player => !player.connected).map(player => player.name);
      status = missing > 0 ? `${connected} here · ${missing} more needed`
        : `${connected} here · ${host ? 'start when everyone is in' : `waiting for ${name(hostSeat)} to start`}`;
      if (offline.length) status += ` · ${offline.join(', ')} offline`;
    }
    if (playing) {
      if (finished) status = games[game].outcome?.(board) ?? (winner === null ? 'Draw' : `${name(winner)} wins`);
      else status = games[game].status?.(board, seat) ?? (board.turn === seat ? 'Your turn' : `${name(board.turn)}’s turn`);
    }
    const movesAllowed = ready && playing && !finished && !pending && !preview.length;
    const canMove = movesAllowed && board.turn === seat;
    if (playing && game === 'go') {
      if (board.resigned) status += ' by resignation';
      else if (board.scores) status += ` by ${Math.abs(board.scores[0] - board.scores[1])} points`;
      else if (board.passes) status += ' · One pass';
    }
    $('go-pass').hidden = $('go-resign').hidden = game !== 'go' || !playing || finished;
    $('go-pass').disabled = !canMove;
    $('go-resign').disabled = !movesAllowed;
    $('turn').textContent = ready ? status : terminal ? 'Disconnected' : 'Connecting…';
    $('paper').hidden = !playing;
    $('start').hidden = !(ready && host && (!playing || finished));
    $('start').disabled = !canStart;
    $('start').textContent = !playing ? 'Start game' : party ? 'Play again' : 'Rematch';
    $('end').hidden = !(ready && playing && (!party || host));
    $('leave').hidden = !ready;
    $('claim').hidden = !ready || host || players.some(player => player.seat === hostSeat && player.connected);
    const targets = players.filter(player => player.seat !== seat && (!playing || !player.connected));
    const selection = $('remove-player');
    const selected = selection.value;
    selection.replaceChildren(...targets.map(player => new Option(player.name, player.seat)));
    if (targets.some(player => String(player.seat) === selected)) selection.value = selected;
    $('remove').hidden = !ready || !host || !targets.length;
    selection.hidden = $('remove').hidden || maxSeats === 2;
    $('remove').textContent = playing ? party ? 'Remove offline player' : 'Free offline seat' : 'Remove player';
    $('chat').querySelector('button').disabled = !ready || !mayChat;
    renderBoard?.(board, canMove, preview, movesAllowed, { seat, host, hostSeat, people: players, deal: `${code}/${round}/${seat}` });
  }
  const chatTitle = () => games[game]?.party ? 'Room chat · everyone can read this' : 'Room chat';
  function addChat(message, live = false) {
    const li = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = message.name;
    li.append(name, ` · ${message.text}`);
    $('messages').append(li);
    $('messages').scrollTop = $('messages').scrollHeight;
    if (live && !$('chat-panel').open) $('chat-summary').textContent = `${chatTitle()} (${++unread})`;
  }
  $('chat-panel').ontoggle = () => {
    if ($('chat-panel').open) {
      unread = 0;
      $('chat-summary').textContent = chatTitle();
    }
  };
  $('chat').onsubmit = event => {
    event.preventDefault();
    if (send('chat', { text: $('message').value })) $('message').value = '';
  };
  $('go-pass').onclick = () => submitMove({ action: 'pass' });
  $('go-resign').onclick = () => {
    if (window.confirm('Resign this game?')) submitMove({ action: 'resign' });
  };
  $('start').onclick = () => {
    const offline = players.filter(player => !player.connected).map(player => player.name);
    if (games[game].party && offline.length && !window.confirm(`Start without ${offline.join(', ')}? They are offline. When they are back they can watch, and join the game after.`)) return;
    send(phase === 'playing' ? 'rematch' : 'start');
  };
  $('end').onclick = () => {
    if (window.confirm('End this game? The room goes back to the lobby.')) send('end');
  };
  $('leave').onclick = () => {
    const question = games[game].party ? 'Leave the room? You will be out of this game and can’t rejoin it.' : 'Leave the room? This ends the current game for everyone.';
    if (phase === 'playing' && !window.confirm(question)) return;
    send('leave');
  };
  $('claim').onclick = () => send('claim_host');
  $('remove').onclick = () => send(phase === 'playing' ? 'vacate' : 'kick', { seat: Number($('remove-player').value) });

  async function connect() {
    clearTimeout(retryTimer);
    if (terminal || checkingRoom || ws?.readyState === WebSocket.CONNECTING || ws?.readyState === WebSocket.OPEN) return;
    let response;
    checkingRoom = true;
    try {
      response = await fetch(apiUrl(`/api/rooms/${code}`));
    } catch {
      // Retry after a temporary network failure.
    } finally {
      checkingRoom = false;
    }
    if (response?.status === 404) {
      terminal = true;
      notice('Room not found or expired. Open Team Side Quests to start a new one.');
      render();
      return;
    }
    if (!response?.ok) return retry();
    const url = apiUrl(`/api/rooms/${code}/ws`);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(url);
    ws.onopen = () => {
      send('hello', { clientId: id(), name: $('name').value });
      pingTimer = setInterval(() => send('ping'), 30000);
    };
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      const before = board;
      switch (msg.t) {
        case 'welcome':
          ({ phase, seat, hostSeat, round, seq, players, roundSeats } = msg);
          maxSeats = msg.maxSeats ?? 2;
          minSeats = msg.minSeats ?? 2;
          game = msg.game;
          $('room-title').textContent = games[game].titleFor?.(msg.options) ?? games[game].title;
          if (msg.options.theme) document.body.dataset.theme = msg.options.theme;
          showGuide($('guide'), games[game], msg.options);
          keepAwake();
          $('rules').textContent = games[game].rules;
          document.title = `${games[game].title} · Team Side Quests`;
          resetBoard(msg.options, msg.seed, msg.view);
          for (const move of msg.log) board = games[game].move(board, move.seat, move.data);
          $('messages').replaceChildren();
          msg.chat.filter(message => !games[game].party || !(message.ts < msg.startedAt)).forEach(message => addChat(message));
          ready = true;
          pending = false;
          retries = 0;
          sessionStorage.setItem(`playing:${code}`, '1');
          $('lobby').hidden = true;
          $('room').hidden = false;
          notice();
          break;
        case 'players':
          ({ players, hostSeat } = msg);
          break;
        case 'started':
          phase = 'playing';
          ({ round, players, roundSeats } = msg);
          seq = 0;
          pending = false;
          resetBoard(msg.options, msg.seed, msg.view);
          // Talk from the last party game would mislead: "Sorry about Ravi", when Ravi is alive again.
          if (games[game].party) {
            $('messages').replaceChildren();
            unread = 0;
          }
          break;
        case 'state':
          if (!games[game].authoritative || msg.round !== round || msg.seq !== seq + 1) return ws.close(1012);
          seq = msg.seq;
          pending = false;
          board = msg.view;
          roundSeats = msg.roundSeats ?? roundSeats;
          break;
        case 'move': {
          if (msg.round !== round || msg.seq !== seq + 1) return ws.close(1012);
          seq = msg.seq;
          pending = false;
          clearPreview();
          const next = games[game].move(board, msg.seat, msg.data);
          if (game === 'memory_match' && next.turn !== board.turn) {
            preview = [board.revealed, msg.data.card];
            previewTimer = setTimeout(() => {
              clearPreview();
              render();
            }, 720);
          }
          board = next;
          break;
        }
        case 'ended':
          phase = 'lobby';
          roundSeats = undefined;
          pending = false;
          clearPreview();
          break;
        case 'chat':
          addChat(msg, true);
          break;
        case 'error':
          pending = false;
          if (msg.code === 'seq_mismatch') return ws.close(1012);
          notice({ rate_limited: 'Wait a second before sending another message.', room_limit: 'This room has reached its message limit. Create a new room to keep playing.' }[msg.code] ?? 'That action is unavailable.');
          break;
      }
      if (msg.t !== 'pong') render();
      if (msg.t === 'state' || msg.t === 'started') showNews(before);
    };
    ws.onclose = event => {
      clearInterval(pingTimer);
      ready = false;
      if (event.code === 4000) {
        sessionStorage.removeItem(`playing:${code}`);
        location.href = './';
        return;
      }
      const messages = { 4001: 'This seat is connected in another tab.', 4003: 'The host removed you from the room.', 4004: 'This room expired.', 4009: 'This room is full.', 4010: 'Refresh to load the latest version.' };
      terminal = Boolean(messages[event.code]);
      if (terminal) {
        notice(messages[event.code]);
        $('reconnect').hidden = event.code !== 4001;
      } else retry();
      render();
    };
  }
  function retry() {
    notice('Connection interrupted. Reconnecting…');
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(15000, 600 * 2 ** retries++));
  }
  $('reconnect').onclick = () => {
    terminal = false;
    $('reconnect').hidden = true;
    connect();
  };
  // A phone that dozes off in a party game drops its player, so ask for the screen to stay on.
  // Browsers release the lock when the page is hidden.
  async function keepAwake() {
    if (!games[game]?.party || document.hidden || (wakeLock && !wakeLock.released)) return;
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* Low battery, or not supported. */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !terminal) {
      connect();
      keepAwake();
    }
  });
  connect();
  return { code };
}
