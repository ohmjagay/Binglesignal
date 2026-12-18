// Landing page extras: icons for the static sections, the edition name in the masthead, and the price taken from the site config.
// (The autoplay product tour that replaced the old example brief lives in tour.js.)
// Everything here is decoration over real content: the page works without it.
import { icon } from './icons.js';

document.querySelectorAll('[data-ic]').forEach((el) => { el.innerHTML = icon(el.dataset.ic, Number(el.dataset.size) || 22); });
// The masthead names the edition by the reader's own clock, the same three parts of the day the morning and evening briefs use.
const edition = document.getElementById('np-ed');
if (edition) { const h = new Date().getHours(); edition.textContent = `The ${h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening'} Edition`; }
const price = window.BS?.price?.usd;
if (price) document.querySelectorAll('[data-price]').forEach((el) => { el.textContent = String(price); });
// The call-to-action buttons reuse the ones home.js builds for the hero (sign in / start free / open my brief).
const cta = document.getElementById('cta'), copy = document.getElementById('lp-cta');
if (cta && copy) { const sync = () => { copy.innerHTML = cta.innerHTML.replace(/<span class="mu">.*?<\/span>/, ''); }; sync(); new MutationObserver(sync).observe(cta, { childList: true }); copy.addEventListener('click', (e) => { const b = e.target.closest('button,a'); if (b?.tagName === 'BUTTON') cta.querySelector(`[data-start]${b.id ? `,#${b.id}` : ''}`)?.click(); }); }
