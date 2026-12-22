import { applyNightfall, killerCount, makeNightfall, nightfallView } from './nightfall-rules.js';
import { THEMES } from './nightfall-board.js';

// One scripted game, played through the real rules. If a rule changes so that a move here is
// refused, building the frames throws and the test fails.
export const CAST = [
  ['Amina', 'killer'], ['Farid', 'killer'], ['Hugo', 'seer'], ['Chloe', 'doctor'],
  ['Dev', 'citizen'], ['Elena', 'citizen'], ['Grace', 'citizen'],
];
const [AMINA, FARID, HUGO, CHLOE, DEV, ELENA, GRACE] = CAST.keys();
export const HOST = DEV;
export const SHOWN = [AMINA, HUGO, CHLOE, DEV];

export function demoFrames(theme) {
  const words = THEMES[theme];
  const role = key => words.roles[key][0];
  const lower = key => role(key).toLowerCase();
  const killers = theme === 'mafia' ? 'Mafia' : 'werewolves';
  const s = theme === 'mafia' ? 's' : '';
  const state = makeNightfall([...CAST.keys()], { theme }, CAST.map(([name]) => name));
  CAST.forEach(([, key], seat) => { state.players[seat].role = key; });

  const act = (seat, action, fields = {}) => {
    const { phase, day } = state;
    if (!applyNightfall(state, seat, { action, phase, day, ...fields }, { host: seat === HOST })) {
      throw new Error(`Demo move refused: ${CAST[seat][0]} ${action} in ${phase} ${day}`);
    }
  };
  const pick = (seat, target) => act(seat, 'pick', { target });
  const choose = (seat, target) => { pick(seat, target); act(seat, 'lock'); };
  const lockAll = seats => seats.forEach(seat => act(seat, 'lock'));

  const frames = [];
  // `open` lists the phones whose owner has tapped to look; `focus` rings the part worth watching.
  const frame = (title, text, { open = [], focus = [] } = {}) => frames.push({
    title, text, open, focus, phase: state.phase, over: state.over,
    views: SHOWN.map(seat => structuredClone(nightfallView(state, seat))),
  });

  frame('Everyone joins and is dealt a role',
    'One person creates the room and the others scan its QR code. Then every phone looks like this. Shield your screen and tap to see who you are.',
    { focus: SHOWN.map(seat => [seat, '.nf-peek']) });

  frame('Four kinds of role',
    `Amina is ${words.killerTag} and learns that Farid is too. Hugo is the ${lower('seer')}, Chloe is the ${lower('doctor')}, and Dev is a ${lower('citizen')}. Everyone taps “I know my role”.`,
    { open: SHOWN, focus: SHOWN.map(seat => [seat, '.nf-secret']) });

  lockAll([...CAST.keys()]);
  frame('Night falls',
    'All the phones look the same again. Every player will tap a name, whatever their role, so nobody can tell who is doing what.',
    { focus: SHOWN.map(seat => [seat, '.nf-peek']) });

  choose(AMINA, ELENA);
  choose(FARID, GRACE);
  act(FARID, 'whisper', { text: 'Too obvious' });
  frame(`The ${killers} choose${s} together`,
    `Only the ${killers} get${s} this private box. Amina picked Elena, but Farid picked Grace. They have to agree before the night can end.`,
    { open: [AMINA], focus: [[AMINA, '.nf-channel']] });

  act(AMINA, 'whisper', { text: 'Go with my pick' });
  choose(FARID, ELENA);
  frame('They settle on Elena',
    'Quick messages only send words, so Farid also has to tap Elena’s name to switch. The tick shows that Farid has locked it in. Nobody else is sent the messages or the picks.',
    { open: [AMINA], focus: [[AMINA, '.nf-list']] });

  choose(HUGO, AMINA);
  choose(CHLOE, CHLOE);
  choose(ELENA, FARID);
  choose(GRACE, AMINA);
  pick(DEV, AMINA);
  frame('Everyone else is choosing too',
    'Hugo investigates Amina. Chloe can protect anyone, and plays it safe with their own name. Dev has no night power, so Dev taps whoever looks suspicious.',
    { open: [HUGO, CHLOE, DEV], focus: [[HUGO, '.nf-list'], [CHLOE, '.nf-list'], [DEV, '.nf-list']] });

  act(DEV, 'lock');
  frame('Morning: Elena is out',
    `Every phone shows who was eliminated and what they were. It also counts who the ${words.others} suspected in the night, without saying who suspected whom.`,
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  frame(`The ${lower('seer')} learns something`,
    `By day every phone has the same “Check my role and notes” button, so tapping it gives nothing away. Hugo looks and sees the result: Amina is ${words.killerTag}. Now Hugo has to persuade the others without becoming the next target.`,
    { open: [HUGO], focus: [[HUGO, '.nf-secret']] });

  act(DEV, 'next');
  choose(HUGO, AMINA);
  pick(AMINA, HUGO);
  choose(GRACE, AMINA);
  pick(FARID, HUGO);
  frame('Talk it over, and vote as you go',
    'Argue out loud. Dev is the host and has opened the vote, so everyone sees the votes build up. You can switch until you lock in. A tick means that vote is final.',
    { focus: SHOWN.map(seat => [seat, '.nf-list']) });

  choose(CHLOE, AMINA);
  choose(DEV, AMINA);
  act(FARID, 'lock');
  act(AMINA, 'lock');
  frame('Amina is voted out',
    `Four votes to two. Amina’s role is shown to everyone: ${words.killerTag}. A tie, or a win for “Nobody”, would have removed no one.`,
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  act(DEV, 'next');
  choose(FARID, HUGO);
  choose(HUGO, FARID);
  choose(GRACE, FARID);
  choose(DEV, FARID);
  pick(CHLOE, HUGO);
  frame('Night 2: Chloe protects Hugo',
    `Farid goes after Hugo, and Chloe guesses right. Chloe’s own name is marked “protected last night”, so they couldn’t choose it again. Amina is out, but can keep watching with every role visible.`,
    { open: [AMINA, CHLOE], focus: [[CHLOE, '.nf-list'], [AMINA, '.nf-list']] });

  act(CHLOE, 'lock');
  frame('Nobody is eliminated',
    `The ${lower('doctor')} saved Hugo. The phones say only that everyone is safe, not who was attacked or who saved them.`,
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  act(DEV, 'next');
  for (const seat of [HUGO, CHLOE, DEV, GRACE]) choose(seat, FARID);
  choose(FARID, HUGO);
  frame(words.placeWins,
    `Farid is voted out, so no ${killers} are left. If they had ever made up half of the players still in, they would have won instead. Now every role is revealed.`,
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  return frames;
}

// "1 for 4–6 players, 2 for 7–10 …", taken from the rules.
export function killerSizes(min, max) {
  const groups = [];
  for (let size = min; size <= max; size++) {
    const count = killerCount(size);
    if (groups.at(-1)?.count === count) groups.at(-1).to = size;
    else groups.push({ count, from: size, to: size });
  }
  return groups;
}
