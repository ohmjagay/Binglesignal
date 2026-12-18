// The homepage tour (public/tour.js) that replaced the "Example brief": its content, its timeline, its clock and its promises
// (no network, fictional publishers, pause and reduced-motion support, no inline script). Browser behaviour was checked separately in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENES, SCENE_MS, CUES, BRIEF, COUNT, READ, READ_QUERY, WATCH, layout, readMatches, createDirector } from '../../public/tour.js';
import { logoDomain } from '../../public/logos.js';

const file = (path) => readFile(new URL(`../../public/${path}`, import.meta.url), 'utf8');

test('the Example brief is gone: the homepage has the tour, its stylesheet and its script, and no inline script', async () => {
  const html = await file('index.html');
  assert.doesNotMatch(html, /Example brief/i);
  assert.doesNotMatch(html, /lp-pre|data-lp=|lp-ring/);
  assert.match(html, /<figure class="tour" id="tour"/);
  assert.match(html, /<link rel="stylesheet" href="\/home\.css">/);
  assert.match(html, /<script type="module" src="\/tour\.js"><\/script>/);
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs, body]) => !/\bsrc=/.test(attrs) && !/application\/ld\+json/.test(attrs) && body.trim());
  assert.equal(inline.length, 0, 'the page security policy forbids inline scripts (JSON-LD data blocks are fine)');
  // home.js fills these by id, so the front page must keep them
  for (const id of ['gm', 'dt', 'ed', 'tg', 'cta', 'st', 'dk', 'np-ed']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<body class="np">/);
});

test('the tour has no-JavaScript fallback text, a screen-reader summary, and an honest caption', async () => {
  const html = await file('index.html');
  assert.match(html, /class="tr-fallback"/);
  assert.match(html, /<p class="sr">Three short scenes play in a loop/);
  assert.match(html, /<div class="tr-stage" aria-hidden="true">/);
  assert.match(html, /Sample stories from fictional publishers/);
  assert.equal((html.match(/data-scene/g) || []).length, 3);
  assert.match(html, /data-tour-play/);
});

test('three scenes of about eight seconds: Featured, Read, Watch', () => {
  assert.deepEqual(SCENES.map((s) => s.label), ['Featured', 'Read', 'Watch']);
  assert.ok(SCENE_MS >= 6000 && SCENE_MS <= 10000);
});

test('every cue falls inside its scene, in order, with room for the last move to finish', () => {
  const f = CUES.featured, r = CUES.read, w = CUES.watch;
  const inOrder = (list) => list.every((t, i) => i === 0 || t > list[i - 1]);
  assert.ok(inOrder([f.intro, f.five, f.thirty, f.fifteen, f.open, f.done]));
  const lastTyped = r.type + (READ_QUERY.length - 1) * r.typeEvery;
  assert.ok(inOrder([r.cards, r.typing, r.type, lastTyped, r.typed, r.highlight, r.save]));
  assert.ok(inOrder([w.hero, ...w.minis, w.play, w.next]));
  for (const last of [f.done, r.save, w.next]) assert.ok(last <= SCENE_MS - 1000, `a cue at ${last}ms leaves under a second before the scene ends`);
});

test('the 5, 15 and 30 minute briefs fill about 93% of the ring with the right number of stories', () => {
  assert.deepEqual(Object.keys(COUNT), ['5', '15', '30']);
  for (const minutes of [5, 15, 30]) {
    const l = layout(minutes);
    assert.equal(l.items.length, COUNT[minutes]);
    assert.equal(l.secs.length, l.items.length);
    assert.equal(l.arcs.length, l.items.length + 1, 'one arc for the bottom line, one per story');
    assert.ok(Math.abs(l.planned / l.total - 0.93) < 0.03, `${minutes} min fills ${(100 * l.planned / l.total).toFixed(1)}%`);
    assert.ok(l.starts.every((x, i) => i === 0 ? x === l.reserve : x > l.starts[i - 1]), 'start times rise from the end of the bottom line');
    let end = 0;
    for (const a of l.arcs) { assert.ok(Math.abs(a.off - end) < 1e-6, 'arcs touch end to end'); end = a.off + a.len; }
    assert.ok(end <= 2 * Math.PI * 82 + 1e-6, 'arcs never wrap past the circle');
  }
  assert.ok(layout(5).reserve < layout(15).reserve, 'a 5 minute brief has a shorter bottom line');
  assert.equal(layout(99).items.length, COUNT[15], 'an unknown length falls back to the 15 minute brief');
});

test('Read: typing "chip" narrows five stories to two, one letter at a time', () => {
  const shown = (q) => READ.filter((c) => readMatches(c, q)).length;
  assert.equal(shown(''), READ.length);
  const steps = [...READ_QUERY].map((_, i) => shown(READ_QUERY.slice(0, i + 1)));
  assert.ok(steps.every((n, i) => i === 0 || n <= steps[i - 1]), `the list only ever narrows: ${steps}`);
  assert.equal(steps.at(-1), 2);
  assert.equal(readMatches(READ[0], 'CHIP'), true, 'the search ignores capital letters');
});

test('every publisher and channel in the tour is fictional: none resolves to a real logo', () => {
  const names = new Set([...BRIEF.map((b) => b[3]), ...READ.map((c) => c.s), WATCH.hero.s, ...WATCH.more.map((v) => v.s)]);
  assert.ok(names.size >= 6);
  for (const name of names) {
    assert.equal(logoDomain(name), '', `${name} must not look like a real publisher`);
    assert.equal(logoDomain(name, '', { video: true }), '', `${name} must not look like a real channel`);
  }
});

test('the tour makes no network request and loads nothing from outside the site', async () => {
  const [js, css] = await Promise.all([file('tour.js'), file('home.css')]);
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|new Image|https?:\/\//);
  assert.doesNotMatch(css, /url\(\s*['"]?(https?:)?\/\//);
  assert.doesNotMatch(css, /@import/);
});

test('the tour can be paused and respects reduced motion, hidden tabs and off-screen scrolling', async () => {
  const [js, css] = await Promise.all([file('tour.js'), file('home.css')]);
  for (const needle of ['prefers-reduced-motion', 'visibilitychange', 'IntersectionObserver', 'data-tour-play', "pointerType === 'mouse'", ':focus-visible']) assert.ok(js.includes(needle), needle);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\.tour \*[^}]*transition:none!important;animation:none!important/);
});

// ---- the director: the clock that runs the scenes ----
const fake = () => {
  const log = [];
  const scenes = [0, 1, 2].map((n) => ({ steps: [[0, () => log.push(`s${n}@0`)], [1000, () => log.push(`s${n}@1000`)], [5000, () => log.push(`s${n}@5000`)]] }));
  const entered = [], times = [];
  const d = createDirector({ scenes, sceneMs: 8000, onEnter: (i) => entered.push(i), onTime: (i, p) => times.push([i, p]) });
  return { d, log, entered, times };
};

test('director: cues fire once, in order, at their time', () => {
  const { d, log } = fake();
  d.seek(0); d.play();
  d.tick(100);  assert.deepEqual(log, ['s0@0']);
  d.tick(800);  assert.deepEqual(log, ['s0@0']);
  d.tick(200);  assert.deepEqual(log, ['s0@0', 's0@1000']);
  d.tick(4000); assert.deepEqual(log, ['s0@0', 's0@1000', 's0@5000']);
});

test('director: one big step (a slow frame) still fires every cue it passed, in order', () => {
  const { d, log } = fake();
  d.seek(0); d.play(); d.tick(6000);
  assert.deepEqual(log, ['s0@0', 's0@1000', 's0@5000']);
});

test('director: the scenes loop Featured, Read, Watch, Featured', () => {
  const { d, entered } = fake();
  d.seek(0); d.play();                       // the page draws a still frame first, then play restarts scene 1
  entered.length = 0;
  for (let i = 0; i < 3; i++) d.tick(8000);
  assert.deepEqual(entered, [1, 2, 0]);
  assert.equal(d.scene, 0);
});

test('director: paused means frozen, and play carries on from the same moment', () => {
  const { d, log } = fake();
  d.seek(0); d.play(); d.tick(1200);
  d.pause(); d.tick(60000);
  assert.equal(d.time, 1200);
  assert.deepEqual(log, ['s0@0', 's0@1000']);
  d.play(); d.tick(3900);
  assert.deepEqual(log, ['s0@0', 's0@1000', 's0@5000']);
});

test('director: choosing a scene while held back shows its still frame; playing then starts it from the top', () => {
  const { d, log, entered, times } = fake();
  d.seek(2);                                   // nobody is playing yet
  assert.equal(d.running, false);
  assert.equal(d.scene, 2);
  assert.deepEqual(times.at(-1), [2, 1], 'its progress bar shows as full while it is a still frame');
  d.tick(5000); assert.deepEqual(log, [], 'a held-back clock does not move');
  d.play();                                    // it must restart the scene so its cues run
  assert.equal(entered.at(-1), 2);
  d.tick(100); assert.deepEqual(log, ['s2@0']);
});

test('director: seek wraps around in both directions', () => {
  const { d } = fake();
  d.seek(-1); assert.equal(d.scene, 2);
  d.seek(4); assert.equal(d.scene, 1);
});
