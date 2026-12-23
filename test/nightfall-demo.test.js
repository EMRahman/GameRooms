import assert from 'node:assert/strict';
import { test } from 'node:test';

// The board module listens for the page being hidden; the frames themselves need no page.
globalThis.document ??= { addEventListener() {} };
const { SHOWN, demoFrames, killerSizes } = await import('../public/nightfall-demo-steps.js');

test('the Nightfall demonstration plays through the real rules in both stories', () => {
  for (const theme of ['werewolf', 'mafia']) {
    const frames = demoFrames(theme);
    assert.equal(frames[0].phase, 'reveal');
    assert.equal(frames.some(frame => frame.title === 'The first night is quiet'), theme === 'mafia');
    assert.equal(frames.at(-1).over.team, 'citizens');
    for (const { title, text, views } of frames) {
      assert.ok(title && text && !/undefined|null/.test(title + text), title);
      assert.equal(views.length, SHOWN.length);
      assert.ok(views.every(view => view.theme === theme));
    }
    const saved = frames.find(frame => frame.title === 'Nobody is eliminated');
    assert.equal(saved.views[0].report.out, null);
    const [doctor] = frames.find(frame => frame.title === 'Chloe protects Hugo').views.filter(view => view.me.role === 'doctor');
    assert.equal(doctor.players[doctor.me.guarded].name, 'Chloe', 'the blocked name is marked');
  }
});

test('the demonstration lists how many killers each group size gets', () => {
  assert.deepEqual(killerSizes(4, 16).map(({ count, from, to }) => [count, from, to]), [[1, 4, 6], [2, 7, 10], [3, 11, 14], [4, 15, 16]]);
});
