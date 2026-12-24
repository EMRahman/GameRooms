import { NOBODY, applyNightfall, killerCount, makeNightfall, nightfallView } from './nightfall-rules.js';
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
  const plural = words.roles.killer[1];
  const state = makeNightfall([...CAST.keys()], { theme }, CAST.map(([name]) => name));
  CAST.forEach(([, key], seat) => { state.players[seat].role = key; });

  const act = (seat, action, fields = {}) => {
    const { phase, day, turn } = state;
    if (!applyNightfall(state, seat, { action, phase, day, turn, ...fields }, { host: seat === HOST })) {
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
    'One person creates the room and the others scan its QR code. Then every screen looks like this. Shield your screen and tap to see who you are.',
    { focus: SHOWN.map(seat => [seat, '.nf-peek']) });

  frame('Four kinds of role',
    `Amina is ${words.killerTag} and learns that Farid is too. Hugo is the ${lower('seer')}, Chloe is the ${lower('doctor')}, and Dev is a ${lower('citizen')}. After one look you can cover your role again and tap “I know my role, I’m ready”.`,
    { open: SHOWN, focus: SHOWN.map(seat => [seat, '.nf-secret']) });

  lockAll([...CAST.keys()]);
  frame('Night falls, and everyone closes their eyes',
    `Dev is leading the game, so Dev is the narrator and keeps the sound turned up. Dev’s device reads each step out loud: first “Everyone, close your eyes”, then “${plural}, open your eyes”.`,
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  // The two games open differently: the Mafia only meets on the first night, and werewolves strike.
  if (theme === 'mafia') {
    act(FARID, 'whisper', { text: 'Lie low tomorrow' });
    frame('The first night is quiet',
      'In Mafia nobody is eliminated on the first night. Amina and Farid open their eyes, see who their partner is, tap Done and close them again. (In Werewolf, the pack strikes from the first night.)',
      { open: [AMINA], focus: [[AMINA, '.nf-secret']] });

    lockAll([AMINA, FARID]);
    choose(HUGO, GRACE);
    act(DEV, 'next');
    for (const seat of [HUGO, CHLOE, DEV, ELENA, FARID]) choose(seat, NOBODY);
    choose(AMINA, GRACE);
    choose(GRACE, AMINA);
    frame('A first day with little to go on',
      `The ${lower('seer')} is called too, and then everyone wakes up, talks and votes. Most people aren’t ready to accuse anyone, so they choose “Nobody”, and nobody goes. From now on the nights are dangerous.`,
      { focus: SHOWN.map(seat => [seat, '.nf-report']) });
    act(DEV, 'next');
  }

  choose(AMINA, ELENA);
  choose(FARID, GRACE);
  act(FARID, 'whisper', { text: 'Too obvious' });
  frame(`The ${killers} choose${s} together`,
    `It is night ${state.day}, and only the ${killers} ${theme === 'mafia' ? 'has its' : 'have their'} eyes open. Amina picked Elena, but Farid picked Grace. They have to agree before they can close their eyes.`,
    { open: [AMINA], focus: [[AMINA, '.nf-list']] });

  act(AMINA, 'whisper', { text: 'Go with my pick' });
  pick(FARID, ELENA);
  frame('They settle on Elena',
    'They can point at each other in silence, or send quick messages that nobody else is sent. Farid taps Elena’s name to switch. Once Farid locks it in, the narrator tells them to close their eyes.',
    { open: [AMINA], focus: [[AMINA, '.nf-list']] });

  act(FARID, 'lock');
  pick(HUGO, AMINA);
  frame(`Then the ${lower('seer')} wakes`,
    `Now only Hugo’s eyes are open. Hugo picks one player to look into, and chooses Amina.`,
    { open: [HUGO], focus: [[HUGO, '.nf-list']] });

  act(HUGO, 'lock');
  pick(CHLOE, CHLOE);
  frame(`Then the ${lower('doctor')}`,
    `Chloe can protect anyone, and plays it safe with their own name. Dev is a ${lower('citizen')}, so Dev’s eyes stay closed all night.`,
    { open: [CHLOE], focus: [[CHLOE, '.nf-list']] });

  act(CHLOE, 'lock');
  frame('Everyone wakes, and Elena is out',
    'The narrator tells everyone to open their eyes. Every screen shows who was eliminated and what they were, and nothing else about the night.',
    { focus: SHOWN.map(seat => [seat, '.nf-report']) });

  frame(`The ${lower('seer')} learns something`,
    `By day every screen has the same “Check my role and notes” button, so tapping it gives nothing away. Hugo looks and sees the result: Amina is ${words.killerTag}. Now Hugo has to persuade the others without becoming the next target.`,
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
  pick(CHLOE, HUGO);
  frame('Chloe protects Hugo',
    `The next night, Farid goes after Hugo, and Chloe guesses right. Chloe’s own name is marked “protected last night”, so they couldn’t choose it again. Amina is out, but can keep watching with every role visible.`,
    { open: [AMINA, CHLOE], focus: [[CHLOE, '.nf-list'], [AMINA, '.nf-list']] });

  act(CHLOE, 'lock');
  frame('Nobody is eliminated',
    `The ${lower('doctor')} saved Hugo. The screens say only that everyone is safe, not who was attacked or who saved them.`,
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
