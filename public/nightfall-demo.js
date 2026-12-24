import { DEFAULT_THEME, MAX_PLAYERS, MIN_PLAYERS, THEME_IDS } from './nightfall-rules.js';
import { THEMES, drawNightfall, isNight } from './nightfall-board.js';
import { CAST, HOST, SHOWN, demoFrames, killerSizes } from './nightfall-demo-steps.js';

const $ = id => document.getElementById(id);
const el = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', textContent: text ?? '' });
const people = CAST.map(([name], seat) => ({ seat, name, connected: true }));
const fromHash = () => THEME_IDS.find(id => `#${id}` === location.hash) ?? DEFAULT_THEME;

let theme, frames, phones, step = 0;

function setTheme(id) {
  theme = id;
  const words = THEMES[id];
  document.body.dataset.theme = id;
  frames = demoFrames(id);
  phones = SHOWN.map((seat, index) => {
    const [name, role] = CAST[seat];
    const phone = el('article', 'demo-phone');
    const title = el('h3', '', name);
    title.append(el('small', '', words.roles[role][0] + (seat === HOST ? ', and the host' : '')));
    const screen = el('div', 'demo-screen');
    // Real boards, for looking at only: the steps do the tapping.
    screen.inert = true;
    const board = el('div', 'nightfall-board');
    screen.append(board);
    phone.append(title, screen);
    return { seat, phone, board, draw: drawNightfall(board, frames[0].views[index], () => false) };
  });
  $('phones').replaceChildren(...phones.map(({ phone }) => phone));

  $('themes').replaceChildren(...THEME_IDS.map(choice => {
    const button = el('button', '', THEMES[choice].title);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(choice === id));
    button.onclick = () => {
      history.replaceState(null, '', `#${choice}`);
      setTheme(choice);
      $('themes').querySelector('[aria-checked="true"]').focus();
    };
    return button;
  }));
  $('roles').replaceChildren(...Object.values(words.roles).map(([name, , emoji, about]) => {
    const card = el('article');
    card.append(el('h3', '', `${emoji} ${name}`), el('p', '', about));
    return card;
  }));
  const [first, ...rest] = killerSizes(MIN_PLAYERS, MAX_PLAYERS);
  const range = ({ from, to }) => from === to ? from : `${from}–${to}`;
  $('notes').replaceChildren(...[
    `You need ${MIN_PLAYERS} to ${MAX_PLAYERS} players, each with a phone, tablet or computer. Six or more is best.`,
    `There is ${first.count} ${words.roles.killer[0]} with ${range(first)} players, ${rest.map(group => `${group.count} with ${range(group)}`).join(', ')}. There is always one ${words.roles.seer[0]} and one ${words.roles.doctor[0]}.`,
    'Secrets cover themselves whenever the phase changes or you leave the page. Tap to look again.',
    'The host opens each vote and starts each night, and can move the game on if someone is slow. The host plays too.',
    'If you leave you are out, and the game carries on without you. Anyone who arrives late can watch, and is dealt into the next game.',
    'Play in one room. The host leads the game and is the narrator: their device calls each role in turn at night, so keep its sound on and turned up. Any other device can read too, with “Read the story aloud”.',
    id === 'mafia' ? 'The Mafia only meets on the first night. Nobody is eliminated until the second.' : 'The werewolves strike from the first night.',
  ].map(text => el('li', '', text)));
  show(step);
}

function show(index, moved = false) {
  step = Math.max(0, Math.min(frames.length - 1, index));
  const frame = frames[step];
  document.body.dataset.time = isNight(frame) ? 'night' : 'day';
  $('step-title').textContent = frame.title;
  $('step-text').textContent = frame.text;
  $('step-count').textContent = `${step + 1} of ${frames.length}`;
  $('bar').style.width = `${(step + 1) / frames.length * 100}%`;
  $('back').disabled = step === 0;
  $('next').textContent = step === frames.length - 1 ? 'Start again' : 'Next';
  phones.forEach(({ seat, phone, board, draw }, at) => {
    const view = frame.views[at];
    draw(view, false, [], true, { seat, host: seat === HOST, hostSeat: HOST, people, mute: true });
    const peek = board.querySelector('.nf-peek');
    if (!peek.hidden && (peek.getAttribute('aria-expanded') === 'true') !== frame.open.includes(seat)) peek.click();
    phone.classList.toggle('is-out', !view.me.alive);
    for (const node of board.querySelectorAll('.nf-focus')) node.classList.remove('nf-focus');
    for (const [who, part] of frame.focus) if (who === seat) board.querySelector(part).classList.add('nf-focus');
  });
  // On a small screen, bring the phone this step is about into view.
  const row = $('phones');
  const target = phones.find(({ seat }) => seat === frame.focus[0]?.[0]);
  if (target && frame.focus.length < SHOWN.length && row.scrollWidth > row.clientWidth) {
    row.scrollTo({ left: target.phone.offsetLeft - (row.clientWidth - target.phone.offsetWidth) / 2 - row.offsetLeft });
  }
  // The steps stay in reach at the top, so bring the ringed part up to just below them.
  const ringed = moved && target?.board.querySelector('.nf-focus');
  if (!ringed) return;
  const guide = document.querySelector('.demo-guide').offsetHeight;
  const { top } = ringed.getBoundingClientRect();
  if (top < guide || top > innerHeight - 220) {
    window.scrollBy({ top: top - guide - 30, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

$('back').onclick = () => show(step - 1, true);
$('next').onclick = () => show(step === frames.length - 1 ? 0 : step + 1, true);
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('[role="radiogroup"]')) return;
  if (event.key === 'ArrowRight') show(step + 1, true);
  if (event.key === 'ArrowLeft') show(step - 1, true);
});
window.addEventListener('hashchange', () => { if (fromHash() !== theme) setTheme(fromHash()); });
setTheme(fromHash());
