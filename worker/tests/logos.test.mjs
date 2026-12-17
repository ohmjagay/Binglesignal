import test from 'node:test';
import assert from 'node:assert/strict';
import { logoDomain, logoUrl, hostDomain, KNOWN_DOMAINS } from '../../public/logos.js';
import { avatar, initials } from '../../public/icons.js';

test('Well-known publishers resolve by name, whatever desk or section follows the name', () => {
  const cases = { 'Bloomberg Technology': 'bloomberg.com', 'Bloomberg Politics': 'bloomberg.com', 'BBC News': 'bbc.com', 'BBC Business': 'bbc.com', 'CNN': 'cnn.com', 'CNBC Technology': 'cnbc.com',
    'The Hill': 'thehill.com', 'USA Today': 'usatoday.com', 'WBAL-TV': 'wbaltv.com', 'Fox News': 'foxnews.com', 'The Wall Street Journal': 'wsj.com', 'WSJ': 'wsj.com', 'NPR': 'npr.org',
    'Financial Times': 'ft.com', 'FT': 'ft.com', 'AP': 'apnews.com', 'The Verge': 'theverge.com', 'TechCrunch': 'techcrunch.com', 'Reuters': 'reuters.com', 'Axios': 'axios.com',
    'Hacker News': 'news.ycombinator.com', 'The Economist': 'economist.com', 'STAT': 'statnews.com', 'Bloomberg Originals': 'bloomberg.com' };
  for (const [name, domain] of Object.entries(cases)) assert.equal(logoDomain(name), domain, name);
});

test('Short names do not match by accident ("Apple Insider" is not the AP, "Timeline" is not Time)', () => {
  assert.equal(logoDomain('Apple Insider'), '');
  assert.equal(logoDomain('Timeline Weekly'), '');
  assert.equal(logoDomain('Statistics Today'), '');
});

test('An unknown source falls back to the article link, but never to an aggregator or a video site', () => {
  assert.equal(logoDomain('Austin Business Journal', 'https://www.bizjournals.com/austin/news/x'), 'bizjournals.com');
  assert.equal(logoDomain('Local Paper', 'https://news.local-paper.co.uk/a'), 'local-paper.co.uk');
  assert.equal(logoDomain('Somebody', 'https://news.google.com/rss/articles/abc'), '');
  assert.equal(logoDomain('Somebody', 'https://www.youtube.com/watch?v=1'), '');
  assert.equal(logoDomain('Somebody', 'javascript:alert(1)'), '');
  assert.equal(logoDomain('Somebody', 'http://127.0.0.1/x'), '');
  assert.equal(logoDomain('A Small Channel', 'https://unknown-site.com/x', { video: true }), '', 'a YouTube channel never borrows the link host');
  assert.equal(logoDomain('CNN', '', { video: true }), 'cnn.com', 'but a channel with a known name gets its publisher logo');
  assert.equal(hostDomain('https://m.theguardian.com/x'), 'theguardian.com');
});

test('The logo address is built from the config, so you can switch to self-hosted logos in one line', () => {
  assert.equal(logoUrl('bbc.com'), 'https://www.google.com/s2/favicons?sz=64&domain=bbc.com');
  globalThis.BS = { logoBase: '/logos/{d}.png' };
  assert.equal(logoUrl('bbc.com'), '/logos/bbc.com.png');
  delete globalThis.BS;
  assert.ok(KNOWN_DOMAINS.includes('bloomberg.com') && KNOWN_DOMAINS.length > 80);
});

test('The badge shows the logo over the monogram, escapes everything, and has no logo for an unknown source', () => {
  const html = avatar('Bloomberg Technology', 'lg', { url: 'https://www.bloomberg.com/x' });
  assert.match(html, /class="av has-logo lg"/);
  assert.match(html, /<img src="https:\/\/www\.google\.com\/s2\/favicons\?sz=64&amp;domain=bloomberg\.com"/);
  assert.match(html, />BT<img/, 'the monogram letters sit underneath, ready if the logo fails');
  const unknown = avatar('Zz Quux <b>', '', { url: 'https://news.google.com/x' });
  assert.doesNotMatch(unknown, /<img/);
  assert.doesNotMatch(unknown, /<b>/);
  assert.equal(initials('Bloomberg Technology'), 'BT');
});
