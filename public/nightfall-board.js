import { NOBODY, WHISPER_LENGTH, isQuietNight, nightRole } from './nightfall-rules.js';

// Werewolf and Mafia differ in wording and scenery, and in whether anyone goes on the first night (isQuietNight).
// Each role is [name, plural, emoji, card], where the card speaks to its player. Optional roles add a
// fifth entry that explains the role to a host choosing whether to include it, who may never have played.
export const THEMES = {
  werewolf: {
    title: 'Werewolf',
    place: 'village', team: 'the werewolves', teamWins: 'The werewolves win', placeWins: 'The village wins',
    pack: 'pack', others: 'villagers', channel: 'Werewolves only', killerTag: 'a werewolf',
    taken: 'was taken in the night', voted: 'was sent away by the village', quiet: 'The village wakes to find everyone safe.',
    intro: 'Werewolves hide among the villagers. Look at your card in secret.',
    roles: {
      killer: ['Werewolf', 'Werewolves', '🐺', 'Each night, agree with your pack on someone to eliminate. By day, act like a villager.'],
      angel: ['Guardian Angel', 'Guardian Angels', '😇', 'You win with the village. Wake with the pack and vote with them. Keep your identity secret. The pack must agree to kill.',
        'Helps the village. Wakes with the werewolves and votes with them in secret, but wins with the village. The werewolves can’t tell which of them is the Angel, and they must all agree to kill, so the Angel can stop them.'],
      seer: ['Seer', 'Seers', '🔮', 'Each night, look into one player’s heart and learn whether they are a werewolf.',
        'Helps the village. Each night, picks one player and learns whether they are a werewolf.'],
      doctor: ['Healer', 'Healers', '🌿', 'Each night, protect one player, yourself included. You can’t protect the same person two nights running.',
        'Helps the village. Each night, picks one player to save if the werewolves attack them. Can pick themselves, but not the same person two nights running.'],
      citizen: ['Villager', 'Villagers', '🏡', 'You have no night power. Watch, listen, and vote the werewolves out.'],
    },
  },
  mafia: {
    title: 'Mafia',
    place: 'town', team: 'the Mafia', teamWins: 'The Mafia wins', placeWins: 'The town wins',
    pack: 'family', others: 'townspeople', channel: 'Mafia only', killerTag: 'Mafia',
    taken: 'was hit in the night', voted: 'was run out of town', quiet: 'The town wakes to find everyone safe.',
    intro: 'The Mafia has moved into town. Look at your card in secret.',
    roles: {
      killer: ['Mafioso', 'Mafiosi', '🎩', 'Every night after the first, agree with your family on someone to eliminate. By day, act like an honest citizen.'],
      angel: ['Guardian Angel', 'Guardian Angels', '😇', 'You win with the town. Wake with the family and vote with them. Keep your identity secret. The family must agree to kill.',
        'Helps the town. Wakes with the Mafia and votes with them in secret, but wins with the town. The Mafia can’t tell which of them is the Angel, and they must all agree to kill, so the Angel can stop them.'],
      seer: ['Detective', 'Detectives', '🔍', 'Each night, investigate one player and learn whether they are Mafia.',
        'Helps the town. Each night, picks one player and learns whether they are Mafia.'],
      doctor: ['Doctor', 'Doctors', '🩺', 'Every night after the first, protect one player, yourself included. You can’t protect the same person two nights running.',
        'Helps the town. Every night after the first, picks one player to save if the Mafia attack them. Can pick themselves, but not the same person two nights running.'],
      citizen: ['Citizen', 'Citizens', '🏠', 'You have no night power. Watch, listen, and vote the Mafia out.'],
    },
  },
};

// One tap beats typing when someone is sitting beside you.
const QUICK = ['Go with my pick', 'I’ll go with yours', 'Too obvious', 'Someone else?', 'Lie low tomorrow'];
// On a quiet night the pack has nobody to choose yet, only a day to plan.
const QUICK_FIRST = ['Glad it’s you', 'Lie low tomorrow', 'Don’t defend me', 'Let’s vote apart'];

const PROMPTS = {
  killer: 'Choose who to eliminate.',
  seer: 'Choose who to investigate.',
  doctor: 'Choose who to protect.',
};

// On a quiet night the pack meets by looking around the table, and taps nothing.
const MEETING = 'Nobody is eliminated on the first night. Look for your pack, then tap Done and close your eyes.';
const MEETING_ALONE = 'Nobody is eliminated on the first night. Tap Done and close your eyes.';

// The name a role is called by when its turn comes, as in “Werewolves, open your eyes”.
function turnName({ theme, roles }, turn) {
  const count = roles[turn] + (turn === 'killer' ? roles.angel ?? 0 : 0);
  return THEMES[theme].roles[turn][count > 1 ? 1 : 0];
}
const closeEyes = view => view.after ? `${turnName(view, view.after)}, close your eyes.` : '';

export const isNight = view => ['reveal', 'night'].includes(view?.phase) && !view.over;
export function nightfallOutcome({ theme, over }) {
  const words = THEMES[theme];
  return over.team === 'killers' ? words.teamWins : over.team === 'citizens' ? words.placeWins : 'Game over. Nobody wins';
}
// The same line goes on every phone, so a glance at a neighbour's screen gives nothing away.
export function nightfallStatus({ phase, day }) {
  return { reveal: 'Meet your character', night: `Night ${day}`, day: `Morning ${day}`, vote: `Day ${day}: the vote`, verdict: `Day ${day}: the verdict` }[phase];
}

// Why a vote removed nobody, from the votes as they were counted.
export function voteReason(votes, nameOf) {
  const counts = new Map();
  for (const target of Object.values(votes)) counts.set(target, (counts.get(target) ?? 0) + 1);
  if (!counts.size) return 'No votes were cast.';
  const most = Math.max(...counts.values());
  const top = [...counts.keys()].filter(target => counts.get(target) === most);
  if (top.length === 1) return '“Nobody” got the most votes.';
  const names = top.filter(target => target !== NOBODY).sort((a, b) => a - b).map(nameOf);
  if (top.includes(NOBODY)) names.push('“Nobody”');
  return `Tied between ${listNames(names)}, ${most} vote${most === 1 ? '' : 's'} each.`;
}

// What every phone announces in this phase: the same words for all, and nothing that is secret.
export function nightfallNews(view, nameOf) {
  const { phase, over } = view;
  const words = THEMES[view.theme];
  // The morning's news makes way for the vote.
  const news = phase === 'vote' && !over ? null : view.report;
  const outRole = seat => {
    const known = view.players.find(player => player.seat === seat)?.role;
    return known ? `${nameOf(seat)} was ${known === 'killer' ? words.killerTag : `the ${words.roles[known][0]}`}.`.replace(/the (Villager|Citizen)/, 'a $1') : '';
  };
  let title = '', text = '';
  if (news?.kind === 'night') {
    const first = isQuietNight(view);
    title = news.out !== null ? `${nameOf(news.out)} ${words.taken}` : first ? 'A quiet first night' : 'Nobody was eliminated';
    text = news.out !== null ? outRole(news.out) : first ? 'Nobody can be eliminated on the first night. The danger starts tonight.' : words.quiet;
  } else if (news?.kind === 'vote') {
    title = news.out === null ? 'The vote removed nobody' : `${nameOf(news.out)} ${words.voted}`;
    text = news.out === null ? voteReason(news.votes, nameOf) : outRole(news.out);
  } else if (phase === 'reveal') {
    title = 'Who are you?';
    text = words.intro;
  } else if (phase === 'night') {
    title = view.turn ? `${turnName(view, view.turn)}, open your eyes` : `The ${words.place} sleeps`;
    text = 'Everyone else keeps their eyes closed, and not a word until morning.';
    if (isQuietNight(view)) text += ' Nobody is eliminated on the first night.';
  } else if (phase === 'vote') {
    title = 'Who should go?';
    text = 'Keep talking. Votes show here as people tap, and you can change yours until you lock it in (✓). Whoever has the most votes goes. A tie removes nobody.';
  }
  if (over) {
    text = [title && `${title}.`, text].filter(Boolean).join(' ');
    title = nightfallOutcome(view);
  }
  return { title, text };
}

// What a narrator would say out loud as each phase, or night turn, begins. A new line is a pause.
export function nightfallNarration(view, nameOf) {
  const words = THEMES[view.theme];
  const { title, text } = nightfallNews(view, nameOf);
  // Everyone wakes after the last night turn, or when the game ends in the middle of one.
  const wake = view.phase === 'day' || (view.over && view.phase === 'night')
    ? `${closeEyes(view)}\nEveryone, open your eyes. `.trimStart() : '';
  if (view.over || view.phase === 'verdict') return `${wake}${title}. ${text}`;
  if (view.phase === 'night' && view.turn) {
    const first = !view.after;
    const before = first ? `Night falls. The ${words.place} sleeps. Everyone, close your eyes, and not a word until morning.` : closeEyes(view);
    const quiet = isQuietNight(view);
    const task = quiet && view.turn === 'killer' ? view.roles.killer + (view.roles.angel ?? 0) > 1 ? 'Find each other without a sound.' : 'Nobody is eliminated on the first night.'
      : `${PROMPTS[view.turn].slice(0, -1)}, without a sound.`;
    return `${before}\n${turnName(view, view.turn)}, open your eyes. ${task}`;
  }
  return {
    reveal: `${words.intro} Show nobody.`,
    day: `${wake}Morning comes. ${title}. ${text} Talk it over.`,
    vote: `The vote is open. Who should go?`,
  }[view.phase];
}

function scene(theme) {
  const parts = [];
  if (theme === 'mafia') {
    // A fixed skyline: x, width, height.
    const towers = [[0, 58, 84], [54, 44, 122], [94, 62, 70], [152, 40, 138], [188, 70, 96], [254, 46, 60], [296, 54, 112], [346, 38, 150], [380, 66, 88], [442, 50, 126], [488, 72, 74], [556, 40, 134], [592, 50, 92]];
    towers.forEach(([x, w, h], tower) => {
      parts.push(`<rect class="nf-near" x="${x}" y="${200 - h}" width="${w}" height="${h}"/>`);
      for (let y = 210 - h; y < 180; y += 15) {
        for (let wx = x + 8, col = 0; wx < x + w - 9; wx += 12, col++) {
          if ((tower * 7 + col * 5 + Math.floor(y / 15) * 3) % 4 < 2) parts.push(`<rect class="nf-window" x="${wx}" y="${y}" width="5" height="7"/>`);
        }
      }
    });
    parts.push('<path class="nf-front" d="M0 188H640V200H0ZM271 188V116Q271 104 283 104H291V108H284Q275 108 275 118V188Z"/><circle class="nf-window" cx="291" cy="111" r="5"/>');
  } else {
    parts.push('<path class="nf-far" d="M0 142Q90 92 190 132T380 116T560 126T640 108V200H0Z"/>');
    for (const [x, h] of [[14, 74], [44, 96], [76, 66], [108, 84], [470, 70], [502, 98], [538, 78], [574, 104], [612, 82]]) {
      const top = 184 - h;
      parts.push(`<path class="nf-near" d="M${x} ${top}l${h * .17} ${h * .36}h-${h * .07}l${h * .15} ${h * .32}h-${h * .08}l${h * .13} ${h * .34}h-${h * .6}l${h * .13} -${h * .34}h-${h * .08}l${h * .15} -${h * .32}h-${h * .07}Z"/>`);
    }
    for (const [x, y, w] of [[178, 146, 52], [250, 138, 62], [336, 148, 46], [398, 142, 54]]) {
      parts.push(`<path class="nf-front" d="M${x - 6} ${y}L${x + w / 2} ${y - 28}L${x + w + 6} ${y}H${x + w}V200H${x}V${y}Z"/><rect class="nf-window" x="${x + w * .2}" y="${y + 9}" width="9" height="11"/><rect class="nf-window" x="${x + w * .62}" y="${y + 9}" width="9" height="11"/>`);
    }
    parts.push('<path class="nf-front" d="M0 182Q160 172 320 184T640 178V200H0Z"/>');
  }
  const stars = [[40, 30], [96, 58], [150, 22], [212, 50], [276, 26], [330, 62], [388, 34], [430, 16], [588, 44], [616, 18], [248, 78], [66, 84]]
    .map(([x, y], index) => `<circle class="nf-star" cx="${x}" cy="${y}" r="${index % 3 ? 1.1 : 1.8}"/>`).join('');
  return `<svg viewBox="0 0 640 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">${stars}<circle class="nf-orb" cx="510" cy="52" r="27"/>${parts.join('')}</svg>`;
}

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

// Reading the story aloud is up to each device, and stays as chosen from one game to the next.
// Until it is chosen, the host's device reads, since someone has to call the turns while eyes are closed.
let aloud;
// The deals whose role has been looked at here. Kept outside the board, which is rebuilt after a reconnection.
const seen = new Set();
// Whether this page has made a sound yet. Some browsers stay silent until speech starts from a tap.
let sounded = false;
let pause;
// Long enough for eyes to close before the next role is told to open theirs.
const PAUSE = 3000;
let latest;
function speak(text) {
  latest = null;
  clearTimeout(pause);
  globalThis.speechSynthesis?.cancel();
  if (!text || !globalThis.speechSynthesis) return;
  const [line, ...rest] = text.split('\n');
  const utterance = Object.assign(new SpeechSynthesisUtterance(line), { lang: 'en' });
  latest = utterance;
  utterance.onstart = () => { sounded = true; };
  // Some browsers report a cancelled line as ended, so only the latest one may carry on.
  if (rest.length) utterance.onend = () => { if (latest === utterance) pause = setTimeout(speak, PAUSE, rest.join('\n')); };
  speechSynthesis.speak(utterance);
}

// Locking the phone or switching apps covers the secrets again.
let cover = () => {};
document.addEventListener('visibilitychange', () => { if (document.hidden) cover(); });

// The elements are made once and updated in place, so a choice arriving from another phone
// never swaps out the button under someone's finger.
export function drawNightfall(container, first, submitMove) {
  // There is no state to draw until the first round starts.
  if (!first) return () => {};
  const words = THEMES[first.theme];
  const roleName = role => words.roles[role][0];
  let args, open = false, stage, spoken, turned = 0, snapped = false;
  const reading = () => aloud ?? Boolean(args.host);
  // The demonstration page shows a host's screen, but must not start talking.
  const narrate = () => args.mute || speak(reading() ? nightfallNarration(args.view, nameOf) : '');
  // A new phase can arrive under a finger. A tap this soon after was meant for the button it replaced.
  const tooSoon = () => performance.now() - turned < 500;

  const sky = el('div', 'nf-scene');
  sky.innerHTML = scene(first.theme);
  const report = el('div', 'nf-report');
  report.setAttribute('aria-live', 'polite');
  const headline = el('h2');
  const detail = el('p');
  report.append(headline, detail);

  const peek = el('button', 'nf-peek');
  peek.type = 'button';
  peek.onclick = () => {
    // The phase has just covered open secrets by itself. A tap on its way to do the same must not open them again.
    if (!open && snapped && tooSoon()) return;
    open = !open;
    draw();
  };
  const secret = el('div', 'nf-secret');
  secret.id = 'nf-secret';
  peek.setAttribute('aria-controls', secret.id);
  const icon = el('span', 'nf-icon');
  icon.setAttribute('aria-hidden', 'true');
  const role = el('h3');
  const about = el('p');
  const notes = el('ul', 'nf-notes');
  const prompt = el('p', 'nf-prompt');
  secret.append(icon, role, about, notes, prompt);

  // The killers' private channel. It sits inside the cover, and no other phone is sent any of it.
  const channel = el('section', 'nf-channel');
  channel.setAttribute('aria-label', words.channel);
  const channelTitle = el('h3', '', `🔒 ${words.channel}`);
  const audience = el('p', 'nf-audience');
  const whispers = el('ol', 'nf-whispers');
  whispers.setAttribute('aria-live', 'polite');
  const quickLabel = el('p', 'nf-quick-label');
  quickLabel.id = 'nf-quick-label';
  const quickNote = el('span', '', ' These don’t change your pick.');
  quickLabel.append(el('strong', '', 'Quick messages'), quickNote);
  const quick = el('div', 'nf-quick');
  quick.setAttribute('role', 'group');
  quick.setAttribute('aria-labelledby', quickLabel.id);
  const quickButtons = [...new Set([...QUICK, ...QUICK_FIRST])].map(text => {
    const button = el('button', '', text);
    button.type = 'button';
    button.onclick = () => act('whisper', { text });
    return button;
  });
  quick.append(...quickButtons);
  const form = el('form');
  const input = el('input');
  input.maxLength = WHISPER_LENGTH;
  input.autocomplete = 'off';
  input.placeholder = `Message your ${words.pack}…`;
  input.setAttribute('aria-label', `Private message to your ${words.pack}`);
  const say = el('button', '', 'Send');
  form.append(input, say);
  form.onsubmit = event => {
    event.preventDefault();
    if (input.value.trim() && act('whisper', { text: input.value })) input.value = '';
  };
  channel.append(channelTitle, audience, whispers, quickLabel, quick, form);

  const list = el('div', 'nf-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Players');
  const makeRow = target => {
    const button = el('button', 'nf-row');
    button.type = 'button';
    const name = el('span', 'nf-name');
    const count = el('span', 'nf-count');
    const note = el('small');
    button.append(name, count, note);
    button.onclick = () => act('pick', { target });
    list.append(button);
    return { target, button, name, count, note };
  };
  const rows = first.players.map(player => makeRow(player.seat));
  const nobody = makeRow(NOBODY);

  const lock = el('button', 'primary nf-lock');
  lock.type = 'button';
  lock.onclick = () => act('lock');
  const watching = el('p', 'nf-prompt');
  const narrator = el('p', 'nf-prompt');
  const waiting = el('p', 'nf-waiting');
  const next = el('button', 'nf-next');
  next.type = 'button';
  next.onclick = () => {
    // Or "Move on without waiting" becomes "Open the vote" as the last player locks in, and skips the talking.
    if (tooSoon()) return;
    // Held from before the question, so a phase that moves on meanwhile makes this a stale, refused move.
    const { phase, day, turn } = args.view;
    if (phase !== 'day' && phase !== 'verdict' && !window.confirm(phase === 'vote'
      ? 'Close the vote now? Votes count as they stand.'
      : turn ? 'Skip this turn? Anyone who has not locked in loses their choice.'
      : 'Move on without waiting? Anyone who has not locked in is skipped.')) return;
    submitMove({ action: 'next', phase, day, turn });
  };
  const cast = el('p', 'nf-cast');
  const voiceHint = el('p', 'nf-prompt');
  const voice = el('button', 'nf-voice');
  voice.type = 'button';
  voice.hidden = !globalThis.speechSynthesis;
  voice.onclick = () => {
    aloud = !reading();
    draw();
    narrate();
  };
  // A host who never pressed the button may not have been heard yet, so a tap anywhere on the board tries again.
  container.onclick = () => {
    if (!sounded && args && reading() && !globalThis.speechSynthesis?.speaking) narrate();
  };
  container.setAttribute('aria-label', `${words.title} game`);
  // The names come before the pack's channel, so every role's screen starts the same way.
  container.replaceChildren(sky, report, narrator, watching, peek, secret, list, channel, lock, waiting, next, cast, voiceHint, voice);
  cover = () => { if (open && args) { open = false; draw(); } };

  function act(action, fields = {}) {
    const { phase, day, turn } = args.view;
    return submitMove({ action, phase, day, turn, ...fields });
  }

  const person = seat => args.people.find(player => player.seat === seat);
  const nameOf = seat => person(seat)?.name ?? args.view.players.find(player => player.seat === seat)?.name ?? 'Someone';

  function draw() {
    const { view, allowed, host, hostSeat, people } = args;
    const { phase, me, over } = view;
    // Every new phase and night turn starts with the secrets covered.
    if (stage !== `${phase}${view.day}${view.turn ?? ''}`) {
      stage = `${phase}${view.day}${view.turn ?? ''}`;
      turned = performance.now();
      snapped = open;
      open = false;
    }
    const moment = `${stage}${over ? ' over' : ''}`;
    if (spoken !== moment) {
      spoken = moment;
      narrate();
    }
    const playing = me?.alive && !over;
    // At night only the role whose turn it is has anything to tap.
    const awake = nightRole(me?.role) === view.turn;
    const choosing = playing && (phase === 'vote' || (phase === 'night' && open && awake));
    const meeting = view.turn === 'killer' && nightRole(me?.role) === 'killer' && isQuietNight(view);
    const showRoles = Boolean(over) || open;
    // One look is enough: the role can be covered again before saying so.
    const deal = args.deal ?? container;
    if (open && phase === 'reveal') seen.add(deal);
    const knows = seen.has(deal) || me?.locked;

    const news = phase === 'vote' && !over ? null : view.report;
    const { title, text } = nightfallNews(view, nameOf);
    setText(headline, title);
    setText(detail, text);

    // Whoever leads the game narrates it, and everyone hears so before the first night.
    const calling = reading() && !voice.hidden;
    setText(narrator, phase !== 'reveal' || over ? ''
      : !host ? `${nameOf(hostSeat)} is leading the game, so they’re the narrator. Their device calls the turns out loud.${
        calling || voice.hidden || args.mute ? '' : ' Yours can too, with the button below.'}`
      : calling ? 'You’re leading the game, so you’re the narrator. This device calls the turns out loud, so keep its sound on and turned up. Others can turn on theirs too.' : '');

    peek.hidden = !me || Boolean(over);
    peek.setAttribute('aria-expanded', String(open));
    peek.classList.toggle('nf-big', !open && ['reveal', 'night'].includes(phase));
    peek.textContent = open ? 'Hide my secrets' : !me?.alive ? 'Watch with roles visible'
      : phase === 'night' ? 'Shield your screen, then tap to choose'
      : phase === 'reveal' ? `Shield your screen, then tap to see your role${knows ? ' again' : ''}` : 'Check my role and notes';
    secret.hidden = !open || !me || Boolean(over);
    if (!secret.hidden) {
      const [name, , emoji, description] = words.roles[me.role];
      icon.textContent = emoji;
      role.textContent = me.alive ? name : `${name} (out)`;
      about.textContent = me.alive ? description : 'You are out. Every role is shown below. Keep a straight face and don’t help the living.';
      const said = playing && view.whispers?.findLast(whisper => whisper.seat !== args.seat);
      const facts = (me.checks ?? []).map(check => `Night ${check.day}: ${nameOf(check.seat)} is ${check.killer ? '' : 'not '}${words.killerTag}.`);
      const mates = nightRole(me.role) === 'killer' ? view.players.filter(player => player.role === 'killer' && player.alive && player.seat !== args.seat) : [];
      if (me.alive && mates.length) facts.push(`Your ${words.pack}: ${listNames(mates.map(player => nameOf(player.seat)))}.`);
      else if (me.alive && nightRole(me.role) === 'killer' && view.roles.killer + (view.roles.angel ?? 0) > 1) facts.push(`You are the last of your ${words.pack}.`);
      // The channel is below the names, so the latest word from the pack is repeated up here.
      if (said) facts.push(`${nameOf(said.seat)} says: “${said.text}”`);
      notes.replaceChildren(...facts.map(fact => el('li', '', fact)));
      notes.hidden = !facts.length;
      setText(prompt, phase !== 'night' || !me.alive ? ''
        : !awake ? 'It isn’t your turn. Close your eyes.'
        : meeting ? view.roles.killer + (view.roles.angel ?? 0) > 1 ? MEETING.replace('pack', words.pack) : MEETING_ALONE
        : view.split ? `Your ${words.pack} is split. Agree on one name to end the night.` : PROMPTS[nightRole(me.role)]);
    }

    channel.hidden = !open || !playing || !(view.pack?.length > 1);
    if (!channel.hidden) {
      const mates = view.pack.filter(mate => mate.seat !== args.seat).map(mate => nameOf(mate.seat));
      setText(audience, `Only you and ${listNames(mates)} can see this. The ${words.others} can’t. It is wiped in the morning.`);
      // Redrawn only when something new was said, so reading back is not interrupted.
      const said = JSON.stringify(view.whispers);
      if (whispers.dataset.said !== said) {
        whispers.dataset.said = said;
        whispers.replaceChildren(...view.whispers.map(({ seat, text }) => {
          const line = el('li', seat === args.seat ? 'nf-mine' : '');
          line.append(el('strong', '', seat === args.seat ? 'You' : nameOf(seat)), ` ${text}`);
          return line;
        }));
        whispers.scrollTop = whispers.scrollHeight;
      }
      whispers.hidden = !view.whispers.length;
      const quiet = isQuietNight(view);
      quickNote.hidden = quiet;
      for (const button of quickButtons) button.hidden = !(quiet ? QUICK_FIRST : QUICK).includes(button.textContent);
      for (const button of [...quickButtons, say]) button.disabled = !allowed;
    } else if (phase !== 'night') input.value = '';

    list.hidden = phase === 'night' && !open && !over;
    // During the vote this is the live count, with a tick by each vote that is locked in.
    const ballots = view.votes ?? (news?.kind === 'vote' ? news.votes : {});
    const votesFor = target => Object.entries(ballots).filter(([, choice]) => choice === target).map(([key]) => {
      const voter = Number(key);
      const locked = view.votes && view.players.find(player => player.seat === voter)?.ready;
      return (voter === args.seat ? 'you' : nameOf(voter)) + (locked ? '\u00a0✓' : '');
    });
    for (const row of [...rows, nobody]) {
      const player = view.players.find(item => item.seat === row.target);
      const { target, button, name, count, note } = row;
      const votes = votesFor(target);
      if (!player) button.hidden = !(phase === 'vote' && playing) && !votes.length;
      setText(name, player ? nameOf(target) + (target === args.seat ? ' (you)' : '') : 'Nobody');
      const bits = [];
      if (player && player.role && (!player.alive || showRoles)) bits.push(roleName(player.role));
      if (player?.out) bits.push(player.out.how === 'left' ? 'left the game' : `out ${player.out.how === 'night' ? 'night' : 'day'} ${player.out.day}`);
      if (player?.alive && !over && !person(target)?.connected) bits.push('offline');
      if (open) {
        if (player?.alive && me?.guarded === target) bits.push('protected last night');
        const pack = (view.pack ?? []).filter(mate => mate.pick === target && mate.seat !== args.seat);
        if (pack.length) bits.push(`${listNames(pack.map(mate => nameOf(mate.seat) + (mate.locked ? ' ✓' : '')))} chose this`);
      }
      setText(count, votes.length ? `${votes.length} vote${votes.length === 1 ? '' : 's'}` : '');
      if (votes.length) bits.push(`from ${votes.join(', ')}`);
      setText(note, bits.join(' · '));
      button.classList.toggle('nf-out', Boolean(player && !player.alive));
      const can = Boolean(choosing && me.targets.includes(target));
      button.classList.toggle('nf-can', can);
      button.disabled = !can || !allowed;
      const picked = choosing && me.pick === target;
      if (choosing) button.setAttribute('aria-pressed', String(picked));
      else button.removeAttribute('aria-pressed');
    }

    lock.hidden = !(choosing || (playing && phase === 'reveal' && knows));
    lock.disabled = !allowed || me?.locked || (choosing && !meeting && me.pick === null);
    const chosen = me?.pick === NOBODY ? 'Nobody' : nameOf(me?.pick);
    lock.textContent = phase === 'reveal' ? me?.locked ? 'You’re ready' : 'I know my role, I’m ready'
      : meeting ? 'Done'
      : me?.pick == null ? 'Tap a name first' : `${me.locked ? 'Locked in' : `Lock in my ${phase === 'vote' ? 'vote' : 'choice'}`}: ${chosen}`;

    // At night no names or numbers: the pack talks before it agrees, so the last ones left would be the killers.
    const slow = view.players.filter(player => player.alive && !player.ready).map(player => player.seat === args.seat ? 'you' : nameOf(player.seat));
    const away = view.players.filter(player => player.alive && !person(player.seat)?.connected).map(player => nameOf(player.seat));
    const timed = ['reveal', 'night', 'vote'].includes(phase);
    const keeper = view.players.find(player => player.seat === hostSeat);
    // Whoever leads the game goes on leading it, and narrating, when they are out or only watching.
    const runs = (verb, rest) => keeper?.alive ? host ? '' : `${nameOf(hostSeat)} ${verb}s ${rest}`
      : host ? `You’re still leading the game, so you ${verb} ${rest}`
      : `${nameOf(hostSeat)} is ${keeper ? 'out' : 'watching'}, but still leading the game. They ${verb} ${rest}`;
    const still = !(view.waiting ?? slow.length) ? 'Everyone has chosen. Check that your choice is still locked in.'
      : phase === 'night' ? 'The night moves on once this turn is locked in'
      : `Not ${phase === 'vote' ? 'locked in' : 'ready'} yet: ${slow.length > 5 ? `${slow.length} players` : listNames(slow)}`;
    setText(watching, me || over ? '' : 'You’re watching this one. You’ll be dealt into the next game.');
    setText(waiting, over ? '' : timed
      ? still + (phase === 'night' && away.length ? `. Offline: ${listNames(away)}` : '')
      : phase === 'day' ? `Talk it over. ${runs('open', 'the vote when the group is ready.')}`.trim()
      : runs('start', 'the next night.'));
    next.hidden = !host || Boolean(over);
    next.disabled = !allowed;
    next.classList.toggle('primary', !timed);
    next.textContent = phase === 'vote' ? 'Close the vote now' : view.turn ? 'Skip this turn' : timed ? 'Move on without waiting' : phase === 'day' ? 'Open the vote' : 'Begin the next night';
    const guests = people.filter(({ seat }) => !view.players.some(player => player.seat === seat)).map(player => player.name);
    setText(cast, `In this game: ${Object.keys(words.roles).filter(key => view.roles[key])
      .map(key => `${view.roles[key]} ${words.roles[key][view.roles[key] === 1 ? 0 : 1]}`).join(' · ')}${
      guests.length ? `. Watching, and in for the next game: ${listNames(guests)}` : ''}`);
    setText(voiceHint, !host || over || (calling && phase === 'reveal') ? ''
      : calling ? 'You’re the narrator. Keep this device’s sound on and turned up.'
      : `Eyes will be shut at night, so a device has to call the turns. ${voice.hidden
        ? 'This one can’t read aloud, so ask someone to turn it on on theirs.' : 'Turn this back on, or turn it on on another device.'}`);
    voice.setAttribute('aria-pressed', String(reading()));
    voice.textContent = reading() ? '🔊 Reading the story aloud' : '🔈 Read the story aloud on this device';
  }

  return (view, _canMove, _preview, allowed, room) => {
    if (!view) return;
    args = { view, allowed, ...room };
    draw();
  };
}
