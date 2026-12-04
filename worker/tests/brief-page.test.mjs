import assert from 'node:assert/strict';
import test from 'node:test';
import { renderBrief } from '../../public/brief.js';
import { composeBrief } from '../src/ranking.js';

// Runs the real public/brief.js against a small fake page: clicks, progress, completion event, length switch, and the setup form.
const NOW = Date.now();
const mk = (id, t, k, n, tier, seconds = 0) => ({ story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s: 'Reuters', k, g: ['US'], tr: 0.95 }], embedding: Array.from({ length: 12 }, (_, i) => (i === seconds ? 1 : 0)), source_tier: tier, source_count: n, published_at: new Date(NOW - 36e5).toISOString() });
const clusters = [mk('a1', 'Hackers breach agency database', ['cyber'], 5, 1, 0), mk('b2', 'Chipmaker unveils AI processor', ['ai'], 3, 1, 1), mk('c3', 'Fed holds rates steady', ['markets'], 4, 1, 2)];
const profile = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00', delivery_channel: 'app', brief_length: 10, interests: ['cyber', 'ai', 'markets'], blocked_topics: [], muted_sources: [], city: 'Austin', state: 'TX', sector: 'B2B SaaS', decisions: ['compliance'], depth: 'balanced', cadence: ['morning'], never_show: [] };

function page(t, { setupComplete = true } = {}) {
  const calls = [];
  const storage = new Map();
  globalThis.window = { BSAuth: { token: async () => 'token' } };
  globalThis.localStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; delete globalThis.window; delete globalThis.localStorage; });
  globalThis.fetch = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method || 'GET', body });
    if (String(path).startsWith('/api/brief?')) {
      const minutes = Number(new URL(path, 'https://x.test').searchParams.get('minutes'));
      return Response.json({ brief: composeBrief({ clusters, notes: new Map(), profile, minutes, mode: 'evening', now: NOW }), setup_complete: setupComplete });
    }
    if (path === '/api/profile') return Response.json({ profile });
    return Response.json({ ok: true });
  };
  const listeners = [];
  const fields = { '#b15-state': { value: 'TX' }, '#b15-city': { value: ' Austin ' }, '#b15-sector': { value: 'Fintech' }, '#b15-role': { value: 'engineer' }, '#b15-err': { textContent: '', hidden: true } };
  const root = {
    innerHTML: '', onclick: null, addEventListener: (type, fn) => listeners.push([type, fn]),
    querySelector: (sel) => (sel === 'input[name="depth"]:checked' ? { value: 'context' } : fields[sel]),
    querySelectorAll: (sel) => (sel.includes('decisions') ? [{ value: 'compliance' }, { value: 'hiring' }] : sel.includes('cadence') ? [{ value: 'morning' }] : []),
    insertAdjacentHTML: () => {},
  };
  const click = (dataset, el = {}) => { el.dataset = dataset; return root.onclick({ target: { closest: () => el }, preventDefault() {} }); };
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return { root, calls, click, listeners, fields, settle };
}

test('The brief loads, opens the first item, and a click on a headline opens another', async (t) => {
  const p = page(t);
  await renderBrief(p.root, { name: 'Ada' });
  assert.match(p.root.innerHTML, /Ada, your 15 minutes/);
  assert.equal((p.root.innerHTML.match(/aria-expanded="true"/g) || []).length, 1);
  const second = clusters[1].story_id;
  await p.click({ b15: 'toggle', id: second });
  assert.match(p.root.innerHTML, new RegExp(`aria-expanded="true"[^>]*>\\s*<h2[^>]*>Chipmaker|data-id="${second}"[^]*?aria-expanded="true"`));
});

test('Done moves to the next item and remembers progress; finishing everything records ONE completion event', async (t) => {
  const p = page(t);
  await renderBrief(p.root, {});
  const ids = clusters.map((c) => c.story_id);
  const lead = (await (await fetch('/api/brief?minutes=15')).json()).brief.items.map((i) => i.c);
  for (const [index, id] of lead.entries()) { await p.click({ b15: index === 1 ? 'skip' : 'done', id }); await p.settle(); }
  assert.match(p.root.innerHTML, /You’re done\./);
  assert.match(p.root.innerHTML, /<li class="done">/);
  assert.match(p.root.innerHTML, /<li class="skipped">/);
  await p.settle();
  const events = p.calls.filter((c) => c.path === '/api/brief/event');
  assert.equal(events.length, 1, 'reported once');
  assert.equal(events[0].body.event_name, 'brief_completed');
  assert.equal(events[0].body.items_done, lead.length - 1);
  assert.ok(events[0].body.minutes_used > 0 && events[0].body.minutes_used <= 15);
  assert.ok(p.calls.some((c) => c.path === '/api/feedback' && c.body.signal === 'dwell'), 'Done is learned from');
  assert.ok(p.calls.some((c) => c.path === '/api/feedback' && c.body.signal === 'skip'), 'Skip is learned from');
  assert.ok(ids.length === 3);
});

test('Save, Useful and Not useful send the matching signal once and lock the button', async (t) => {
  const p = page(t);
  await renderBrief(p.root, {});
  const id = clusters[0].story_id;
  for (const [act, signal] of [['save', 'save'], ['like', 'like'], ['less', 'less_like']]) {
    const el = { disabled: false, textContent: '' };
    await p.click({ b15: act, id }, el);
    assert.equal(el.disabled, true);
    assert.ok(p.calls.some((c) => c.path === '/api/feedback' && c.body.signal === signal && c.body.story_id === id), signal);
  }
});

test('Switching to 5 minutes fetches a shorter brief; the theme view groups by thread', async (t) => {
  const p = page(t);
  await renderBrief(p.root, {});
  await p.click({ b15: 'minutes', m: '5' });
  await p.settle();
  assert.ok(p.calls.some((c) => c.path === '/api/brief?minutes=5'));
  assert.match(p.root.innerHTML, /Your 5 minutes/);
  await p.click({ b15: 'order', g: '1' });
  assert.match(p.root.innerHTML, /b15-thread/);
});

test('A reader without a profile sees the setup form first, can skip it, and saving sends the full merged profile to PUT /api/profile', async (t) => {
  const p = page(t, { setupComplete: false });
  await renderBrief(p.root, {});
  assert.match(p.root.innerHTML, /Tell us how you spend your 15 minutes/);
  assert.match(p.root.innerHTML, /Skip for now/);
  const saveListener = p.listeners.find(([type]) => type === 'click')[1];
  const button = { id: 'b15-save', disabled: false };
  await saveListener({ target: button });
  await p.settle();
  const put = p.calls.find((c) => c.method === 'PUT');
  assert.ok(put, 'profile saved');
  assert.deepEqual([put.body.state, put.body.city, put.body.role, put.body.depth], ['TX', 'Austin', 'engineer', 'context']);
  assert.deepEqual(put.body.decisions, ['compliance', 'hiring']);
  assert.equal(put.body.region, 'US');
  assert.equal(put.body.delivery_time, '07:00', 'settings the form does not ask about are kept');
  assert.deepEqual(put.body.interests, profile.interests);
  // skipping the form shows a general brief with a reminder
  const q = page(t, { setupComplete: false });
  await renderBrief(q.root, {});
  await q.click({ b15: 'later' });
  assert.match(q.root.innerHTML, /This brief is general\./);
});

test('The state is required, and an API error is shown instead of a blank page', async (t) => {
  const p = page(t, { setupComplete: false });
  await renderBrief(p.root, {});
  p.fields['#b15-state'].value = '';
  await p.listeners.find(([type]) => type === 'click')[1]({ target: { id: 'b15-save', disabled: false } });
  assert.match(p.fields['#b15-err'].textContent, /choose your state/i);
  assert.equal(p.calls.some((c) => c.method === 'PUT'), false);
  globalThis.fetch = async () => Response.json({ error: 'Your brief is refreshing. Please try again in a minute.' }, { status: 503 });
  const broken = page(t);
  globalThis.fetch = async () => Response.json({ error: 'Your brief is refreshing. Please try again in a minute.' }, { status: 503 });
  await renderBrief(broken.root, {});
  assert.match(broken.root.innerHTML, /Your brief is refreshing/);
});
