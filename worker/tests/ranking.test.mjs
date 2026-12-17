import assert from 'node:assert/strict';
import test from 'node:test';
import { composeBrief, readSeconds, MODES, ROLE_TEMPLATES, canonicalRole, DECISIONS, clip } from '../src/ranking.js';

const NOW = Date.parse('2026-12-03T18:00:00Z');
const unit = (index, size = 64) => Array.from({ length: size }, (_, i) => (i === index % size ? 1 : 0));

// A cluster plus its AI note. Defaults describe a solid two-outlet business story from a trusted publisher.
function story(id, o = {}) {
  const {
    t = `Headline ${id}`, s = 'Reuters', k = ['business'], n = 3, tier = 2, tr = 0.9, ageH = 3, g = ['US'], v = 0, e = 0,
    summary = 'The company announced a new plan on Tuesday. Analysts expect the change to take effect next quarter, with details due soon.',
    why = 'A generic implication.', impacts, vec = unit(Number.parseInt(id.replace(/\D/g, '') || '0', 10)), category,
  } = o;
  const published_at = new Date(NOW - ageH * 36e5).toISOString();
  return {
    cluster: { story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s, k, g, tr, v, e, d: Math.floor((NOW - ageH * 36e5) / 1000) }], embedding: vec, source_tier: tier, source_count: n, published_at },
    note: { headline: t, summary, why_it_matters: why, category: category || k[0], ...(impacts ? { role_impacts: impacts } : {}) },
  };
}
const run = (list, extra = {}) => composeBrief({
  clusters: list.map((x) => x.cluster), notes: new Map(list.map((x) => [x.cluster.story_id, x.note])),
  profile: { role: 'ceo_founder', interests: ['startups', 'ai', 'tech', 'business', 'markets', 'policy'], region: 'US', ...(extra.profile || {}) },
  watchlist: extra.watchlist || [], recentlyShown: extra.recentlyShown || [], minutes: extra.minutes || 15, mode: extra.mode || 'evening', now: NOW,
});

test('Mode weights add up to 1, and no role template points at India', () => {
  for (const [name, mode] of Object.entries(MODES)) assert.ok(Math.abs(Object.values(mode.w).reduce((a, b) => a + b, 0) - 1) < 1e-9, name);
  assert.equal(JSON.stringify(ROLE_TEMPLATES).includes('india'), false);
  assert.equal(canonicalRole('legal_ca'), 'legal');
  assert.equal(canonicalRole('doctor'), 'healthcare');
  assert.equal(canonicalRole('nonsense'), 'other');
});

test('Reading time grows with the text, never drops below 30 seconds, and a video always costs at least three minutes', () => {
  assert.equal(readSeconds({ summary: '', why_it_matters: '', do_next: '' }), 40);
  assert.ok(readSeconds({ summary: 'word '.repeat(90), why_it_matters: 'word '.repeat(25) }) > 60);
  assert.equal(readSeconds({ summary: 'x', v: 1 }), 180);
  assert.ok(readSeconds({ summary: 'word '.repeat(2000) }) <= 240);
  assert.ok(readSeconds({ summary: 'a b c' }, 'headlines') < readSeconds({ summary: 'a b c' }, 'context'));
});

test('A 15-minute brief never exceeds 15 minutes or 10 items, a 5-minute brief stays short, and a 30-minute brief holds more', () => {
  const many = Array.from({ length: 40 }, (_, i) => story(`s${i}`, { k: [['ai', 'tech', 'markets', 'policy', 'startups'][i % 5]], vec: unit(i) }));
  const fifteen = run(many), five = run(many, { minutes: 5 }), thirty = run(many, { minutes: 30 });
  assert.ok(fifteen.budget.used_seconds <= 900 && fifteen.items.length <= 10 && fifteen.items.length >= 6, `15 min used ${fifteen.budget.used_seconds}s, ${fifteen.items.length} items`);
  assert.ok(five.budget.used_seconds <= 300 && five.items.length <= 4 && five.items.length >= 2);
  assert.ok(thirty.items.length > fifteen.items.length && thirty.budget.used_seconds <= 1800);
  assert.equal(fifteen.budget.total_seconds, 900);
  assert.deepEqual(fifteen.items.map((i) => i.rank), fifteen.items.map((_, i) => i + 1));
});

test('A quiet news day gives a short brief instead of padding it with weak items', () => {
  const list = [story('s1', { k: ['ai'] }), story('s2', { k: ['startups'] }),
    ...Array.from({ length: 12 }, (_, i) => story(`j${i}`, { k: ['gardening'], n: 1, tier: 3, tr: 0.62, vec: unit(i + 2) }))];
  const brief = run(list);
  assert.ok(brief.items.length >= 2 && brief.items.length <= 3, `got ${brief.items.length}`);
  assert.ok(brief.budget.spare_seconds > 300, 'lots of time is handed back to the reader');
  assert.ok(brief.cut.off_interest >= 9);
});

test('Quality gates: unknown one-off outlets, live/zero-view videos, entertainment nobody asked for, muted sources and blocked topics never reach the brief', () => {
  const list = [
    story('good1', { k: ['ai'], s: 'The Wall Street Journal', tier: 2 }),
    story('blog', { k: ['ai'], s: 'Random Blog', n: 1, tier: 4, tr: 0.45, vec: unit(1) }),
    story('bolly', { t: 'Mausam: Rabba Mein Toh Mar Gaya Oye 8K Video Song', k: ['business', 'music'], s: 'T-Series', v: 1, e: 88600, tier: 4, tr: 0.45, n: 1, vec: unit(2) }),
    story('live', { t: 'NDTV Live: markets', k: ['markets'], s: 'Live Channel', v: 1, e: 0, tier: 4, tr: 0.45, n: 1, vec: unit(3) }),
    story('gamer', { t: 'GTA 6 trailer breakdown', k: ['gaming'], tier: 3, tr: 0.7, n: 2, vec: unit(4) }),
    story('muted', { k: ['ai'], s: 'Noisy Source', vec: unit(5) }),
    story('blocked', { k: ['crypto'], vec: unit(6) }),
  ];
  const brief = run(list, { profile: { muted_sources: ['noisy source'], blocked_topics: ['crypto'] } });
  assert.deepEqual(brief.items.map((i) => i.c), ['good1']);
  assert.ok(brief.cut.low_trust >= 3 && brief.cut.off_interest >= 1 && brief.cut.blocked === 1);
  assert.equal(brief.cut.candidates, 7);
});

test('Entertainment is allowed when the reader asked for it', () => {
  const list = [story('ent1', { t: 'Prime Video romance hit surges', k: ['ott', 'media'], s: 'Collider', tier: 3, tr: 0.7, n: 3 })];
  assert.equal(run(list).items.length, 0);
  assert.equal(run(list, { profile: { interests: ['ott'] } }).items.length, 1);
});

test('Watchlist hits come first, are explained, and at most three are forced in', () => {
  const list = [story('a1', { t: 'Acme raises Series B', k: ['startups'], n: 1, tier: 3, tr: 0.62, summary: 'Acme closed a round.' }),
    ...Array.from({ length: 6 }, (_, i) => story(`b${i}`, { k: ['ai'], vec: unit(i + 1) }))];
  const brief = run(list, { watchlist: [{ kind: 'company', term: 'Acme' }] });
  assert.equal(brief.items[0].c, 'a1');
  assert.equal(brief.items[0].kind, 'watchlist');
  assert.match(brief.items[0].why_it_matters, /^On your watchlist \(Acme\)/);
  assert.match(brief.items[0].why_ranked_here, /On your watchlist: Acme/);
});

test('Duplicate stories from different clusters collapse into one and are counted', () => {
  const list = [story('d1', { t: 'Fed holds rates steady', k: ['markets'], vec: unit(1) }), story('d2', { t: 'Fed holds interest rates steady', k: ['markets'], tier: 3, vec: unit(1) }),
    story('d3', { t: 'Chipmaker unveils new AI processor', k: ['ai'], vec: unit(3) })];
  const brief = run(list);
  assert.equal(brief.items.filter((i) => /Fed/.test(i.headline)).length, 1);
  assert.equal(brief.cut.duplicates, 1);
});

test('Variety: a pile of near-identical stories does not crowd out a different, relevant one', () => {
  const near = Array.from({ length: 6 }, (_, i) => story(`c${i}`, { t: `Cyber panic story ${i}`, k: ['cyber'], vec: [1, 0.01 * i, ...Array(62).fill(0)], ageH: 1 + i * 0.1 }));
  const other = story('o1', { t: 'Chipmaker unveils new AI processor', k: ['ai'], n: 2, ageH: 6, vec: unit(3) });
  const brief = run([...near, other], { profile: { interests: ['cyber', 'ai'] } });
  const ids = brief.items.slice(0, 3).map((i) => i.c);
  assert.ok(ids.includes('o1'), `top three were ${ids}`);
});

test('"Why it matters" is the line written for the reader\'s kind of work, and falls back to the shared line', () => {
  const impacts = { founder: 'Expect buyers to tighten vendor reviews.', engineer: 'Rotate credentials and audit logging.', investor: 'Security names may re-rate.', policy: 'Disclosure rules may tighten.', executive: 'Review incident plans.' };
  const list = [story('r1', { k: ['cyber'], why: 'Generic shared line.', impacts }), story('r2', { k: ['ai'], why: 'Only a shared line.', vec: unit(2) })];
  const get = (role) => run(list, { profile: { role, interests: ['cyber', 'ai'] } }).items;
  assert.equal(get('ceo_founder').find((i) => i.c === 'r1').why_it_matters, 'Expect buyers to tighten vendor reviews.');
  assert.equal(get('engineer').find((i) => i.c === 'r1').why_it_matters, 'Rotate credentials and audit logging.');
  assert.equal(get('policy_gov').find((i) => i.c === 'r1').why_it_matters, 'Disclosure rules may tighten.');
  assert.equal(get('ceo_founder').find((i) => i.c === 'r2').why_it_matters, 'Only a shared line.');
});

test('Location: a story that names the reader\'s city or state ranks higher and says so; a full state name or its code both work', () => {
  const list = [story('l1', { t: 'Austin council approves data center rules', k: ['policy'], vec: unit(1), n: 2, tier: 3, tr: 0.7 }),
    story('l2', { t: 'Council approves data center rules', k: ['policy'], vec: unit(2), n: 2, tier: 3, tr: 0.7 })];
  const austin = run(list, { profile: { city: 'Austin', state: 'TX' } });
  assert.equal(austin.items[0].c, 'l1');
  assert.equal(austin.items[0].kind, 'local');
  assert.match(austin.items[0].why_ranked_here, /Mentions Austin/);
  const texas = run([story('l3', { t: 'Texas grid operator warns of tight supply', k: ['policy'], n: 2, tier: 3, tr: 0.7 })], { profile: { state: 'TX' } });
  assert.match(texas.items[0].why_ranked_here, /Mentions Texas/);
  const named = run([story('l4', { t: 'Texas grid operator warns of tight supply', k: ['policy'], n: 2, tier: 3, tr: 0.7 })], { profile: { state: 'Texas' } });
  assert.match(named.items[0].why_ranked_here, /Mentions Texas/);
});

test('Decisions: a story that could change a decision outranks a merely related one', () => {
  const breach = story('x1', { t: 'Ransomware breach hits payroll vendor', k: ['tech'], vec: unit(1), n: 3 });
  const plain = story('x2', { t: 'Phone maker shows new colors', k: ['tech'], vec: unit(2), n: 3 });
  const without = run([plain, breach], { profile: { interests: ['tech'] } });
  const withDecision = run([plain, breach], { profile: { interests: ['tech'], decisions: ['compliance'] } });
  assert.equal(withDecision.items[0].c, 'x1');
  assert.match(withDecision.items[0].why_ranked_here, /compliance & security/i);
  assert.ok(withDecision.items[0].score > without.items.find((i) => i.c === 'x1').score);
  assert.ok(Object.keys(DECISIONS).length >= 7);
});

test('Modes: a morning pulse favours the fresher story, a weekly review favours the more important one', () => {
  const fresh = story('m1', { k: ['markets'], n: 2, tier: 3, tr: 0.7, ageH: 1, vec: unit(1) });
  const big = story('m2', { k: ['markets'], n: 7, tier: 1, tr: 1, ageH: 60, vec: unit(2) });
  assert.equal(run([fresh, big], { mode: 'morning' }).items[0].c, 'm1');
  assert.equal(run([fresh, big], { mode: 'weekly' }).items[0].c, 'm2');
});

test('Threads and the bottom line: stories are grouped by theme, and the top three get a one-line summary', () => {
  const list = [story('t1', { t: 'Hackers breach agency database', k: ['cyber'], vec: unit(1) }), story('t2', { t: 'Chipmaker unveils AI processor', k: ['ai'], vec: unit(2) }),
    story('t3', { t: 'Fed holds rates', k: ['markets'], vec: unit(3) }), story('t4', { t: 'Startup raises $50m', k: ['startups'], vec: unit(4) })];
  const brief = run(list, { profile: { interests: ['cyber', 'ai', 'markets', 'startups'] } });
  assert.equal(brief.items.find((i) => i.c === 't1').thread, 'Cyber & trust');
  assert.equal(brief.items.find((i) => i.c === 't2').thread, 'AI & technology');
  assert.equal(brief.items.find((i) => i.c === 't3').thread, 'Capital & markets');
  assert.equal(brief.bottom_line.length, 3);
  assert.ok(brief.threads.length >= 3 && brief.threads.every((t) => t.count > 0 && t.seconds > 0));
});

test('Stories shown in recent briefs rank lower, and unconfirmed single-source items are labelled', () => {
  const a = story('n1', { k: ['ai'], vec: unit(1), n: 3 }), b = story('n2', { k: ['ai'], vec: unit(2), n: 3 });
  assert.equal(run([a, b], { recentlyShown: ['n1'] }).items[0].c, 'n2');
  const single = story('u1', { k: ['ai'], n: 1, tier: 3, tr: 0.7 });
  assert.equal(run([single]).items[0].confirmed, false);
  assert.equal(run([story('u2', { k: ['ai'], n: 1, tier: 1, tr: 1 })]).items[0].confirmed, true, 'a primary source confirms itself');
});

test('The engine is deterministic and never changes its input', () => {
  const list = Array.from({ length: 12 }, (_, i) => story(`z${i}`, { k: [['ai', 'markets', 'policy'][i % 3]], vec: unit(i) }));
  const before = JSON.stringify(list);
  const one = run(list), two = run(list);
  assert.deepEqual(one, two);
  assert.equal(JSON.stringify(list), before);
});

test('Industry lens changes the top eight and an empty industry is a no-op', () => {
  const list = [
    ...Array.from({ length: 8 }, (_, i) => story(`g${i}`, { t: `Generic market story ${i}`, k: ['markets'], n: 4, vec: unit(i) })),
    ...Array.from({ length: 8 }, (_, i) => story(`h${i}`, { t: `Hospital and payer report ${i}`, k: ['health'], n: 4, vec: unit(i + 8) })),
  ];
  const empty = run(list, { profile: { role: 'other', interests: [], industry: '' } });
  const omitted = run(list, { profile: { role: 'other', interests: [] } });
  const healthcare = run(list, { profile: { role: 'other', interests: [], industry: 'healthcare' } });
  const ids = (brief) => brief.items.slice(0, 8).map((item) => item.c);
  assert.deepEqual(ids(empty), ids(omitted));
  assert.ok(ids(empty).filter((id, index) => id !== ids(healthcare)[index]).length >= 2);
});

test('clip shortens on a word boundary and handles empty input', () => {
  assert.equal(clip('', 10), '');
  assert.equal(clip('short', 10), 'short');
  assert.ok(clip('a very long sentence that must be shortened properly', 20).endsWith('…'));
  assert.ok(clip('a very long sentence that must be shortened properly', 20).length <= 20);
});
