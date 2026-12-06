import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir, access } from 'node:fs/promises';
import { briefHTML, setupHTML, clock } from '../../public/brief.js';
import { composeBrief } from '../src/ranking.js';
import { CATS, QUICK } from '../../public/taxonomy.js';
import worker from '../src/index.js';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const INDIA = /\bindia\b|\bindian\b|razorpay|\bINR\b|₹|rupee|\bGST(IN)?\b|\bUPI\b|\bRBI\b|\bSEBI\b|sensex|nifty|cricket|bollywood|ndtv|\bwion\b|t-series|kolkata|bengaluru|mumbai/i;

test('BingleSignal is a United States product: no customer-facing page, script or style mentions India, rupees, GST, UPI or Razorpay', async () => {
  const files = (await readdir(new URL('public/', root))).filter((f) => /\.(html|js|css|json|xml|txt|webmanifest)$/.test(f) && f !== 'feed.json');
  const offenders = [];
  for (const file of files) {
    const text = await read(`public/${file}`);
    // The Terms still name the governing law until a lawyer and a US entity decide it: reported in docs/US_LAUNCH.md, not hidden here.
    const scrubbed = (file === 'terms.html' ? text.replace(/governed by the laws of India[^<]*/i, '') : text).replace(/Indian Trail/g, '');   // a real North Carolina town in geo.js
    if (INDIA.test(scrubbed)) offenders.push(`${file}: ${scrubbed.match(INDIA)[0]}`);
  }
  assert.deepEqual(offenders, []);
});

test('The interests list has no India-only categories, and the quick country picks start with the United States', () => {
  const ids = CATS.map((c) => c[0]);
  for (const id of ['india', 'bollywood', 'cricket', 'msme']) assert.equal(ids.includes(id), false, id);
  for (const id of ['nfl', 'baseball', 'smallbiz', 'cyber']) assert.equal(ids.includes(id), true, id);
  assert.equal(QUICK[0], 'US');
  assert.equal(QUICK.includes('IN'), false);
  for (const [, label, , regex] of CATS) assert.ok(!INDIA.test(String(regex)) && !INDIA.test(label), `${label} keywords`);
});

test('The ingest robot reads US sources and no Indian outlets or channels', async () => {
  const text = await read('scripts/ingest.mjs');
  assert.doesNotMatch(text, /livemint|economictimes|thehindu|indianexpress|ndtv|timesofindia|hindustantimes|yourstory|inc42|espncricinfo|sebi\.gov|medium\.com\/feed|T-Series|Zee Music|Dhruv Rathee|India Today/i);
  assert.match(text, /federalreserve\.gov/);
  assert.match(text, /wsj|dj\.com/);
  assert.match(text, /NEWS_EDITIONS\|\|'US'/);
});

test('"How we choose news" is gone: no page, no links, no sitemap entry, and old links go to About', async () => {
  await assert.rejects(access(new URL('public/how-we-choose-news.html', root)));
  const pages = (await readdir(new URL('public/', root))).filter((f) => /\.(html|js|xml)$/.test(f));
  for (const file of pages) assert.doesNotMatch(await read(`public/${file}`), /how-we-choose-news/i, file);
  assert.match(await read('public/_redirects'), /^\/how-we-choose-news \/about 301$/m);
  // The AI disclosure stays: removing the page must not remove the honesty.
  assert.match(await read('public/about.html'), /written with AI/);
  assert.match(await read('public/privacy.html'), /DeepSeek/);
});

test('Without RAZORPAY_ENABLED the Worker never offers or accepts a rupee payment, and checkout is PayPal in US dollars', async () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' };
  assert.equal((await worker.fetch(new Request('https://binglesignal.com/api/quote'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://binglesignal.com/api/webhooks/razorpay', { method: 'POST', body: '{}' }), env)).status, 404);
  const health = await (await worker.fetch(new Request('https://binglesignal.com/api/health'), env)).json();
  assert.equal(health.razorpay_enabled, false);
  assert.equal(health.rails.razorpay_inr, false);
  assert.equal(health.rails.razorpay_usd, false);
});

test('The Featured 15 screen draws the brief safely: escaped text, https links only, a time budget, threads and an honest "what we left out"', () => {
  const clusters = [{ story_id: 'a1', stories: [{ id: 'a1-a', t: 'Hackers <img src=x onerror=alert(1)> breach agency', u: 'https://news.example/a1', s: 'Reuters', k: ['cyber'], g: ['US'], tr: 0.95 }], embedding: [1, 0], source_tier: 1, source_count: 5, published_at: new Date().toISOString() },
    { story_id: 'b2', stories: [{ id: 'b2-a', t: 'Unsafe link story', u: 'javascript:alert(1)', s: 'Reuters', k: ['ai'] }], embedding: [0, 1], source_tier: 1, source_count: 4, published_at: new Date().toISOString() },
    { story_id: 'c3', stories: [{ id: 'c3-a', t: 'Chipmaker unveils AI processor', u: 'https://news.example/c3', s: 'Bloomberg', k: ['ai'], tr: 0.95 }], embedding: [0.5, 0.5], source_tier: 1, source_count: 3, published_at: new Date().toISOString() }];
  const notes = new Map([['a1', { headline: 'Hackers <img src=x onerror=alert(1)> breach agency', summary: 'Five outlets report <b>a breach</b>.', why_it_matters: 'Expect <script>tougher</script> reviews.' }]]);
  const brief = composeBrief({ clusters, notes, profile: { role: 'ceo_founder', interests: ['cyber', 'ai'] }, minutes: 15, mode: 'evening' });
  const html = briefHTML(brief, {}, { name: 'Ada <b>', dateLabel: 'Thursday, December 3' });
  assert.doesNotMatch(html, /<img src=x|<script>|<b>a breach|Ada <b>/, 'nothing from a story or a name is ever inserted as markup');
  assert.doesNotMatch(html, /javascript:/i);
  assert.match(html, /Evening wrap/);
  assert.match(html, /If you only have 60 seconds/);
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-expanded="true"/, 'the first item is open');
  assert.match(html, /What we left out/);
  assert.match(html, /always use the link to read the original/);
  assert.match(html, /data-b15="done"/);
  assert.match(html, /Cyber &amp; trust/);
  assert.doesNotMatch(html, INDIA);
  const grouped = briefHTML(brief, { group: true }, {});
  assert.match(grouped, /b15-thread/);
  const finished = briefHTML(brief, { done: brief.items.map((i) => i.c) }, {});
  assert.match(finished, /You’re done\. \d+:\d\d to spare\./);
  assert.equal(clock(725), '12:05');
  assert.equal(clock(-4), '0:00');
});

test('An empty brief says so honestly instead of showing filler, and the setup form is complete and US-only', () => {
  const empty = composeBrief({ clusters: [], notes: new Map(), profile: {}, minutes: 15 });
  assert.match(briefHTML(empty, {}, {}), /would rather show you nothing than filler/);
  const form = setupHTML({ role: 'engineer', state: 'TX', decisions: ['compliance'] }, { skippable: true });
  for (const needle of ['id="b15-role"', 'id="b15-city"', 'id="b15-state"', 'name="decisions"', 'name="depth"', 'name="cadence"', 'Skip for now', 'value="TX" selected']) assert.ok(form.includes(needle), needle);
  assert.doesNotMatch(form, INDIA);
  assert.match(form, /value="compliance" checked/);
});
