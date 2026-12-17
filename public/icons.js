// BingleSignal icons, topic themes and source badges. Everything is drawn inline (SVG and CSS): zero network requests, works offline, follows the light and dark theme.
import { CATS } from './taxonomy.js';
import { logoDomain, logoUrl } from './logos.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 24x24 stroke icons. Keep them simple: a stroke, rounded ends, no fills (so they inherit the text colour).
const P = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 1.9"/>',
  check: '<path d="M5 12.5l4.6 4.6L19 7.6"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.4l2.7 2.7 5-5.4"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  skip: '<path d="M5.5 6.5l8 5.5-8 5.5z"/><path d="M18 6v12"/>',
  bookmark: '<path d="M7 4.5h10v15.5l-5-3.6L7 20z"/>',
  external: '<path d="M13.5 4.5h6v6"/><path d="M19.5 4.5l-8 8"/><path d="M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4"/>',
  thumbUp: '<path d="M8 10.5V19H5a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1z"/><path d="M8 10.5l3.1-5.6a1.5 1.5 0 0 1 2.8.9L13.4 9h4.4a2 2 0 0 1 2 2.4l-1.1 5.6a2 2 0 0 1-2 1.6H8"/>',
  thumbDown: '<g transform="rotate(180 12 12)"><path d="M8 10.5V19H5a1 1 0 0 1-1-1v-6.5a1 1 0 0 1 1-1z"/><path d="M8 10.5l3.1-5.6a1.5 1.5 0 0 1 2.8.9L13.4 9h4.4a2 2 0 0 1 2 2.4l-1.1 5.6a2 2 0 0 1-2 1.6H8"/></g>',
  bolt: '<path d="M13 3.5L5.5 13.5H11l-1 7 7.5-10H12.2z"/>',
  trend: '<path d="M4 16.5l5-5 3.5 3.5L20 7.5"/><path d="M15 7.5h5v5"/>',
  bars: '<path d="M4.5 19.5h15"/><path d="M7 16v-4.5M12 16V7M17 16v-6.5"/>',
  shield: '<path d="M12 3.5l7 2.8v5.3c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6.3z"/>',
  shieldCheck: '<path d="M12 3.5l7 2.8v5.3c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6.3z"/><path d="M9 12l2.2 2.2L15.2 10"/>',
  landmark: '<path d="M3.5 9L12 4.5 20.5 9"/><path d="M5.5 10.5v7M9.8 10.5v7M14.2 10.5v7M18.5 10.5v7"/><path d="M3.5 19.5h17"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.6 2.6 3.6 5.5 3.6 8.5s-1 5.9-3.6 8.5c-2.6-2.6-3.6-5.5-3.6-8.5s1-5.9 3.6-8.5z"/>',
  pulse: '<path d="M3.5 12.5H8l2-5 3.5 9 2-4H20.5"/>',
  briefcase: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17"/>',
  pin: '<path d="M12 20.5s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z"/><circle cx="12" cy="9.5" r="2.3"/>',
  eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  spark: '<path d="M12 3.5l1.8 4.9 4.9 1.8-4.9 1.8L12 16.9l-1.8-4.9-4.9-1.8 4.9-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  star: '<path d="M12 3.7l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  layers: '<path d="M12 4l8.5 4.3L12 12.6 3.5 8.3z"/><path d="M3.5 12.3L12 16.6l8.5-4.3M3.5 16.3L12 20.6l8.5-4.3"/>',
  list: '<path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  chevronDown: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
  chevronRight: '<path d="M9.5 6.5l5.5 5.5-5.5 5.5"/>',
  chevronLeft: '<path d="M14.5 6.5L9 12l5.5 5.5"/>',
  arrowRight: '<path d="M5 12h14M13.5 6.5L19 12l-5.5 5.5"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.5" y="14" width="4" height="6" rx="1.5"/><rect x="16.5" y="14" width="4" height="6" rx="1.5"/>',
  share: '<circle cx="6" cy="12" r="2.3"/><circle cx="18" cy="6" r="2.3"/><circle cx="18" cy="18" r="2.3"/><path d="M8 11l8-4M8 13l8 4"/>',
  undo: '<path d="M9 6L4.5 10.5 9 15"/><path d="M5 10.5h8.5a5 5 0 0 1 0 10H10"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".6"/>',
  building: '<path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h7A1.5 1.5 0 0 1 15 5.5V20M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5V20M3 20h18"/><path d="M8.5 8h3M8.5 12h3M8.5 16h3"/>',
  newspaper: '<path d="M5 5h11v14H6.5A1.5 1.5 0 0 1 5 17.5z"/><path d="M16 9h3v8.5a1.5 1.5 0 0 1-3 0M8 9h5M8 13h5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  bell: '<path d="M6 17h12l-1.5-2V10.5a4.5 4.5 0 0 0-9 0V15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  refresh: '<path d="M19.5 8A8 8 0 0 0 5 9"/><path d="M4.5 16A8 8 0 0 0 19 15"/><path d="M19.5 3.5V8H15M4.5 20.5V16H9"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.8a3 3 0 0 1 0 5.4M17.5 14a5.2 5.2 0 0 1 3 4.7"/>',
  sprout: '<path d="M12 20v-7.5"/><path d="M12 12.5c0-3.6-2.6-5.8-6.5-5.8 0 3.6 2.6 5.8 6.5 5.8zM12 14c0-3 2.2-5 5.8-5 0 3-2.2 5-5.8 5z"/>',
  scale: '<path d="M12 4.5v15M7.5 19.5h9M5 8h14"/><path d="M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z"/>',
  sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"/>',
  moon: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
  flame: '<path d="M12 3.5c.6 3.2 4.5 4.8 4.5 9a4.5 4.5 0 0 1-9 0c0-1.8.8-3 1.8-4 .2 1.1.7 1.8 1.5 2.2C10.6 8 10.7 5.8 12 3.5z"/>',
  more: '<path d="M5.5 12h.01M12 12h.01M18.5 12h.01"/>',
  expand: '<path d="M4.5 9.5v-5h5M19.5 9.5v-5h-5M4.5 14.5v5h5M19.5 14.5v5h-5"/>',
  volume: '<path d="M4 10v4h3.5l4.5 3.5v-11L7.5 10z"/><path d="M16 9.2a4.5 4.5 0 0 1 0 5.6M18.6 6.6a8.2 8.2 0 0 1 0 10.8"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A9 9 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.7M6.3 8.3C3.9 10 2.5 12 2.5 12S6 18 12 18c1.3 0 2.5-.3 3.6-.7"/><path d="M10 10.2a2.8 2.8 0 0 0 3.8 3.8"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
};

export function icon(name, size = 18, cls = '') {
  const d = P[name];
  if (!d) return '';
  return `<svg class="ic${cls ? ` ${esc(cls)}` : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
}
export const ICON_NAMES = Object.keys(P);

// ---------- topic themes: a colour and an icon per kind of story (the colours live in brief.css / ui.css as .th-<key>) ----------
export const THEMES = {
  ai: { name: 'AI & technology', icon: 'chip' },
  mkt: { name: 'Capital & markets', icon: 'bars' },
  pol: { name: 'Policy & world', icon: 'landmark' },
  cyber: { name: 'Cyber & trust', icon: 'shield' },
  sci: { name: 'Health & science', icon: 'pulse' },
  top: { name: 'Top stories', icon: 'spark' },
  ind: { name: 'Industries', icon: 'building' },
  life: { name: 'Lifestyle', icon: 'sprout' },
  ent: { name: 'Entertainment', icon: 'play' },
  spt: { name: 'Sports', icon: 'flame' },
};
// The six Featured-brief threads (worker/src/ranking.js) map straight onto themes.
const THREAD_KEY = { 'AI & technology': 'ai', 'Capital & markets': 'mkt', 'Policy & world': 'pol', 'Cyber & trust': 'cyber', 'Health & science': 'sci', 'Top stories': 'top' };
// Reader categories follow the same grouping as the Featured threads, so a story looks the same on every page.
const CAT_KEY = {};
for (const id of ['cyber', 'privacy']) CAT_KEY[id] = 'cyber';
for (const id of ['ai', 'tech', 'gadgets', 'semis', 'cloud', 'robotics', 'space', 'b2bc']) CAT_KEY[id] = 'ai';
for (const id of ['markets', 'fintech', 'crypto', 'business', 'startups', 'funding', 'jobs', 'smallbiz', 'ecom']) CAT_KEY[id] = 'mkt';
for (const id of ['policy', 'law', 'world', 'local', 'climate', 'energy', 'edu', 'defense']) CAT_KEY[id] = 'pol';
for (const id of ['health', 'science', 'pharma', 'fitness']) CAT_KEY[id] = 'sci';
CAT_KEY.trending = 'top';
const GROUP_KEY = { biz: 'mkt', pol: 'pol', sci: 'sci', ind: 'ind', life: 'life', ent: 'ent', spt: 'spt' };
const GROUP_OF = Object.fromEntries((CATS || []).map(([id, , group]) => [id, group]));

// themeKey(x): x is a thread label ("AI & technology"), one category id ("ai") or a list of category ids.
export function themeKey(x) {
  if (typeof x === 'string') return THREAD_KEY[x] || CAT_KEY[x] || GROUP_KEY[GROUP_OF[x]] || 'top';
  for (const id of Array.isArray(x) ? x : []) { const key = CAT_KEY[id] || GROUP_KEY[GROUP_OF[id]]; if (key) return key; }
  return 'top';
}
export const theme = (x) => { const key = themeKey(x); return { key, ...THEMES[key] }; };

// ---------- source badges: a monogram on a colour taken from the publisher's name (no logo requests, no third party) ----------
export const hueOf = (name) => { let h = 7; for (const ch of String(name || '?').toLowerCase().split(/[\s·|:–-]+/)[0]) h = (h * 33 + ch.charCodeAt(0)) % 360; return h; };
export const initials = (name) => {
  const words = String(name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] || '?') + (words[1]?.[0] || words[0]?.[1] || '')).toUpperCase();
};
// A source badge: the publisher's real logo when we can find it, with the coloured monogram underneath as the fallback.
// opts: { url } the article link (used when the name is not one we know), { video: true } for a YouTube channel, { domain } to force one.
export const avatar = (name, cls = '', opts = {}) => {
  const domain = opts.domain || logoDomain(name, opts.url, opts);
  const img = domain ? `<img src="${esc(logoUrl(domain))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false">` : '';
  return `<span class="av${domain ? ' has-logo' : ''}${cls ? ` ${esc(cls)}` : ''}" style="--h:${hueOf(name)}" aria-hidden="true">${esc(initials(name))}${img}</span>`;
};
// A logo that fails to load (blocked, offline, no favicon) is removed so the monogram shows. Error events do not bubble, so listen in the capture phase.
if (typeof document !== 'undefined') document.addEventListener('error', (e) => { const t = e.target; if (t?.tagName === 'IMG' && t.closest?.('.av')) t.remove(); }, true);
