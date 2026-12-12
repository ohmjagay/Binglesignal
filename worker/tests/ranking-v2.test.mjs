import assert from 'node:assert/strict';
import test from 'node:test';
import { composeBrief } from '../src/ranking.js';

const NOW = Date.parse('2026-12-08T15:00:00Z');
const unit = (index, size = 64) => Array.from({ length: size }, (_, i) => (i === index % size ? 1 : 0));
function story(id, o = {}) {
  const { t = `Headline ${id}`, s = 'Reuters', k = ['business'], n = 3, tier = 2, tr = 0.9, ageH = 3, summary = 'The company announced a new plan on Tuesday. Analysts expect the change to take effect next quarter, with details due soon.', vec = unit(Number.parseInt(id.replace(/\D/g, '') || '0', 10)), extraSources = [] } = o;
  return {
    cluster: { story_id: id, stories: [{ id: `${id}-a`, t, u: `https://news.example/${id}`, s, k, g: ['US'], tr, v: 0, e: 0, d: Math.floor((NOW - ageH * 36e5) / 1000) }, ...extraSources.map((name, i) => ({ id: `${id}-x${i}`, t, u: `https://other.example/${id}/${i}`, s: name, k, g: ['US'], tr, v: 0, e: 0 }))],
      embedding: vec, source_tier: tier, source_count: n, published_at: new Date(NOW - ageH * 36e5).toISOString() },
    note: { headline: t, summary, why_it_matters: 'It touches your roadmap.', category: k[0] },
  };
}
const run = (list, extra = {}) => composeBrief({
  clusters: list.map((x) => x.cluster), notes: new Map(list.map((x) => [x.cluster.story_id, x.note])),
  profile: { role: 'ceo_founder', interests: ['startups', 'ai', 'tech', 'business', 'markets', 'policy', 'cyber'], region: 'US', ...(extra.profile || {}) },
  watchlist: extra.watchlist || [], recentlyShown: extra.recentlyShown || [], minutes: extra.minutes || 15, mode: 'evening', now: NOW, filters: extra.filters || {},
});
const mixed = () => Array.from({ length: 24 }, (_, i) => story(`s${i}`, { k: [['ai', 'markets', 'policy', 'cyber', 'startups', 'tech'][i % 6]], vec: unit(i), n: 1 + (i % 4), tier: 1 + (i % 3), ageH: 0.5 + (i % 9) }));

test('"Breaking" is rare and honest: widely reported within 90 minutes (or official within 3 hours). A few hours later it is "Developing".', () => {
  const kinds = (o) => run([story('s1', { n: 4, tier: 2, ...o })]).items[0].kind;
  assert.equal(kinds({ ageH: 1 }), 'breaking');
  assert.equal(kinds({ ageH: 4 }), 'developing', 'the same story four hours later is not "breaking" any more');
  assert.equal(kinds({ n: 2, tier: 1, ageH: 2.5 }), 'breaking', 'an official source confirming it counts');
  assert.notEqual(kinds({ n: 4, ageH: 20 }), 'breaking');
  const brief = run(mixed());
  assert.ok(brief.items.filter((i) => i.kind === 'breaking').length <= Math.ceil(brief.items.length / 2), 'not every card shouts');
});

test('The time on screen adds up: every item second plus the bottom-line reserve is exactly the time used', () => {
  for (const minutes of [5, 15, 30]) {
    const brief = run(mixed(), { minutes });
    const sum = brief.items.reduce((a, i) => a + i.seconds, 0);
    assert.equal(brief.budget.used_seconds, Math.min(brief.budget.total_seconds, sum + brief.budget.reserved_seconds), `${minutes} minutes`);
    assert.ok(brief.budget.used_seconds <= brief.budget.total_seconds);
  }
});

test('Each item says how fresh it is, how sure we are, how much is at stake and which outlets reported it', () => {
  const brief = run([story('s1', { n: 3, ageH: 2, extraSources: ['AP', 'BBC News', 'AP'] }), story('s2', { n: 1, tier: 3, ageH: 10, vec: unit(2) })], { recentlyShown: ['s2'] });
  const a = brief.items.find((i) => i.c === 's1'), b = brief.items.find((i) => i.c === 's2');
  assert.equal(a.age_min, 120);
  assert.equal(a.confidence, 'confirmed');
  assert.deepEqual(a.outlets, ['Reuters', 'AP', 'BBC News'], 'distinct outlets, in order');
  assert.equal(a.is_new, true);
  assert.equal(b.is_new, false, 'it was in a recent brief');
  assert.equal(b.confidence, 'single');
  assert.ok(['high', 'medium', 'low'].includes(a.stakes));
});

test('Filters re-pack the brief: only chosen threads, only confirmed stories, only the watchlist; the thread chips never shrink', () => {
  const all = run(mixed());
  assert.ok(all.available_threads.length >= 4);
  const only = run(mixed(), { filters: { threads: ['AI & technology'] } });
  assert.ok(only.items.length > 0 && only.items.every((i) => i.thread === 'AI & technology'));
  assert.deepEqual(only.available_threads, all.available_threads, 'the chips list is the same, so the reader can switch back');
  assert.deepEqual(only.filters, { threads: ['AI & technology'], confirmed: false, watch: false });
  const sure = run(mixed(), { filters: { confirmed: true } });
  assert.ok(sure.items.length > 0 && sure.items.every((i) => i.confirmed));
  const watched = run(mixed(), { watchlist: [{ kind: 'keyword', term: 'Headline s3' }], filters: { watch: true } });
  assert.ok(watched.items.length >= 1 && watched.items.every((i) => i.kind === 'watchlist'));
  assert.equal(run(mixed(), { filters: { threads: ['No such thread'] } }).items.length, 0, 'an impossible filter returns an empty brief, not filler');
});
