import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTopStory } from '../../public/topstory.js';
import { sourceDomain, sourceLogo } from '../../public/logos.js';
import { addTopicCoverage } from '../src/index.js';

const fits = (a, id) => a.k.includes(id);
const S = (c, k, q, n = 1, y = '') => ({ a: { c, k, q, n, ...(y ? { y } : {}) } });
const L = [S('war', ['world', 'policy'], 90, 4, 'summary'), S('seed', ['startups'], 70, 1, 'summary'), S('chip', ['ai', 'tech'], 75, 2)];

test('readers with different first interests get different top stories', () => {
  assert.equal(pickTopStory(L, ['startups', 'ai', 'world'], fits).a.c, 'seed');
  assert.equal(pickTopStory(L, ['world', 'ai', 'startups'], fits).a.c, 'war');
  assert.equal(pickTopStory(L, ['ai', 'startups', 'world'], fits).a.c, 'chip');
});
test('the same interests in the same order always give the same story', () => {
  assert.equal(pickTopStory(L, ['ai', 'world'], fits).a.c, pickTopStory(L, ['ai', 'world'], fits).a.c);
});
test('inside one interest a ready summary wins unless the other story is far stronger', () => {
  assert.equal(pickTopStory([S('a', ['ai'], 80), S('b', ['ai'], 70, 1, 's')], ['ai'], fits).a.c, 'b');
  assert.equal(pickTopStory([S('a', ['ai'], 100), S('b', ['ai'], 50, 1, 's')], ['ai'], fits).a.c, 'a');
  assert.equal(pickTopStory([], ['ai'], fits), null);
});
test('addTopicCoverage keeps the global top and adds thin topics, never more than twice the limit', () => {
  const r = ['w1', 'w2', 'w3', 'w4'].map((c) => ({ c, k: ['world'] })).concat(['s1', 's2', 's3'].map((c) => ({ c, k: ['startups'] })), [{ c: 'a1', k: ['ai'] }]);
  assert.deepEqual(addTopicCoverage(r, 3, 0).map((x) => x.c), ['w1', 'w2', 'w3']);
  assert.deepEqual(addTopicCoverage(r, 3, 2).map((x) => x.c), ['w1', 'w2', 'w3', 's1', 's2', 'a1']);
});
test('source logos: domain from the Worker, a name list, or the link; never from Google News or odd text', () => {
  assert.equal(sourceDomain({ lg: 'www.NPR.org' }), 'npr.org');
  assert.equal(sourceDomain({ s: 'Bloomberg Politics', u: 'https://news.google.com/rss/articles/x' }), 'bloomberg.com');
  assert.equal(sourceDomain({ s: 'DW' }), 'dw.com');
  assert.equal(sourceDomain({ s: 'Obscure Daily', u: 'https://news.google.com/x' }), '');
  assert.equal(sourceDomain({ s: 'X', lg: 'a.com/x"onerror=1' }), '');
  assert.match(sourceLogo({ s: '<b>Hi', lg: 'npr.org' }), /^<span class="lg" aria-hidden="true">&lt;<img src="https:\/\/www\.google\.com\/s2\/favicons\?domain=npr\.org/);
});
