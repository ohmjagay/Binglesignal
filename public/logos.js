// Real publisher icons for the source line.
// The Worker already tells us each story's website in `lg` (for example "npr.org"). The reader's browser loads the icon straight from Google's public favicon
// service, so it costs no Worker requests (the reason /api/logo was switched off). A blocked or failed load keeps the letter tile underneath.
// To keep readers' browsers away from third parties completely, make iconUrl() return '' and the page shows letter tiles only.
import { hostOf } from './textfmt.js';
const NAMES = { 'bloomberg politics': 'bloomberg.com', bloomberg: 'bloomberg.com', npr: 'npr.org', dw: 'dw.com', 'the new york times': 'nytimes.com', 'new york times': 'nytimes.com',
  'bbc news': 'bbc.com', bbc: 'bbc.com', 'bbc culture': 'bbc.com', 'al jazeera': 'aljazeera.com', techcrunch: 'techcrunch.com', wsj: 'wsj.com', 'the wall street journal': 'wsj.com',
  'cbs news': 'cbsnews.com', politico: 'politico.com', 'the hill': 'thehill.com', 'ap news': 'apnews.com', 'the guardian': 'theguardian.com', deadline: 'deadline.com',
  reuters: 'reuters.com', cnn: 'cnn.com', 'fox news': 'foxnews.com', 'nbc news': 'nbcnews.com', 'abc news': 'abcnews.go.com', axios: 'axios.com',
  'the washington post': 'washingtonpost.com', 'financial times': 'ft.com', cnbc: 'cnbc.com', 'the verge': 'theverge.com', wired: 'wired.com', forbes: 'forbes.com' };
const SITE = /^(?=.{4,80}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (d) => { d = String(d || '').toLowerCase().replace(/^www\./, ''); return SITE.test(d) && !/(^|\.)google\./.test(d) ? d : ''; };

export function sourceDomain(a) {
  return clean(a.lg) || NAMES[String(a.s || '').trim().toLowerCase()] || clean(hostOf(a.u || ''));
}
export const iconUrl = (domain) => `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
export function sourceLogo(a) {
  const d = sourceDomain(a), url = d ? iconUrl(d) : '', letter = esc(String(a.s || '?').trim().charAt(0).toUpperCase() || '?');
  return `<span class="lg" aria-hidden="true">${letter}${url ? `<img src="${url}" alt="" width="20" height="20" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb>` : ''}</span>`;
}
