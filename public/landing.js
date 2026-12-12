// Landing page extras: the interactive example brief (5 / 15 / 30 minutes), icons for the static sections, and the price taken from the site config.
// Everything here is decoration over real content: the page works without it.
import { icon, theme } from './icons.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
// Illustration only: sample stories, written for this page. Seconds are reading times.
const SAMPLE = {
  5: [['ai', 'A chipmaker wins approval for a landmark acquisition', 62], ['pol', 'A coalition government comes into view after weeks of talks', 55], ['mkt', 'Central bank officials signal a pause on rate cuts', 48]],
  15: [['cyber', 'Wallet developers rewrite security playbooks after an AI-assisted audit', 64], ['ai', 'A chipmaker wins approval for a landmark acquisition', 62], ['mkt', 'Central bank officials signal a pause on rate cuts', 48], ['pol', 'A coalition government comes into view after weeks of talks', 55],
    ['sci', 'Hospitals pilot AI notetaking to cut after-hours charting', 51], ['mkt', 'A startup raises a large round to automate bank compliance', 41], ['ai', 'A regulator opens an inquiry into AI hiring tools', 58], ['pol', 'New export rules reach software and cloud services', 52]],
  30: [['cyber', 'Wallet developers rewrite security playbooks after an AI-assisted audit', 64], ['ai', 'A chipmaker wins approval for a landmark acquisition', 62], ['mkt', 'Central bank officials signal a pause on rate cuts', 48], ['pol', 'A coalition government comes into view after weeks of talks', 55],
    ['sci', 'Hospitals pilot AI notetaking to cut after-hours charting', 51], ['mkt', 'A startup raises a large round to automate bank compliance', 41], ['ai', 'A regulator opens an inquiry into AI hiring tools', 58], ['pol', 'New export rules reach software and cloud services', 52],
    ['top', 'A major retailer reshapes its supply chain around nearshoring', 49], ['ai', 'Open-source model closes the gap on a leading lab', 57], ['mkt', 'Private credit funds face their first real stress test', 63], ['sci', 'A late-stage trial reports results for a new therapy', 46]],
};
const R = 82, C = 2 * Math.PI * R;

function drawExample(minutes) {
  const items = SAMPLE[minutes], total = minutes * 60, reserve = minutes >= 10 ? 45 : 20, used = reserve + items.reduce((a, i) => a + i[2], 0);
  let off = 0;
  const arc = (sec, cls, key) => { const len = (sec / total) * C, el = `<circle class="bx-seg ${cls}${key ? ` th-${key}` : ''}" cx="100" cy="100" r="${R}" stroke-dasharray="${Math.max(0.5, len - 3).toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; return el; };
  const segs = arc(reserve, 'is-bluf', '') + items.map((i) => arc(i[2], 'is-done', theme(i[0]).key)).join('');
  const ring = document.getElementById('lp-ring'), list = document.getElementById('lp-list');
  if (ring) ring.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="bx-track" cx="100" cy="100" r="${R}"/>${segs}</svg><div class="lp-ring-c"><small>${minutes} min brief</small><b>${clock(used)}</b><small>of ${clock(total)}</small></div>`;
  let at = reserve;
  if (list) list.innerHTML = items.slice(0, 4).map(([key, text, sec]) => { const th = theme(key), start = at; at += sec; return `<li class="th-${th.key}">${icon(th.icon, 18)}<span>${text}</span><time>${clock(start)}</time></li>`; }).join('')
    + (items.length > 4 ? `<li class="th-top" style="opacity:.75">${icon('more', 18)}<span>and ${items.length - 4} more, each with a time and a reason</span><time></time></li>` : '');
  document.querySelectorAll('[data-lp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lp === String(minutes))));
}

document.querySelectorAll('[data-ic]').forEach((el) => { el.innerHTML = icon(el.dataset.ic, Number(el.dataset.size) || 22); });
document.querySelectorAll('[data-lp]').forEach((b) => b.addEventListener('click', () => drawExample(Number(b.dataset.lp))));
drawExample(15);
const price = window.BS?.price?.usd;
if (price) document.querySelectorAll('[data-price]').forEach((el) => { el.textContent = String(price); });
// The call-to-action buttons reuse the ones home.js builds for the hero (sign in / start free / open my brief).
const cta = document.getElementById('cta'), copy = document.getElementById('lp-cta');
if (cta && copy) { const sync = () => { copy.innerHTML = cta.innerHTML.replace(/<span class="mu">.*?<\/span>/, ''); }; sync(); new MutationObserver(sync).observe(cta, { childList: true }); copy.addEventListener('click', (e) => { const b = e.target.closest('button,a'); if (b?.tagName === 'BUTTON') cta.querySelector(`[data-start]${b.id ? `,#${b.id}` : ''}`)?.click(); }); }
