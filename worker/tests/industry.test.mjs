// The industry lens in the ranking engine: what a person types in "Where you work" and how far it can move a story.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDUSTRIES, industriesFor, industryBoost } from '../src/industry.js';
import { CATS } from '../../public/taxonomy.js';

const story = (categories, text) => ({ categories, text });

test('an empty or missing industry changes nothing', () => {
  for (const profile of [undefined, null, {}, { industry: '' }, { industry: '   ' }, { industry: '???' }]) assert.equal(industryBoost(profile, story(['health'], 'hospital payer')), 0);
});

test('fourteen industries, each with words to recognise it and a real category to match', () => {
  const real = new Set(CATS.map((c) => c[0]));
  assert.equal(Object.keys(INDUSTRIES).length, 14);
  for (const [slug, c] of Object.entries(INDUSTRIES)) {
    assert.ok(c.aliases.length >= 3 && c.keywords.length >= 3, slug);
    assert.ok(c.categories.some((id) => real.has(id)), `${slug} must map to at least one category the site really has`);
  }
  assert.ok(INDUSTRIES.saas.categories.includes('b2bc'), 'B2B and SaaS stories are filed under b2bc');
});

test('people type industries in their own words', () => {
  const pick = (typed) => industriesFor({ industry: typed }).length;
  for (const typed of ['Energy', 'oil & gas', 'Retail / e-commerce', 'Real estate', 'Law firm', 'Hospital system', 'B2B SaaS', 'Manufacturing', 'Logistics and freight', 'Higher education', 'Banking', 'Crypto']) assert.ok(pick(typed) >= 1, typed);
  assert.equal(pick('Gardening'), 0);
});

test('the boost: 0.15 for the right category plus 0.025 per keyword, never above 0.25', () => {
  const profile = { industry: 'energy' };
  assert.equal(industryBoost(profile, story(['sports'], 'a football match')), 0);
  assert.equal(industryBoost(profile, story(['energy'], 'a quiet day')), 0.15);
  assert.ok(Math.abs(industryBoost(profile, story(['sports'], 'opec and oil and lng')) - 0.075) < 1e-9);
  const max = industryBoost(profile, story(['energy'], 'opec oil lng natural gas power grid utility renewable solar nuclear hydrogen battery refinery'));
  assert.equal(max, 0.25);
});

test('whole words only: a CMS software company is not treated as healthcare', () => {
  assert.equal(industriesFor({ industry: 'Content management software (CMS)' }).includes(INDUSTRIES.healthcare), false);
  assert.equal(industryBoost({ industry: 'healthcare' }, story(['tech'], 'Developers praise the new cmsx plugin and accredited courses')), 0, 'cmsx and accredited are not "cms" or "credit"');
  assert.ok(industryBoost({ industry: 'healthcare' }, story(['tech'], 'CMS finalises a Medicare rule')) > 0);
  assert.ok(industryBoost({ industry: 'healthcare' }, story(['tech'], 'Three hospitals join the network')) > 0, 'simple plurals still match');
});

test('two industries: the stronger one counts, the boosts are not added', () => {
  const profile = { industry: 'healthcare and fintech' };
  const both = industryBoost(profile, story(['health', 'fintech'], 'hospital bank'));
  const onlyHealth = industryBoost({ industry: 'healthcare' }, story(['health', 'fintech'], 'hospital bank'));
  assert.ok(both <= 0.25);
  assert.ok(both >= onlyHealth - 1e-9);
});

test('the lens reads the real candidate shape the ranking engine builds (categories + text)', async () => {
  const ranking = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../src/ranking.js', import.meta.url), 'utf8'));
  assert.match(ranking, /industryBoost\(\{ industry: user\.industry \}, c\)/);
  assert.match(ranking, /categories,/);
});
