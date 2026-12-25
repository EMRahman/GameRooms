// Smuggled Truths: the speaker's prompter, everyone else's buzzer, and the reveal after each talk.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const setText = (node, text) => {
  node.hidden = !text;
  if (node.textContent !== text) node.textContent = text;
};
const listNames = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const signed = score => String(score).replace('-', '−');
const nameIn = (view, seat) => view.players.find(player => player.seat === seat)?.name ?? 'Someone';

// What the speaker says before the first statement.
export const opening = view => `Good evening. My talk is about ${view.about}.`;

export function smuggledTruthsOutcome({ over, players }) {
  const winners = over.winners.map(seat => players.find(player => player.seat === seat));
  const points = plural(winners[0].score, 'point').replace('-', '−');
  return winners.length === 1 ? `${winners[0].name} wins with ${points}` : `${listNames(winners.map(player => player.name))} tie with ${points}`;
}
export function smuggledTruthsStatus(view, seat) {
  const mine = view.turn === seat;
  if (view.phase === 'recap') return 'The truth comes out';
  if (view.phase === 'ready') return mine ? 'You’re up next' : `${nameIn(view, view.turn)} is getting ready`;
  return mine ? 'You’re on air' : `${nameIn(view, view.turn)} is on air. Listen for the truth`;
}

// People buzz just after the speaker has moved on. A press this soon was meant for the statement before.
export const GRACE = 1200;
export function buzzLine(view, sinceMoved) {
  const line = sinceMoved < GRACE && view.line > 0 ? view.line - 1 : view.line;
  return view.said.some(statement => statement.line === line && statement.by !== undefined) ? null : line;
}

// Having the device read the talk out is up to the speaker, and stays as chosen from one talk to the next.
let aloud = false;
// Kept outside the board, which is rebuilt after a reconnection, so nothing is read or sounded twice.
let spoken;
let sounded;
function speak(text) {
  globalThis.speechSynthesis?.cancel();
  if (text && globalThis.speechSynthesis) speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'en-GB' }));
}

// A short sound for whoever buzzed: two rising notes for a truth, a low buzz for a lie.
let audio;
function unlockSound() {
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch { /* No sound on this device. */ }
}
function sound(right) {
  if (audio?.state !== 'running') return;
  for (const [index, pitch] of (right ? [660, 990] : [140, 105]).entries()) {
    const start = audio.currentTime + index * .14;
    const tone = Object.assign(audio.createOscillator(), { type: right ? 'triangle' : 'sawtooth' });
    const volume = audio.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(.16, start);
    volume.gain.exponentialRampToValueAtTime(.001, start + .28);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + .3);
  }
}

// The elements are made once and updated in place, so news from another device
// never swaps out the button under someone's finger.
export function drawSmuggledTruths(container, first, submitMove) {
  // There is no state to draw until the first game starts.
  if (!first) return () => {};
  let args, moment, moved = 0;

  const button = (className, onclick) => {
    const node = el('button', className);
    node.type = 'button';
    node.onclick = onclick;
    return node;
  };
  // A new statement or phase can arrive under a finger. A tap this soon was meant for the one before.
  const tooSoon = () => performance.now() - moved < 400;
  const act = (action, fields = {}) => submitMove({ action, talk: args.view.talk, ...fields });

  const head = el('div', 'st-head');
  const lamp = el('span', 'st-lamp', 'On air');
  const kicker = el('p', 'st-kicker');
  const title = el('h2');
  const intro = el('p', 'st-intro');
  head.append(lamp, kicker, title, intro);

  const prompter = el('div', 'st-prompter');
  const tag = el('p', 'st-tag');
  const line = el('p', 'st-line');
  prompter.append(tag, line);
  const next = button('primary st-next', () => {
    if (tooSoon()) return;
    const { view } = args;
    if (view.phase === 'ready') act('start');
    else if (view.phase === 'talk') act('next', { line: view.line });
    else act('continue');
  });

  const buzzer = button('st-buzzer', () => {
    unlockSound();
    const target = buzzLine(args.view, performance.now() - moved);
    if (target !== null) act('buzz', { line: target });
  });
  const buzzWord = el('strong', '', 'Truth!');
  const buzzHint = el('span');
  buzzer.append(buzzWord, buzzHint);

  const call = el('p', 'st-call');
  call.setAttribute('role', 'status');
  const progress = el('p', 'st-progress');

  const scriptBox = el('section', 'st-box');
  const scriptTitle = el('h3', '', 'Your talk');
  const script = el('ol', 'st-list');
  scriptBox.append(scriptTitle, script);
  const saidBox = el('section', 'st-box');
  const saidTitle = el('h3');
  const said = el('ol', 'st-list');
  saidBox.append(saidTitle, said);

  const scoreBox = el('section', 'st-box');
  const scores = el('ol', 'st-scores');
  scoreBox.append(el('h3', '', 'Scores'), scores);

  const voice = button('st-small', () => {
    aloud = !aloud;
    // Browsers only allow speech that starts from a tap, so this one speaks at once.
    speak(aloud ? words(args.view) : '');
    draw();
  });
  const skip = button('st-small', () => {
    if (window.confirm('Skip this talk? Points already won or lost by buzzing stand, but no truths count as smuggled.')) act('skip');
  });
  const extras = el('div', 'st-extras');
  extras.append(voice, skip);
  const cast = el('p', 'st-progress');

  container.setAttribute('aria-label', 'Smuggled Truths game');
  container.replaceChildren(head, prompter, buzzer, call, next, progress, extras, scriptBox, scoreBox, saidBox, cast);

  const words = view => view.phase === 'ready' ? opening(view) : view.phase === 'talk' ? view.script[view.line].text : '';
  const nameOf = seat => seat === args.seat ? 'You' : nameIn(args.view, seat);

  function listStatements(list, statements, row) {
    // Redrawn only when something changed, so reading back is not interrupted.
    const key = JSON.stringify(statements);
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.replaceChildren(...statements.map(row));
  }

  function draw() {
    const { view, seat, allowed, host, people } = args;
    const { phase, over } = view;
    const speaking = view.turn === seat && Boolean(view.me);
    const speaker = nameIn(view, view.turn);
    const now = `${view.talk}/${phase}/${view.line}`;
    if (moment !== now) {
      moment = now;
      moved = performance.now();
    }

    // Only the speaker's own device reads, and only what the speaker would say.
    const speech = `${args.deal}/${now}`;
    if (speaking && spoken !== speech) {
      spoken = speech;
      if (aloud) speak(words(view));
    }
    const latest = view.said?.find(statement => statement.line === view.latest);
    if (latest) {
      const heard = `${args.deal}/${view.talk}/${latest.line}`;
      if (sounded !== heard) {
        sounded = heard;
        if (latest.by === seat) sound(latest.truth);
        // Let everyone react instead of talking over them.
        if (speaking) globalThis.speechSynthesis?.cancel();
      }
    }

    container.dataset.phase = phase;
    lamp.hidden = phase !== 'talk';
    setText(kicker, `Talk ${view.talk + 1} of ${view.talks} · ${speaking ? 'You' : speaker}`);
    setText(title, view.title ?? 'That’s the end');
    setText(intro, !view.title ? 'The last talk was cut short, so its truths stay secret.'
      : phase === 'ready' ? speaking
        ? `Read your talk through, then perform it. Hidden in it are ${view.truths} truths. You score a point for each one that nobody calls, so say the lies as if they were true. Keep your screen to yourself.`
        : `${speaker} is about to give a talk that is mostly lies, with ${view.truths} truths hidden in it. Some of the lies are easy to believe. When you think you hear a truth, hit the buzzer. A truth wins you a point. A lie costs you one.`
      : phase === 'recap' ? view.smuggled
        ? `${nameOf(view.turn)} smuggled ${view.smuggled} of ${plural(view.truths, 'truth')} past everyone: +${view.smuggled}.`
        : `Every truth that was read out got caught. ${nameOf(view.turn)} smuggled none.` : '');

    // The speaker's side.
    prompter.hidden = !speaking || phase === 'recap';
    if (!prompter.hidden) {
      const current = phase === 'talk' ? view.script[view.line] : null;
      prompter.classList.toggle('st-true', Boolean(current?.truth));
      setText(tag, !current ? 'Start by saying' : current.truth ? 'True: slip it past them' : 'A lie: sell it');
      setText(line, words(view));
    }
    const mayContinue = phase === 'recap' && !over && (host || view.next === seat) && Boolean(view.me || host);
    next.hidden = !(mayContinue || (speaking && phase !== 'recap'));
    next.disabled = !allowed;
    next.textContent = phase === 'ready' ? 'Start my talk'
      : phase === 'talk' ? view.line + 1 === view.lines ? 'Pause for a buzz, then finish' : 'Said it. Next statement'
      : view.next === seat ? 'My turn to talk' : `On to ${nameIn(view, view.next)}’s talk`;

    // Everyone else's side. The buzzer opens by itself with every statement.
    const listening = Boolean(view.me) && !speaking;
    const settled = latest?.line === view.line;
    buzzer.hidden = !listening || phase !== 'talk';
    buzzer.disabled = !allowed || settled;
    buzzHint.textContent = settled ? 'Wait for the next statement' : `Statement ${(view.line ?? 0) + 1}`;

    // Before the first buzz of a talk, and once the talk is over, there is no call to announce.
    setText(call, phase !== 'talk' || !latest ? ''
      : `${nameOf(latest.by)} called statement ${latest.line + 1}. ${latest.truth ? 'It’s true! +1' : 'It’s a lie. −1'}`);
    call.classList.toggle('st-right', Boolean(latest?.truth));
    setText(progress, phase === 'talk' ? `Statement ${view.line + 1} of ${view.lines} · ${view.found} of ${view.truths} truths found`
      : phase === 'recap' && !over && !mayContinue ? `${nameIn(view, view.next)} is next.` : '');

    voice.hidden = !speaking || phase === 'recap' || !globalThis.speechSynthesis;
    voice.setAttribute('aria-pressed', String(aloud));
    voice.textContent = aloud ? '🔊 This device is reading for you' : '🔈 Read my talk out for me';
    skip.hidden = !host || phase === 'recap';
    skip.disabled = !allowed;
    skip.textContent = 'Skip this talk';
    extras.hidden = voice.hidden && skip.hidden;

    scriptBox.hidden = !view.script || phase !== 'ready';
    if (!scriptBox.hidden) {
      listStatements(script, view.script, statement => {
        const item = el('li', statement.truth ? 'st-true' : '');
        item.append(el('span', '', statement.text), el('small', '', statement.truth ? 'True' : 'Lie'));
        return item;
      });
    }

    const statements = view.said ?? [];
    saidBox.hidden = !statements.length;
    saidTitle.textContent = phase === 'recap' ? 'What was true' : 'Said so far';
    listStatements(said, statements, statement => {
      const { text, truth, by, fact, source } = statement;
      const item = el('li', truth ? 'st-true' : '');
      item.value = statement.line + 1;
      item.append(el('span', '', text));
      const notes = [];
      if (truth !== undefined) notes.push(truth ? 'True' : 'Lie');
      if (by !== undefined) notes.push(`called by ${by === seat ? 'you' : nameIn(view, by)}`);
      else if (truth) notes.push('smuggled');
      if (notes.length) item.append(el('small', '', notes.join(' · ')));
      if (fact) item.append(el('small', 'st-fact', fact));
      if (source) {
        const link = Object.assign(el('a', '', truth ? 'Really? See the source' : 'See the source'), { href: source, target: '_blank', rel: 'noopener' });
        item.append(link);
      }
      return item;
    });

    scores.replaceChildren(...[...view.players].sort((a, b) => a.left - b.left || b.score - a.score).map(player => {
      const item = el('li', over?.winners.includes(player.seat) ? 'st-winner' : '');
      const notes = [];
      if (player.left) notes.push('left the game');
      else if (!people.find(person => person.seat === player.seat)?.connected) notes.push('offline');
      if (player.smuggled) notes.push(`${player.smuggled} smuggled`);
      if (player.caught) notes.push(`${player.caught} caught`);
      if (player.wrong) notes.push(`${player.wrong} wrong`);
      item.append(el('span', '', player.name + (player.seat === seat ? ' (you)' : '')), el('strong', '', signed(player.score)), el('small', '', notes.join(' · ')));
      return item;
    }));
    const guests = people.filter(person => !view.players.some(player => player.seat === person.seat && !player.left)).map(person => person.seat === seat ? 'you' : person.name);
    setText(cast, guests.length ? `Watching, and in for the next game: ${listNames(guests)}` : '');
  }

  return (view, _canMove, _preview, allowed, room) => {
    if (!view) return;
    args = { view, allowed, ...room };
    draw();
  };
}
