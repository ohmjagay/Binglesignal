#!/usr/bin/env node
// BingleSignal site audit. Works offline from the files in public/. Run:  node scripts/site-audit.mjs
// It checks the things a senior reader (or their security team) notices in the first minute: broken links, missing page titles, legal pages,
// security headers, leaked secrets, unreadable colours, and any text that does not belong to a US-focused product.
// Exit code 1 when a BLOCKER is found, so it can also run in CI.
import { readdir, readFile, access } from 'node:fs/promises';
import { join } from 'node:path';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
const findings = [];
const add = (level, area, message) => findings.push({ level, area, message });
const read = (file) => readFile(join(PUBLIC, file), 'utf8');
const exists = (file) => access(join(PUBLIC, file)).then(() => true, () => false);

const files = await readdir(PUBLIC);
const pages = files.filter((f) => f.endsWith('.html'));
const ROUTES = new Set(['/', '/pricing', '/about', '/terms', '/refund', '/privacy', '/contact', '/copyright', '/trust', '/mfa']);
for (const file of pages) ROUTES.add(`/${file.replace(/\.html$/, '')}`);

// ---------- 1. links, titles, descriptions ----------
for (const file of pages) {
  const html = await read(file);
  const where = file;
  if (!/<html[^>]*\blang=/.test(html)) add('warn', where, 'no lang attribute on <html> (screen readers and search engines need it)');
  if (!/<title>[^<]{5,}<\/title>/.test(html)) add('blocker', where, 'missing or empty <title>');
  if (!/<meta name="description" content="[^"]{30,}"/.test(html) && !['404.html', 'offline.html'].includes(file)) add('warn', where, 'missing meta description');
  if (!/<meta name="viewport"/.test(html)) add('blocker', where, 'missing viewport meta tag (broken on phones)');
  if (!/<h1[ >]/.test(html) && file !== 'index.html') add('warn', where, 'no <h1>');
  if (!/<link rel="canonical"/.test(html) && !['404.html', 'offline.html'].includes(file)) add('info', where, 'no canonical link');
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    if (/^(https?:|mailto:|tel:|#|data:)/.test(href)) continue;
    const path = href.split('#')[0].split('?')[0];
    if (!path) continue;
    const ok = ROUTES.has(path) || (await exists(path.replace(/^\//, '')));
    if (!ok) add('blocker', where, `broken internal link: ${href}`);
  }
  for (const [, src] of html.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:js|css|png|jpg|svg|ico|webmanifest|json))"/g)) {
    if (!(await exists(src.replace(/^\//, '')))) add('blocker', where, `missing file: ${src}`);
  }
  if (/target="_blank"(?![^>]*rel="[^"]*noopener)/.test(html)) add('warn', where, 'link opens a new tab without rel="noopener"');
  if (/http:\/\/(?!localhost)/.test(html.replace(/xmlns="http:\/\/www\.w3\.org[^"]*"/g, ''))) add('warn', where, 'contains an insecure http:// reference');
}

// ---------- 2. sitemap ----------
const sitemap = await read('sitemap.xml');
const listed = [...sitemap.matchAll(/<loc>https:\/\/binglesignal\.com([^<]*)<\/loc>/g)].map((m) => m[1] || '/');
for (const path of listed) if (!ROUTES.has(path)) add('blocker', 'sitemap.xml', `lists a page that does not exist: ${path}`);
for (const file of pages) {
  const path = file === 'index.html' ? '/' : `/${file.replace(/\.html$/, '')}`;
  if (!listed.includes(path) && !['404.html', 'offline.html', 'mfa.html'].includes(file)) add('info', 'sitemap.xml', `page not in the sitemap: ${path}`);
}

// ---------- 3. security headers ----------
const headers = await read('_headers').catch(() => '');
for (const [name, re] of [['Content-Security-Policy', /Content-Security-Policy(-Report-Only)?:/i], ['Strict-Transport-Security', /Strict-Transport-Security:/i], ['X-Content-Type-Options', /X-Content-Type-Options:\s*nosniff/i], ['Referrer-Policy', /Referrer-Policy:/i], ['frame protection', /frame-ancestors|X-Frame-Options/i]]) {
  if (!re.test(headers)) add('blocker', '_headers', `missing ${name}`);
}
if (!/^\s*Content-Security-Policy:/im.test(headers) && /Content-Security-Policy-Report-Only:/i.test(headers)) add('warn', '_headers', 'the Content-Security-Policy is report-only, so it reports problems but blocks nothing: switch it to enforcing once the browser console shows no violations');
if (/script-src[^;]*'unsafe-inline'/.test(headers)) add('warn', '_headers', "script-src allows 'unsafe-inline' (inline scripts defeat the CSP)");
if (/razorpay/i.test(headers)) add('warn', '_headers', 'CSP still allows Razorpay hosts');

// ---------- 4. secrets ----------
for (const file of files.filter((f) => /\.(js|html|json)$/.test(f))) {
  const text = await read(file);
  if (/sk_live_|-----BEGIN (RSA |EC )?PRIVATE KEY/.test(text)) add('blocker', file, 'looks like a secret key is published in a public file');
  for (const [token] of text.matchAll(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g)) {   // a Supabase key is a JWT: the public one says role "anon", the secret one says "service_role"
    try { if (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).role === 'service_role') add('blocker', file, 'a Supabase service_role key is published in a public file'); } catch { /* not a JWT */ }
  }
}

// ---------- 5. contrast (WCAG AA: 4.5 for text) ----------
const css = await read('style.css');
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
const dark = vars(css.match(/:root\{([^}]*)\}/)?.[1] || '');
const light = { ...dark, ...vars(css.match(/\[data-theme="light"\]\{([^}]*)\}/)?.[1] || '') };
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const [theme, set] of [['dark', dark], ['light', light]]) {
  for (const fg of ['tx', 'mu', 'gd', 'gdt', 't1', 't2', 't3']) {
    for (const bg of ['bg', 's1', 's2']) {
      if (!set[fg] || !set[bg]) continue;
      const r = ratio(set[fg], set[bg]);
      if (r < 4.5) add(r < 3 ? 'blocker' : 'warn', 'style.css', `${theme} theme: text colour --${fg} on --${bg} is ${r.toFixed(2)}:1 (needs 4.5:1)`);
    }
  }
}

// ---------- 6. trust signals a senior reader looks for ----------
const config = await read('config.js');
const about = await read('about.html');
const terms = await read('terms.html');
const privacy = await read('privacy.html');
if (/about:\s*\{[^}]*name:\s*''/.test(config) || !/about:\s*\{/.test(config)) add('warn', 'config.js', 'the About page names no person or company: senior readers trust named people (fill BS.about)');
if (/governed by the laws of India/i.test(terms)) add('blocker', 'terms.html', 'Terms say they are governed by the laws of India, which contradicts a US-focused product: decide the governing law with a lawyer (see docs/US_LAUNCH.md)');
if (!/DeepSeek/i.test(privacy)) add('warn', 'privacy.html', 'the AI provider is not named in the Privacy Policy');
if (!/data-email|mailto:/.test(about)) add('warn', 'about.html', 'no contact email on the About page');
if (!/\bCCPA\b|California/i.test(privacy)) add('warn', 'privacy.html', 'no mention of US state privacy rights (CCPA/CPRA)');
if (!/postal address|mailing address|P\.O\. Box|Suite|Street/i.test(privacy + about + await read('contact.html'))) add('warn', 'legal', 'no postal address on the site. CAN-SPAM requires one in every commercial email (set the DELIVERY_PHYSICAL_ADDRESS secret) and buyers expect one on the Contact page');
if (!/Do Not Sell|do not sell|never sell|do not sell or share/i.test(privacy)) add('warn', 'privacy.html', 'no statement about selling or sharing personal data');
if (!(await exists('robots.txt'))) add('warn', 'robots.txt', 'missing');
if (!(await exists('.well-known/security.txt'))) add('info', 'security.txt', 'no security.txt: researchers have nowhere to report a vulnerability');

// ---------- report ----------
const order = { blocker: 0, warn: 1, info: 2 };
findings.sort((a, b) => order[a.level] - order[b.level] || a.area.localeCompare(b.area));
const count = (level) => findings.filter((f) => f.level === level).length;
console.log(`BingleSignal site audit: ${pages.length} pages checked`);
console.log(`  ${count('blocker')} blockers, ${count('warn')} warnings, ${count('info')} notes\n`);
for (const f of findings) console.log(`[${f.level.toUpperCase().padEnd(7)}] ${f.area}: ${f.message}`);
if (!findings.length) console.log('Nothing found.');
process.exit(count('blocker') ? 1 : 0);
