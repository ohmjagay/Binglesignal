import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { resetLocalLimits } from '../src/local-limit.js';
beforeEach(() => resetLocalLimits());
import worker from '../src/index.js';

const userId = 'aaaaaaaa-0000-0000-0000-000000000009';
const session = `header.${Buffer.from(JSON.stringify({ sub: userId, aal: 'aal1' })).toString('base64url')}.signature`;
const env = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const json = (body, status = 200) => Response.json(body, { status });
const req = (path, init = {}) => new Request(`https://binglesignal.com${path}`, { ...init, headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json', ...(init.headers || {}) } });
const put = (path, body) => req(path, { method: 'PUT', body: JSON.stringify(body) });

function installFetch(context, responder) {
  const original = globalThis.fetch;
  context.after(() => { globalThis.fetch = original; });
  globalThis.fetch = responder;
}
const iso = (hoursAgo) => new Date(Date.now() - hoursAgo * 36e5).toISOString();
const cluster = (id, t, s, k, hoursAgo, n = 3, tier = 2, vector = 0) => ({
  story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s, k, g: ['US'], tr: 0.9 }],
  embedding: Array.from({ length: 16 }, (_, i) => (i === vector ? 1 : 0)), source_tier: tier, source_count: n, published_at: iso(hoursAgo), expires_at: iso(-48),
});
const baseProfile = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00', delivery_channel: 'app', brief_length: 10, interests: ['ai', 'tech', 'business'], blocked_topics: [], muted_sources: [], city: 'Austin', state: 'TX', sector: 'B2B SaaS', decisions: ['compliance'], depth: 'balanced', cadence: ['morning', 'evening'], never_show: [] };

function standardResponder(calls, overrides = {}) {
  return async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    if (url.pathname === '/auth/v1/user') return json({ id: userId });
    if (url.pathname.endsWith('/subscriptions')) return json([{ plan: 'lite', status: 'active' }]);
    if (overrides[url.pathname]) return overrides[url.pathname](url, init);
    if (url.pathname.endsWith('/story_clusters')) return json([
      cluster('c1', 'Hackers breach agency database', 'Reuters', ['cyber'], 3, 5, 1, 0),
      cluster('c2', 'Austin council approves data center rules', 'The Wall Street Journal', ['policy'], 5, 2, 2, 1),
      cluster('c3', 'Chipmaker unveils new AI processor', 'Bloomberg', ['ai'], 8, 3, 1, 2),
      cluster('c4', 'Celebrity gossip roundup', 'Gossip Blog', ['celebrity'], 2, 1, 4, 3),
    ]);
    if (url.pathname.endsWith('/story_notes')) return json([
      { story_id: 'c1', headline: 'Hackers breach agency database', summary: 'Five outlets report a breach.', why_it_matters: 'Shared line.', role_impacts: { founder: 'Expect tougher vendor-security reviews.', engineer: 'Audit access logs.', investor: 'x', policy: 'y', executive: 'z' } },
    ]);
    if (url.pathname.endsWith('/user_profile_v2')) return json([baseProfile]);
    if (url.pathname.endsWith('/watchlists') || url.pathname.endsWith('/feedback') || url.pathname.endsWith('/editions')) return json([]);
    throw new Error(`Unexpected request: ${url.pathname}`);
  };
}

test('/api/brief needs a signed-in reader with an active plan', async (context) => {
  installFetch(context, async () => json({}, 401));
  const noAuth = await worker.fetch(new Request('https://binglesignal.com/api/brief'), env);
  assert.equal(noAuth.status, 401);
});

test('/api/brief composes a time-budgeted brief for this reader: personal why, local boost, junk removed, user-scoped queries only', async (context) => {
  const calls = [];
  installFetch(context, standardResponder(calls));
  const response = await worker.fetch(req('/api/brief?minutes=15&mode=evening'), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { brief, setup_complete } = await response.json();
  assert.equal(setup_complete, true);
  assert.equal(brief.minutes, 15);
  assert.equal(brief.mode, 'evening');
  const ids = brief.items.map((item) => item.c);
  assert.ok(ids.includes('c1') && ids.includes('c2') && ids.includes('c3'));
  assert.ok(!ids.includes('c4'), 'celebrity gossip from an unknown blog is not shown');
  const breach = brief.items.find((item) => item.c === 'c1');
  assert.equal(breach.why_it_matters, 'Expect tougher vendor-security reviews.', 'the founder gets the founder line');
  assert.equal(breach.thread, 'Cyber & trust');
  assert.match(brief.items.find((item) => item.c === 'c2').why_ranked_here, /Mentions Austin/);
  assert.ok(brief.budget.used_seconds <= 900 && brief.cut.candidates === 4);
  for (const { url } of calls.filter(({ url }) => /user_profile_v2|watchlists|feedback|editions/.test(url.pathname))) {
    assert.equal(url.searchParams.get('user_id'), `eq.${userId}`, `${url.pathname} is filtered to the signed-in user`);
  }
  assert.equal(calls.some(({ url }) => /deepseek|openai|anthropic/i.test(url.hostname)), false, 'no AI provider is contacted when a brief is built');
});

test('/api/brief ignores unsupported lengths, honours 5 and 30 minutes, and tells the page when setup is not done', async (context) => {
  const calls = [];
  installFetch(context, standardResponder(calls, { '/rest/v1/user_profile_v2': () => json([{ ...baseProfile, city: '', state: '', decisions: [] }]) }));
  const odd = await (await worker.fetch(req('/api/brief?minutes=999'), env)).json();
  assert.equal(odd.brief.minutes, 15);
  assert.equal(odd.setup_complete, false);
  const five = await (await worker.fetch(req('/api/brief?minutes=5'), env)).json();
  assert.equal(five.brief.minutes, 5);
  assert.ok(five.brief.budget.used_seconds <= 300);
});

test('Before migration 016 is run, /api/brief and /api/profile still work (they fall back to the original columns)', async (context) => {
  const calls = [];
  let first = true;
  installFetch(context, standardResponder(calls, {
    '/rest/v1/user_profile_v2': (url) => {
      if (url.searchParams.get('select').includes('city')) return json({ message: 'column does not exist' }, 400);
      first = false;
      return json([{ ...baseProfile, city: undefined, state: undefined, decisions: undefined }]);
    },
    '/rest/v1/story_notes': (url) => (url.searchParams.get('select').includes('role_impacts') ? json({ message: 'column does not exist' }, 400) : json([])),
  }));
  const brief = await worker.fetch(req('/api/brief'), env);
  assert.equal(brief.status, 200);
  assert.equal(first, false, 'the fallback query ran');
  const profile = await worker.fetch(req('/api/profile'), env);
  assert.equal(profile.status, 200);
});

test('Profile accepts the Featured 15 fields, normalizes the state, and rejects bad values; old payloads without them still work', async (context) => {
  const calls = [];
  installFetch(context, standardResponder(calls, { '/rest/v1/user_profile_v2': () => json([baseProfile]) }));
  const base = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00', delivery_channel: 'app', brief_length: 10, interests: ['ai'], blocked_topics: [], muted_sources: [] };
  const ok = await worker.fetch(put('/api/profile', { ...base, city: ' Austin ', state: 'Texas', sector: 'B2B SaaS', decisions: ['compliance', 'fundraising'], depth: 'context', cadence: ['morning'], never_show: ['sports'] }), env);
  assert.equal(ok.status, 200);
  const write = calls.find(({ init }) => init.method === 'POST' && init.body && JSON.parse(init.body).user_id === userId);
  assert.equal(write.body.state, 'TX');
  assert.equal(write.body.city, 'Austin');
  assert.deepEqual(write.body.decisions, ['compliance', 'fundraising']);
  const legacy = await worker.fetch(put('/api/profile', base), env);
  assert.equal(legacy.status, 200);
  const legacyWrite = calls.filter(({ init }) => init.method === 'POST' && init.body && JSON.parse(init.body).user_id === userId).at(-1);
  assert.equal('city' in legacyWrite.body, false, 'an older form never overwrites the new fields');
  for (const bad of [{ state: 'Atlantis' }, { decisions: ['nonsense'] }, { depth: 'extreme' }, { cadence: ['hourly'] }, { city: 'x'.repeat(61) }, { never_show: ['Bad Value!'] }, { role: 'wizard' }]) {
    const res = await worker.fetch(put('/api/profile', { ...base, ...bad }), env);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  const alias = await worker.fetch(put('/api/profile', { ...base, role: 'legal_ca' }), env);
  assert.equal(alias.status, 200);
  assert.equal(calls.filter(({ init }) => init.method === 'POST' && init.body && JSON.parse(init.body).user_id === userId).at(-1).body.role, 'legal', 'old role ids are mapped to the new ones');
});

test('Finishing a brief records one event and stamps the profile; bad input is rejected', async (context) => {
  const calls = [];
  installFetch(context, standardResponder(calls, { '/rest/v1/events': () => new Response(null, { status: 204 }), '/rest/v1/user_profile_v2': () => new Response(null, { status: 204 }) }));
  const ok = await worker.fetch(req('/api/brief/event', { method: 'POST', body: JSON.stringify({ event_name: 'brief_completed', minutes_used: 11.84, items_done: 6 }) }), env);
  assert.equal(ok.status, 200);
  const event = calls.find(({ url }) => url.pathname.endsWith('/events'));
  assert.equal(event.body.user_id, userId);
  assert.deepEqual(event.body.props, { minutes_used: 11.8, items_done: 6 });
  assert.ok(calls.find(({ url, init }) => url.pathname.endsWith('/user_profile_v2') && init.method === 'PATCH'));
  for (const bad of [{ event_name: 'x', minutes_used: 1, items_done: 1 }, { event_name: 'brief_completed', minutes_used: -1, items_done: 1 }, { event_name: 'brief_completed', minutes_used: 1, items_done: 99 }]) {
    assert.equal((await worker.fetch(req('/api/brief/event', { method: 'POST', body: JSON.stringify(bad) }), env)).status, 400);
  }
});

test('Profile save accepts the time as 07:00:00 (what the database returns), stores 07:00, and tidies or rejects a city', async (context) => {
  const calls = [];
  installFetch(context, standardResponder(calls, { '/rest/v1/user_profile_v2': () => json([baseProfile]) }));
  const base = { role: 'ceo_founder', industry: 'B2B SaaS', region: 'US', timezone: 'America/New_York', delivery_time: '07:00:00', delivery_channel: 'app', brief_length: 10, interests: ['ai'], blocked_topics: [], muted_sources: [] };
  const stored = () => calls.filter(({ init }) => init.method === 'POST' && init.body && JSON.parse(init.body).user_id === userId).at(-1).body;
  assert.equal((await worker.fetch(put('/api/profile', { ...base, city: "  O'Fallon  " }), env)).status, 200);
  assert.equal(stored().delivery_time, '07:00');
  assert.equal(stored().city, "O'Fallon");
  assert.equal((await worker.fetch(put('/api/profile', { ...base, city: 'San   Francisco' }), env)).status, 200);
  assert.equal(stored().city, 'San Francisco');
  assert.equal((await worker.fetch(put('/api/profile', { ...base, city: '' }), env)).status, 200);
  assert.equal(stored().city, '');
  for (const bad of ['<script>alert(1)</script>', 'Austin; DROP TABLE', '12345', 'x'.repeat(61)]) assert.equal((await worker.fetch(put('/api/profile', { ...base, city: bad }), env)).status, 400, bad);
  assert.equal((await worker.fetch(put('/api/profile', { ...base, delivery_time: '07:07:00' }), env)).status, 400, 'odd minutes are still refused');
});
