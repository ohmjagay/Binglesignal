import assert from 'node:assert/strict';
import test from 'node:test';
import { renderBrief, briefHTML, planOf, ringHTML, clock } from '../../public/brief.js';
import { composeBrief } from '../src/ranking.js';

// The redesigned Featured page: filters, undo, focus mode, usage counters, the time ring, and safe HTML.
const NOW = Date.now();
const mk = (id, t, k, n, tier, slot) => ({ story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s: 'Reuters', k, g: ['US'], tr: 0.95 }], embedding: Array.from({ length: 12 }, (_, i) => (i === slot ? 1 : 0)), source_tier: tier, source_count: n, published_at: new Date(NOW - 40 * 6e4).toISOString() });
const clusters = [mk('a1', 'Hackers breach agency database', ['cyber'], 5, 1, 0), mk('b2', 'Chipmaker unveils AI processor', ['ai'], 3, 1, 1), mk('c3', 'Fed holds rates steady', ['markets'], 4, 1, 2), mk('d4', 'Startup raises a large round', ['startups'], 1, 3, 3)];
const profile = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00', delivery_channel: 'app', brief_length: 10, interests: ['cyber', 'ai', 'markets', 'startups'], blocked_topics: [], muted_sources: [], never_show: [], decisions: ['hiring'], city: 'Austin', state: 'TX', depth: 'balanced', cadence: ['morning'] };

function page(t) {
  const calls = [], storage = new Map();
  globalThis.window = { BSAuth: { token: async () => 'token' } };
  globalThis.localStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; delete globalThis.window; delete globalThis.localStorage; });
  globalThis.fetch = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method || 'GET', body });
    if (String(path).startsWith('/api/brief?')) {
      const q = new URL(path, 'https://x.test').searchParams;
      const filters = { threads: (q.get('threads') || '').split('|').filter(Boolean), confirmed: q.get('confirmed') === '1', watch: q.get('watch') === '1' };
      return Response.json({ brief: composeBrief({ clusters, notes: new Map(), profile, minutes: Number(q.get('minutes')), mode: 'evening', now: NOW, filters }), setup_complete: true });
    }
    if (path === '/api/profile') return Response.json({ profile });
    return Response.json({ ok: true });
  };
  const root = { innerHTML: '', onclick: null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], insertAdjacentHTML() {} };
  const click = (dataset, el = {}) => { el.dataset = dataset; return root.onclick({ target: { closest: () => el }, preventDefault() {} }); };
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return { root, calls, click, settle };
}
const ids = (html) => [...html.matchAll(/<li class="bx-item[^"]*" data-id="([^"]+)"/g)].map((m) => m[1]);

test('Thread chips re-pack the brief on the server: one thread, then back to All; "Confirmed only" and the chips list survive', async (t) => {
  const p = page(t); await renderBrief(p.root, { name: 'Ada' }); await p.settle();
  const all = ids(p.root.innerHTML);
  assert.ok(all.length >= 3);
  assert.match(p.root.innerHTML, /data-b15="thread" data-th="AI &amp; technology"/);
  await p.click({ b15: 'thread', th: 'AI & technology' });
  assert.ok(p.calls.some((c) => c.path === `/api/brief?minutes=15&threads=${encodeURIComponent('AI & technology')}`), 'the filter goes to the server so the time is refilled');
  assert.deepEqual(ids(p.root.innerHTML), ['b2'], 'only the AI story');
  assert.match(p.root.innerHTML, /data-b15="thread" data-th="Cyber &amp; trust"/, 'the other chips are still there to switch back');
  assert.match(p.root.innerHTML, /aria-pressed="true"[^>]*>[^<]*<svg[^]*?AI &amp; tech|data-th="AI &amp; technology" aria-pressed="true"/);
  await p.click({ b15: 'thread', th: '' });
  assert.deepEqual(ids(p.root.innerHTML), all);
  await p.click({ b15: 'confirmed' });
  assert.ok(p.calls.some((c) => c.path === '/api/brief?minutes=15&confirmed=1'));
  await p.click({ b15: 'clear' });
  assert.equal(p.calls.at(-1).path, '/api/brief?minutes=15');
});

test('Done shows an Undo; Undo puts the story back, re-opens it and the time ring grows again', async (t) => {
  const p = page(t); await renderBrief(p.root, { name: 'Ada' }); await p.settle();
  const first = ids(p.root.innerHTML)[0];
  await p.click({ b15: 'done', id: first });
  assert.match(p.root.innerHTML, /class="toast"[^>]*>Marked done\.<button type="button" data-b15="undo">Undo/);
  assert.match(p.root.innerHTML, new RegExp(`class="bx-item[^"]*is-done[^"]*" data-id="${first}"`));
  const left = p.root.innerHTML.match(/class="bx-left">([\d:]+)</)[1];
  await p.click({ b15: 'undo' });
  assert.doesNotMatch(p.root.innerHTML, /is-done/);
  assert.match(p.root.innerHTML, new RegExp(`is-open[^>]*data-id="${first}"`));
  assert.notEqual(p.root.innerHTML.match(/class="bx-left">([\d:]+)</)[1], left, 'the ring remaining time changed back');
});

test('Skipping gives the time back: the ring shrinks, the later stories start sooner, and the count of remaining stories drops', () => {
  const brief = composeBrief({ clusters, notes: new Map(), profile, minutes: 15, mode: 'evening', now: NOW });
  const before = planOf(brief, {}), after = planOf(brief, { skipped: [brief.items[0].c] });
  assert.equal(before.planned - after.planned, brief.items[0].seconds);
  assert.equal(after.left, after.planned);
  const html = briefHTML(brief, { skipped: [brief.items[0].c], open: brief.items[1].c });
  assert.equal(ids(html).length, brief.items.length - 1, 'a skipped story leaves the list');
  assert.match(html, new RegExp(`<span class="bx-t"[^>]*><svg[^]*?<\\/svg> ${clock(brief.budget.reserved_seconds)}<\\/span>`), 'the next story now starts right after the bottom line');
});

test('Focus mode shows one story at a time, Done moves on, and finishing leaves focus mode and shows the end card', async (t) => {
  const p = page(t); await renderBrief(p.root, { name: 'Ada' }); await p.settle();
  const order = ids(p.root.innerHTML);
  await p.click({ b15: 'focus' });
  assert.match(p.root.innerHTML, /class="bx-focus th-[a-z]+" role="dialog" aria-modal="true"/);
  assert.match(p.root.innerHTML, new RegExp(`data-b15="done" data-id="${order[0]}"`));
  for (const id of order) await p.click({ b15: 'done', id });
  assert.doesNotMatch(p.root.innerHTML, /bx-focus/);
  assert.match(p.root.innerHTML, /You’re done\./);
  assert.match(p.root.innerHTML, /All clear/);
});

test('Which features are used: counters are batched into ONE /api/usage call when the brief is finished', async (t) => {
  const p = page(t); await renderBrief(p.root, { name: 'Ada' }); await p.settle();
  const order = ids(p.root.innerHTML);
  await p.click({ b15: 'done', id: order[0] });
  for (const id of order.slice(1)) await p.click({ b15: 'skip', id });
  await p.settle();
  const usage = p.calls.filter((c) => c.path === '/api/usage');
  assert.equal(usage.length, 1, 'one batched request, not one per click');
  const events = Object.fromEntries(usage[0].body.events.map((e) => [e.action, e.n]));
  assert.equal(events.open, 1);
  assert.equal(events.item_done, 1);
  assert.equal(events.item_skipped, order.length - 1);
  assert.equal(events.brief_completed, 1);
  assert.ok(usage[0].body.events.every((e) => e.feature === 'brief'));
});

test('Useful, Not useful and Save stay marked after the page redraws', async (t) => {
  const p = page(t); await renderBrief(p.root, { name: 'Ada' }); await p.settle();
  const id = ids(p.root.innerHTML)[0];
  await p.click({ b15: 'like', id });
  await p.click({ b15: 'toggle', id });          // any redraw
  await p.click({ b15: 'toggle', id });
  assert.match(p.root.innerHTML, new RegExp(`bx-up on" data-b15="like" data-id="${id}"[^>]*disabled`));
});

test('Everything from the news feeds is escaped, and only https links are used', () => {
  const brief = composeBrief({ clusters, notes: new Map(), profile, minutes: 15, mode: 'evening', now: NOW });
  const evil = { ...brief.items[0], headline: '<img src=x onerror=alert(1)>', summary: '"><script>alert(2)</script>', why_it_matters: '<b>x</b>', s: '<svg onload=1>', u: 'javascript:alert(3)', outlets: ['<i>y</i>', 'Reuters'] };
  const html = briefHTML({ ...brief, items: [evil, ...brief.items.slice(1)] }, { open: evil.c });
  assert.doesNotMatch(html, /<img src=x|<script>alert|<svg onload|<b>x<\/b>|<i>y<\/i>|href="javascript:/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /href="#"/);
});

test('The ring is an accessible image that reads out the time left; "bottom line" time is part of the budget', () => {
  const brief = composeBrief({ clusters, notes: new Map(), profile, minutes: 5, mode: 'evening', now: NOW });
  const html = ringHTML(brief, {});
  const total = brief.budget.total_seconds;
  assert.match(html, new RegExp(`role="img" aria-label="${clock(planOf(brief, {}).left)} left of ${clock(total)}"`));
  assert.ok((html.match(/<circle class="bx-seg/g) || []).length >= brief.items.length, 'one arc per story');
});
