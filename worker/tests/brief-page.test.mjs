import assert from 'node:assert/strict';
import test from 'node:test';
import { renderBrief } from '../../public/brief.js';
import { composeBrief } from '../src/ranking.js';

// Runs the real public/brief.js against a small fake page: clicks, progress, completion event, length switch, and the setup form.
const NOW = Date.now();
const mk = (id, t, k, n, tier, seconds = 0) => ({ story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s: 'Reuters', k, g: ['US'], tr: 0.95 }], embedding: Array.from({ length: 12 }, (_, i) => (i === seconds ? 1 : 0)), source_tier: tier, source_count: n, published_at: new Date(NOW - 36e5).toISOString() });
const clusters = [mk('a1', 'Hackers breach agency database', ['cyber'], 5, 1, 0), mk('b2', 'Chipmaker unveils AI processor', ['ai'], 3, 1, 1), mk('c3', 'Fed holds rates steady', ['markets'], 4, 1, 2)];
const profile = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00', delivery_channel: 'app', brief_length: 10, interests: ['cyber', 'ai', 'markets'], blocked_topics: [], muted_sources: [], city: 'Austin', state: 'TX', sector: 'B2B SaaS', decisions: ['compliance'], depth: 'balanced', cadence: ['morning'], never_show: [] };

function page(t, { setupComplete = true, profile: stored = profile, putError = '' } = {}) {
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
    if (path === '/api/profile' && init.method === 'PUT' && putError) return Response.json({ error: putError }, { status: 400 });
    if (path === '/api/profile') return Response.json({ profile: stored });
    return Response.json({ ok: true });
  };
  const listeners = [];
  const fields = { '#b15-state': { value: 'TX' }, '#b15-city': { value: ' Austin ' }, '#b15-sector': { value: 'Fintech' }, '#b15-role': { value: 'engineer' }, '#b15-err': { textContent: '', hidden: true }, '#b15-cityhint': { innerHTML: '' } };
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
  assert.match(p.root.innerHTML, /Ada, your <span>15 minutes<\/span>/);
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
  assert.ok(p.calls.some((c) => c.path === '/api/brief?minutes=5&slot=auto'));
  assert.match(p.root.innerHTML, /Your <span>5 minutes<\/span>/);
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
  p.fields['#b15-state'].value = ''; p.fields['#b15-city'].value = '';   // no state and no city to take it from
  await p.listeners.find(([type]) => type === 'click')[1]({ target: { id: 'b15-save', disabled: false } });
  assert.match(p.fields['#b15-err'].textContent, /choose your state/i);
  assert.equal(p.calls.some((c) => c.method === 'PUT'), false);
  globalThis.fetch = async () => Response.json({ error: 'Your brief is refreshing. Please try again in a minute.' }, { status: 503 });
  const broken = page(t);
  globalThis.fetch = async () => Response.json({ error: 'Your brief is refreshing. Please try again in a minute.' }, { status: 503 });
  await renderBrief(broken.root, {});
  assert.match(broken.root.innerHTML, /Your brief is refreshing/);
});

const saveClick = (p) => p.listeners.find(([type]) => type === 'click')[1]({ target: { id: 'b15-save', disabled: false } });
const putOf = (p) => p.calls.find((c) => c.method === 'PUT');

test('Saving works when the database returns the time as 07:00:00 (the bug behind "invalid briefing profile") and when stored values are odd', async (t) => {
  const odd = { ...profile, delivery_time: '07:00:00', brief_length: null, interests: ['ai', { id: 'x' }, 'BAD VALUE'], delivery_channel: null, industry: 'x'.repeat(200) };
  const p = page(t, { setupComplete: false, profile: odd });
  await renderBrief(p.root, {});
  await saveClick(p); await p.settle();
  const body = putOf(p).body;
  assert.equal(body.delivery_time, '07:00');
  assert.equal(body.brief_length, 10);
  assert.equal(body.delivery_channel, 'app');
  assert.deepEqual(body.interests, ['ai'], 'only valid saved interests are sent back');
  assert.ok(body.industry.length <= 80);
});

test('City: spelling, capitals and spaces are forgiven and the real name is stored; an empty city is fine', async (t) => {
  const run = async (typed, state = 'CA') => {
    const p = page(t, { setupComplete: false });
    await renderBrief(p.root, {});
    p.fields['#b15-city'].value = typed; p.fields['#b15-state'].value = state;
    await saveClick(p); await p.settle();
    return { p, put: putOf(p) };
  };
  assert.equal((await run('senfransisco')).put.body.city, 'San Francisco');
  assert.equal((await run('  SAN   FRANCISCO  ')).put.body.city, 'San Francisco');
  const shown = await run('Los Angelas');
  assert.equal(shown.put.body.city, 'Los Angeles');
  assert.match(shown.p.fields['#b15-cityhint'].innerHTML, /you typed/);
  const empty = await run('');
  assert.equal(empty.put.body.city, '');
  assert.equal((await run('sf', '')).put.body.state, 'CA', 'a recognisable city fills in its state');
});

test('City that is not in the state or not on the list: the reader is told, nothing is saved yet, and can fix it, keep it, or leave it empty', async (t) => {
  const p = page(t, { setupComplete: false });
  await renderBrief(p.root, {});
  p.fields['#b15-city'].value = 'San Francisco'; p.fields['#b15-state'].value = 'TX';
  await saveClick(p); await p.settle();
  assert.equal(putOf(p), undefined, 'not saved until it is sorted out');
  assert.match(p.fields['#b15-cityhint'].innerHTML, /San Francisco is in California, not Texas/);
  await p.click({ b15: 'city-use', city: 'San Francisco', state: 'CA' });
  assert.equal(p.fields['#b15-state'].value, 'CA');
  await saveClick(p); await p.settle();
  assert.equal(putOf(p).body.city, 'San Francisco');

  const q = page(t, { setupComplete: false });
  await renderBrief(q.root, {});
  q.fields['#b15-city'].value = 'Zzyzxville'; q.fields['#b15-state'].value = 'TX';
  await saveClick(q); await q.settle();
  assert.equal(putOf(q), undefined);
  assert.match(q.fields['#b15-cityhint'].innerHTML, /could not find “Zzyzxville” in Texas/);
  assert.match(q.fields['#b15-cityhint'].innerHTML, /Use it anyway/);
  await q.click({ b15: 'city-keep' });
  await saveClick(q); await q.settle();
  assert.equal(putOf(q).body.city, 'Zzyzxville', 'kept as the reader typed it');

  const r = page(t, { setupComplete: false });
  await renderBrief(r.root, {});
  r.fields['#b15-city'].value = 'Zzyzxville'; r.fields['#b15-state'].value = 'TX';
  await saveClick(r); await r.settle();
  await r.click({ b15: 'city-clear' });
  assert.equal(r.fields['#b15-city'].value, '');
  await saveClick(r); await r.settle();
  assert.equal(putOf(r).body.city, '');
});

test('A server error is shown in plain words, not as "invalid briefing profile"', async (t) => {
  const p = page(t, { setupComplete: false, putError: 'invalid briefing profile' });
  await renderBrief(p.root, {});
  await saveClick(p); await p.settle();
  assert.doesNotMatch(p.fields['#b15-err'].textContent, /invalid briefing profile/);
  assert.match(p.fields['#b15-err'].textContent, /could not save these settings/i);
});
