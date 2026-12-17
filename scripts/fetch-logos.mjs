// Download every publisher logo once, so the site serves them itself (nothing is requested from Google while people browse).
//   node scripts/fetch-logos.mjs
// then commit public/logos/ and change the line in public/config.js to:  logoBase:'/logos/{d}.png',
// Run it again any time to add logos for new sources. It never overwrites a logo you replaced by hand.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { KNOWN_DOMAINS } from '../public/logos.js';

const extra = process.argv.slice(2);                       // node scripts/fetch-logos.mjs example.com another.org
const domains = [...new Set([...KNOWN_DOMAINS, ...extra])];
await mkdir(new URL('../public/logos/', import.meta.url), { recursive: true });
let saved = 0, skipped = 0, failed = [];
for (const domain of domains) {
  const file = new URL(`../public/logos/${domain}.png`, import.meta.url);
  try { await access(file); skipped++; continue; } catch { /* not there yet */ }
  try {
    const res = await fetch(`https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(domain)}`);
    const type = res.headers.get('content-type') || '';
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!res.ok || !type.startsWith('image/') || bytes.length < 300) throw new Error(`${res.status} ${type} ${bytes.length}b`);
    await writeFile(file, bytes); saved++;
  } catch (error) { failed.push(`${domain} (${error.message})`); }
}
console.log(`logos saved: ${saved}, already there: ${skipped}, failed: ${failed.length}`);
if (failed.length) console.log('no logo for: ' + failed.join(', '));
