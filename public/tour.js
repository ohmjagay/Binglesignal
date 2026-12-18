// The homepage tour. It replaces the old "Example brief" with a short autoplay film of the real product:
//   scene 1  Featured: the 5, 15 and 30 minute buttons redraw the time ring and the run of show, a story opens and is ticked Done
//   scene 2  Read: stories slide in, a search is typed and the list filters
//   scene 3  Watch: a video pick with a note on why it matters, then it plays
// Each scene is about 8 seconds and the three loop. Everything is drawn here with DOM and CSS: no network, no images, no third party.
// Every publisher and channel is fictional. The tour pauses on hover, on focus, when it is off screen and when the tab is hidden,
// has a Pause/Play button, and shows a still frame (no autoplay) for people who ask their device for reduced motion.
import { icon, theme, hueOf, initials } from './icons.js';

export const SCENE_MS = 8000;
// When things happen in each scene, in milliseconds from the start of that scene (tested: every cue falls inside the scene, in order).
export const CUES = {
  featured: { intro: 0, five: 2300, thirty: 3900, fifteen: 5200, open: 5900, done: 6900 },
  read: { cards: 150, typing: 2400, type: 2700, typeEvery: 200, typed: 3800, highlight: 5200, save: 5900 },
  watch: { hero: 150, minis: [650, 800, 950], play: 2700, next: 5900 },
};
export const SCENES = [
  { id: 'featured', label: 'Featured' },
  { id: 'read', label: 'Read' },
  { id: 'watch', label: 'Watch' },
];

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mono = (name, cls = '') => `<span class="av${cls ? ` ${cls}` : ''}" style="--h:${hueOf(name)}" aria-hidden="true">${esc(initials(name))}</span>`;

// ---------- sample content (illustration only: fictional publishers, no real news) ----------
// [topic, headline, relative reading weight, publisher, why it matters]
export const BRIEF = [
  ['cyber', 'Wallet developers rewrite security playbooks after an AI-assisted audit', 64, 'Meridian Wire', 'If you ship a wallet or a payments app, expect your next security review to ask about this.'],
  ['ai', 'A chipmaker wins approval for a landmark acquisition', 62, 'Harbor Journal', 'Supply for the next hardware cycle may tighten, so check your vendor contracts.'],
  ['mkt', 'Central bank officials signal a pause on rate cuts', 48, 'The Ledger Post', 'Borrowing stays expensive through spring: revisit any plan that assumed cheaper debt.'],
  ['pol', 'A coalition government comes into view after weeks of talks', 55, 'Northline Tech', 'Policy risk eases for companies selling into the region.'],
  ['sci', 'Hospitals pilot AI notetaking to cut after-hours charting', 51, 'Foundry Weekly', 'A real buyer for clinical software is forming.'],
  ['mkt', 'A startup raises a large round to automate bank compliance', 41, 'The Ledger Post', 'Competitors in your space just got a bigger budget.'],
  ['ai', 'A regulator opens an inquiry into AI hiring tools', 58, 'Harbor Journal', 'Audit your own screening tools before someone asks.'],
  ['pol', 'New export rules reach software and cloud services', 52, 'Meridian Wire', 'Check which of your customers sit in the affected list.'],
  ['top', 'A major retailer reshapes its supply chain around nearshoring', 49, 'Foundry Weekly', 'Logistics partners will price this in within a quarter.'],
  ['ai', 'Open-source model closes the gap on a leading lab', 57, 'Northline Tech', 'Build-or-buy maths for AI features just moved.'],
  ['mkt', 'Private credit funds face their first real stress test', 63, 'The Ledger Post', 'Watch lending terms for growth-stage companies.'],
  ['sci', 'A late-stage trial reports results for a new therapy', 46, 'Foundry Weekly', 'Sector sentiment may shift before the next earnings cycle.'],
];
export const COUNT = { 5: 3, 15: 8, 30: 12 };
const RING_R = 82, RING_C = 2 * Math.PI * RING_R;

// The geometry of a brief of `minutes` minutes: how long each story takes, and where its arc sits on the ring.
// Reading times are scaled so the brief fills about 93% of the time, which is what the real product does.
export function layout(minutes) {
  const total = minutes * 60, reserve = minutes >= 10 ? 45 : 20, items = BRIEF.slice(0, COUNT[minutes] || COUNT[15]);
  const weight = items.reduce((a, i) => a + i[2], 0), scale = (0.93 * total - reserve) / weight;
  const secs = items.map((i) => Math.round(i[2] * scale));
  let off = 0;
  const arcs = [reserve, ...secs].map((sec) => { const len = (sec / total) * RING_C, a = { len, off }; off += len; return a; });
  let at = reserve;
  const starts = secs.map((s) => { const x = at; at += s; return x; });
  return { minutes, total, reserve, items, secs, starts, arcs, planned: at };
}

// ---------- the Read scene ----------
export const READ = [
  { t: 'A chipmaker wins approval for a landmark acquisition', s: 'Harbor Journal', k: 'ai', n: 5, y: 'Regulators cleared the deal with conditions on supply to smaller customers.' },
  { t: 'Central bank officials signal a pause on rate cuts', s: 'The Ledger Post', k: 'mkt', n: 7, y: 'Officials want more proof that price growth is cooling before they move.' },
  { t: 'Open-source model closes the gap on a leading lab', s: 'Northline Tech', k: 'ai', n: 4, y: 'Smaller teams can now run it on a single chip.' },
  { t: 'New export rules reach software and cloud services', s: 'Meridian Wire', k: 'pol', n: 6, y: 'Licences will be needed for sales to a short list of countries.' },
  { t: 'Private credit funds face their first real stress test', s: 'Foundry Weekly', k: 'mkt', n: 3, y: 'Redemption requests are rising faster than funds can sell assets.' },
];
export const READ_QUERY = 'chip';
export const readMatches = (card, query) => !query || `${card.t} ${card.y} ${card.s}`.toLowerCase().includes(String(query).toLowerCase());

// ---------- the Watch scene ----------
export const WATCH = {
  hero: { t: 'What a pause on rate cuts means for next year’s budget', s: 'Harbor Briefing', len: '12:08', why: 'Walks through three budget scenarios and the one number to watch each month.' },
  more: [
    { t: 'The chip deal in five minutes', s: 'Northline Talks', len: '5:24' },
    { t: 'Export rules, explained for software teams', s: 'Meridian Studio', len: '9:41' },
    { t: 'Inside the private credit squeeze', s: 'Harbor Briefing', len: '14:02' },
  ],
};

// ---------- the director: a clock that only runs while the tour may play, and the timeline of each scene ----------
// scenes: [{ steps: [[atMs, fn(api)], ...] }] in time order. tick(dt) advances the clock by dt ms (only while running).
export function createDirector({ scenes, sceneMs = SCENE_MS, onEnter, onTime }) {
  let scene = 0, t = 0, fired = 0, running = false, stale = false;
  const api = {
    get scene() { return scene; },
    get time() { return t; },
    get running() { return running; },
    seek(i) {
      scene = ((i % scenes.length) + scenes.length) % scenes.length; t = 0; fired = 0; stale = !running;
      onEnter?.(scene, api);
      onTime?.(scene, stale ? 1 : 0);
    },
    play() { if (running) return; running = true; if (stale) api.seek(scene); },
    pause() { running = false; },
    tick(dt) {
      if (!running) return;
      t += dt;
      const steps = scenes[scene].steps;
      while (fired < steps.length && steps[fired][0] <= t) steps[fired++][1](api);
      if (t >= sceneMs) { api.seek(scene + 1); return; }
      onTime?.(scene, t / sceneMs);
    },
  };
  return api;
}

// ---------- the DOM of each scene ----------
const seg = (active) => `<div class="tr-seg">${[5, 15, 30].map((m) => `<span data-min="${m}" aria-hidden="true"${m === active ? ' class="on"' : ''}>${m} min</span>`).join('')}</div>`;

function featuredHTML() {
  const circles = Array.from({ length: 13 }, (_, i) => `<circle class="bx-seg ${i ? `th-${theme(BRIEF[i - 1][0]).key}` : 'is-bluf'}" cx="100" cy="100" r="${RING_R}" style="stroke-dasharray:0 ${RING_C.toFixed(1)};stroke-dashoffset:0;opacity:0"/>`).join('');
  const cards = Array.from({ length: 4 }, (_, i) => `<li class="tr-run-i" data-i="${i}" style="--d:${i * 110}ms"><span class="tr-dot">${icon('check', 11)}</span><span class="tr-ic"></span><div><b class="tr-h"></b><div class="tr-more"><div><p class="tr-why"><span>Why it matters to you</span><em></em></p><p class="tr-acts"><span class="tr-done">${icon('check', 14)}Done</span><span class="tr-orig">${icon('external', 13)}Original</span></p></div></div></div><time></time></li>`).join('');
  return `<div class="tr-top"><span class="tr-lab">${icon('clock', 15)}Featured brief</span>${seg(15)}</div>
<div class="tr-fbody"><div class="tr-ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="bx-track" cx="100" cy="100" r="${RING_R}"/>${circles}</svg><div class="tr-ring-c"><small data-r="a"></small><b data-r="b"></b><small data-r="c"></small></div></div>
<ol class="tr-run">${cards}<li class="tr-run-more" data-more><span class="tr-ic">${icon('more', 18)}</span><span></span></li></ol></div>`;
}

function readHTML() {
  const cards = READ.map((c, i) => `<li class="tr-rd th-${theme(c.k).key}" style="--i:${i}"><span class="tr-rd-top">${mono(c.s)}<b>${esc(c.s)}</b><span class="tr-conf">${icon('shieldCheck', 13)}${c.n} sources</span><span class="tr-save">${icon('bookmark', 16)}</span></span><h4>${esc(c.t)}</h4><p>${esc(c.y)}</p></li>`).join('');
  return `<div class="tr-top"><span class="tr-lab">${icon('newspaper', 15)}Read</span><span class="tr-count"></span></div>
<div class="tr-search">${icon('search', 16)}<span class="tr-q"></span><span class="tr-caret"></span><i>Search your reading list</i></div><ul class="tr-reads">${cards}</ul>`;
}

function watchHTML() {
  const { hero, more } = WATCH;
  return `<div class="tr-top"><span class="tr-lab">${icon('play', 15)}Watch</span><span class="tr-count">Picked for how you watch</span></div>
<div class="tr-wbody"><article class="tr-hero"><div class="tr-thumb"><span class="tr-play">${icon('play', 26)}</span><span class="tr-len">${hero.len}</span><span class="tr-now"><i></i><i></i><i></i>Now playing</span><span class="tr-prog"><i></i></span></div>
<div class="tr-hero-b"><span class="tr-chan">${mono(hero.s)}<b>${esc(hero.s)}</b></span><h4>${esc(hero.t)}</h4><p class="tr-wwhy">${icon('target', 15)}<span>${esc(hero.why)}</span></p></div></article>
<ul class="tr-mini">${more.map((v, i) => `<li style="--i:${i};--h:${hueOf(v.s + v.t)}"><span class="tr-mthumb"><span>${icon('play', 14)}</span><em>${v.len}</em></span><b>${esc(v.t)}</b><small>${esc(v.s)}</small></li>`).join('')}</ul></div>`;
}

// ---------- the tour ----------
export function initTour(root) {
  const stage = root.querySelector('.tr-stage'), tabs = [...root.querySelectorAll('[data-scene]')], playBtn = root.querySelector('[data-tour-play]');
  if (!stage || !tabs.length) return null;
  stage.innerHTML = [featuredHTML(), readHTML(), watchHTML()].map((html, i) => `<section class="tr-scene" data-s="${SCENES[i].id}">${html}</section>`).join('');
  const sceneEls = [...stage.querySelectorAll('.tr-scene')];
  const $ = (el, sel) => el.querySelector(sel), $$ = (el, sel) => [...el.querySelectorAll(sel)];
  const retrigger = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  const tap = (el) => el && retrigger(el, 'tap');

  // ----- Featured -----
  const F = sceneEls[0], ring = $(F, '.tr-ring'), runList = $(F, '.tr-run'), circles = $$(F, '.bx-seg'), runs = $$(F, '.tr-run-i'), moreRow = $(F, '[data-more]'), segBtns = $$(F, '.tr-seg span');
  let fl = layout(15), done = 0, tween = 0;
  const setCenter = (left) => { $(F, '[data-r="b"]').textContent = clock(left); };
  const countDown = (from, to) => {   // the clock number runs down while a story is ticked off
    cancelAnimationFrame(tween); const t0 = performance.now();
    const step = (now) => { const p = Math.min(1, (now - t0) / 700); setCenter(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) tween = requestAnimationFrame(step); };
    tween = requestAnimationFrame(step);
  };
  function showBrief(minutes, { intro = false } = {}) {
    fl = layout(minutes); done = 0; cancelAnimationFrame(tween); runList.classList.remove('has-open');
    segBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.min) === minutes));
    circles.forEach((c, i) => {
      const a = fl.arcs[i];
      c.classList.remove('is-done', 'is-open');
      c.style.transitionDelay = intro ? `${i * 70}ms` : '0ms';
      if (a) { c.style.strokeDasharray = `${Math.max(0.5, a.len - 3).toFixed(1)} ${RING_C.toFixed(1)}`; c.style.strokeDashoffset = (-a.off).toFixed(1); c.style.opacity = ''; }
      else { c.style.strokeDasharray = `0 ${RING_C.toFixed(1)}`; c.style.opacity = '0'; }
    });
    $(F, '[data-r="a"]').textContent = `${minutes} min brief`;
    $(F, '[data-r="c"]').textContent = `left of ${clock(fl.total)}`;
    setCenter(fl.total);
    runs.forEach((li, i) => {
      const it = fl.items[i], th = it && theme(it[0]);
      li.classList.remove('is-open', 'is-done');
      li.classList.toggle('off', !it);
      li.style.setProperty('--d', `${intro ? 250 + i * 120 : i * 60}ms`);
      if (!it) return;
      li.className = `tr-run-i th-${th.key}${li.classList.contains('off') ? ' off' : ''}`;
      $(li, '.tr-ic').innerHTML = icon(th.icon, 18);
      $(li, '.tr-h').textContent = it[1];
      $(li, 'time').textContent = clock(fl.starts[i]);
      $(li, '.tr-why em').textContent = it[4];
      if (!intro) retrigger(li, 'pop');
    });
    const extra = fl.items.length - runs.length;
    moreRow.classList.toggle('off', extra <= 0);
    if (extra > 0) $(moreRow, 'span:last-child').textContent = `and ${extra} more, each with a time and a reason`;
  }
  const openStory = (i) => { runList.classList.add('has-open'); runs.forEach((li, k) => li.classList.toggle('is-open', k === i)); circles.forEach((c, k) => c.classList.toggle('is-open', k === i + 1)); };
  const doneStory = (i) => {
    runs[i].classList.add('is-done'); circles[i + 1].classList.add('is-done'); circles[i + 1].classList.remove('is-open');
    const from = fl.total - done; done += fl.secs[i]; countDown(from, fl.total - done);
  };
  const resetFeatured = () => { showBrief(15); circles.forEach((c) => { c.style.transitionDelay = '0ms'; c.style.strokeDasharray = `0 ${RING_C.toFixed(1)}`; c.style.opacity = '0'; }); runs.forEach((li) => li.classList.add('off')); moreRow.classList.add('off'); void ring.offsetWidth; };
  const stillFeatured = () => { showBrief(15); doneStory(0); openStory(1); cancelAnimationFrame(tween); setCenter(fl.total - fl.secs[0]); };

  // ----- Read -----
  const Rd = sceneEls[1], reads = $(Rd, '.tr-reads'), cards = $$(Rd, '.tr-rd'), qEl = $(Rd, '.tr-q'), countEl = $(Rd, '.tr-count'), search = $(Rd, '.tr-search');
  const applyQuery = (q) => {
    qEl.textContent = q; search.classList.toggle('has-q', !!q); reads.classList.toggle('q', !!q);
    let shown = 0;
    cards.forEach((el, i) => { const ok = readMatches(READ[i], q); el.classList.toggle('off', !ok); if (ok) shown++; });
    countEl.textContent = q ? `${shown} of ${READ.length} stories` : `${READ.length} stories ranked for you`;
  };
  const resetRead = () => { cards.forEach((el) => el.classList.remove('in', 'saved', 'hl')); search.classList.remove('typing'); applyQuery(''); };
  const stillRead = () => { cards.forEach((el) => el.classList.add('in')); applyQuery(READ_QUERY); const first = cards.find((el) => !el.classList.contains('off')); first?.classList.add('saved'); };

  // ----- Watch -----
  const W = sceneEls[2], hero = $(W, '.tr-hero'), minis = $$(W, '.tr-mini li');
  const resetWatch = () => { hero.classList.remove('in', 'playing'); minis.forEach((m) => m.classList.remove('in', 'hl')); };
  const stillWatch = () => { hero.classList.add('in', 'playing'); minis.forEach((m) => m.classList.add('in')); };

  const firstShown = () => cards.find((c) => !c.classList.contains('off'));
  const timeline = [
    { steps: [
      [CUES.featured.intro, () => showBrief(15, { intro: true })],
      [CUES.featured.five, () => { tap(segBtns[0]); showBrief(5); }],
      [CUES.featured.thirty, () => { tap(segBtns[2]); showBrief(30); }],
      [CUES.featured.fifteen, () => { tap(segBtns[1]); showBrief(15); }],
      [CUES.featured.open, () => openStory(0)],
      [CUES.featured.done, () => { tap($(runs[0], '.tr-done')); doneStory(0); }],
    ] },
    { steps: [
      [CUES.read.cards, () => cards.forEach((el) => el.classList.add('in'))],
      [CUES.read.typing, () => search.classList.add('typing')],
      ...[...READ_QUERY].map((_, i) => [CUES.read.type + i * CUES.read.typeEvery, () => applyQuery(READ_QUERY.slice(0, i + 1))]),
      [CUES.read.typed, () => search.classList.remove('typing')],
      [CUES.read.highlight, () => firstShown()?.classList.add('hl')],
      [CUES.read.save, () => { const el = firstShown(); if (el) { tap($(el, '.tr-save')); el.classList.add('saved'); } }],
    ] },
    { steps: [
      [CUES.watch.hero, () => hero.classList.add('in')],
      ...CUES.watch.minis.map((at, i) => [at, () => minis[i].classList.add('in')]),
      [CUES.watch.play, () => { tap($(hero, '.tr-play')); hero.classList.add('playing'); }],
      [CUES.watch.next, () => minis[1].classList.add('hl')],
    ] },
  ];

  // ----- wiring -----
  const resets = [resetFeatured, resetRead, resetWatch], stills = [stillFeatured, stillRead, stillWatch];
  const setTab = (i) => tabs.forEach((tab, k) => { tab.setAttribute('aria-pressed', String(k === i)); if (k !== i) tab.style.setProperty('--p', '0'); });
  const director = createDirector({
    scenes: timeline,
    onEnter(i, api) {
      sceneEls.forEach((el, k) => el.classList.toggle('on', k === i));
      setTab(i);
      stage.classList.add('no-anim');
      (api.running ? resets : stills)[i]();
      void stage.offsetWidth; stage.classList.remove('no-anim');
    },
    onTime(i, p) { tabs[i]?.style.setProperty('--p', String(p)); },
  });

  // Who is allowed to hold the tour back. It plays only while nobody does.
  const holds = new Set(), mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq?.matches) holds.add('motion');
  let raf = 0, last = 0;
  const frame = (ts) => { raf = 0; if (!director.running) return; const dt = Math.min(100, ts - last); last = ts; director.tick(dt); raf = requestAnimationFrame(frame); };
  const sync = () => {
    const should = holds.size === 0;
    if (should && !director.running) director.play(); else if (!should && director.running) director.pause();
    if (director.running && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    root.classList.toggle('is-paused', !director.running);
    if (playBtn) { playBtn.setAttribute('aria-label', director.running ? 'Pause the tour' : 'Play the tour'); playBtn.title = director.running ? 'Pause' : 'Play'; playBtn.innerHTML = icon(director.running ? 'pause' : 'play', 16); }
  };
  const hold = (why, on) => { on ? holds.add(why) : holds.delete(why); sync(); };

  tabs.forEach((tab, i) => tab.addEventListener('click', () => { director.seek(i); sync(); }));
  playBtn?.addEventListener('click', () => {
    // An explicit press always wins over "reduced motion", over a pause and over keyboard focus: the person asked for it.
    if (director.running) { holds.add('user'); } else { holds.delete('user'); holds.delete('motion'); holds.delete('focus'); }
    sync();
  });
  stage.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hold('hover', true); });
  stage.addEventListener('pointerleave', () => hold('hover', false));
  root.addEventListener('focusin', (e) => { if (e.target.matches?.(':focus-visible')) hold('focus', true); });   // keyboard focus only: a mouse click on a tab must not freeze the tour
  root.addEventListener('focusout', (e) => { if (!root.contains(e.relatedTarget)) hold('focus', false); });
  document.addEventListener('visibilitychange', () => hold('hidden', document.hidden));
  mq?.addEventListener?.('change', (e) => hold('motion', e.matches));
  if (typeof IntersectionObserver === 'function') {
    holds.add('offscreen');
    new IntersectionObserver((entries) => hold('offscreen', !entries[entries.length - 1].isIntersecting), { threshold: 0.35 }).observe(root);
  }

  root.classList.add('is-live');
  director.seek(0);   // draws the first scene (a still frame while it is held back)
  sync();
  return director;
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('tour');
  if (root) { try { initTour(root); } catch (error) { console.error('tour: could not start', error); } }
}
