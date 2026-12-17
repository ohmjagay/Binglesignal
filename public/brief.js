// Featured 15 Minutes: a finite, time-budgeted briefing. The server (worker/src/ranking.js) decides WHAT is in it and how long each item takes;
// this file only draws it. Everything dynamic is escaped, only https links are used, and no third-party script or font is loaded.
import { STATE_LIST, STATE_NAME, resolveCity, titleCase } from './geo.js';
import { icon, theme, avatar } from './icons.js';
import { slotsFieldsHTML, readSlots, downloadIcs, t12 } from './slots-ui.js';
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (value) => (/^https:\/\//i.test(String(value || '')) ? esc(value) : '#');
export const clock = (seconds) => { const s = Math.max(0, Math.round(Number(seconds) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const ROLES = [['ceo_founder', 'Founder or CEO'], ['engineer', 'Engineer'], ['product', 'Product'], ['investor', 'Investor'], ['cfo', 'Finance leader'],
  ['policy_gov', 'Policy or government'], ['legal', 'Legal'], ['healthcare', 'Healthcare'], ['marketing_brand', 'Marketing or brand'], ['consultant', 'Consultant'], ['other', 'Other']];
export const DECISION_LIST = [['compliance', 'Compliance & security'], ['vendors', 'Vendor choices'], ['fundraising', 'Fundraising'], ['hiring', 'Hiring'],
  ['roadmap', 'Product roadmap'], ['markets', 'Markets & portfolio'], ['policy', 'Policy & regulation']];
export const STATES = STATE_LIST;
const KINDS = { watchlist: ['On your watchlist', 'eye'], local: ['Near you', 'pin'], breaking: ['Breaking', 'bolt'], developing: ['Developing', 'trend'], official: ['Official source', 'shieldCheck'], top: ['Lead story', 'star'], context: ['Context', 'layers'] };

// ---------- pure drawing functions (unit-tested) ----------
export function setupHTML(profile = {}, { skippable = false } = {}) {
  const has = (list, id) => (Array.isArray(list) ? list : []).includes(id);
  const options = (list, current) => list.map(([id, label]) => `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const chip = (name, id, label, on, type = 'checkbox') => `<label class="chip pick"><input type="${type}" name="${name}" value="${esc(id)}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  return `<section class="card b15-setup" aria-labelledby="b15-sh"><div class="eyebrow">Featured 15 minutes · about 60 seconds</div>
<h1 class="serif" id="b15-sh">Tell us how you spend your 15 minutes</h1>
<p class="mu">Every answer changes what we pick and how we explain it. You can change any of it later.</p>
<div class="b15-grid">
<label class="b15-f"><span class="lab">Your role</span><small>Sets what “why it matters” means for you.</small><select id="b15-role">${options(ROLES, profile.role || 'ceo_founder')}</select></label>
<label class="b15-f"><span class="lab">Where you work</span><small>Connects news to your market, not just your topics.</small><input id="b15-sector" type="text" maxlength="80" value="${esc(profile.sector || profile.industry || '')}" placeholder="For example: B2B software, 20 people" autocomplete="organization"></label>
<label class="b15-f"><span class="lab">Your city</span><small>Optional. Local news and rules rank higher when they touch you. Spelling and capitals do not matter.</small><input id="b15-city" type="text" maxlength="60" value="${esc(profile.city || '')}" placeholder="For example: Austin (optional)" autocomplete="address-level2" autocapitalize="words" spellcheck="false"><span class="b15-hint" id="b15-cityhint" role="status" aria-live="polite"></span></label>
<label class="b15-f"><span class="lab">Your state</span><small>United States only for now.</small><select id="b15-state"><option value="">Choose a state</option>${options(STATES, profile.state || '')}</select></label>
</div>
<fieldset class="b15-f"><legend class="lab">Decisions you make</legend><small>Our strongest signal: we rank by what could change a decision.</small><div class="chips">${DECISION_LIST.map(([id, label]) => chip('decisions', id, label, has(profile.decisions, id))).join('')}</div></fieldset>
<fieldset class="b15-f"><legend class="lab">How deep</legend><div class="chips">${[['headlines', 'Headlines'], ['balanced', 'Balanced'], ['context', 'Context-heavy']].map(([id, label]) => chip('depth', id, label, (profile.depth || 'balanced') === id, 'radio')).join('')}</div></fieldset>
${slotsFieldsHTML(profile, { withZone: true })}
<p class="err" id="b15-err" role="alert" hidden></p>
<div class="b15-row"><button class="btn fill" id="b15-save" type="button">Build my brief</button>${skippable ? '<button class="btn" data-b15="later" type="button">Skip for now</button>' : ''}<small>Every skip and “not useful” tap teaches it. We never send your answers to an AI service.</small></div></section>`;
}


// ---------- the brief: pure HTML builders (no DOM), so they can be tested ----------
const SEG_R = 82, SEG_C = 2 * Math.PI * SEG_R;
const pctOf = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
const ageLabel = (minutes) => { const m = Math.max(1, Math.round(Number(minutes) || 0)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
const greeting = (hour = new Date().getHours()) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
const shortThread = (label) => String(label).replace(' & ', ' & ').replace('Capital & markets', 'Markets').replace('AI & technology', 'AI & tech').replace('Policy & world', 'Policy').replace('Cyber & trust', 'Cyber').replace('Health & science', 'Health');

// What is left to do, and how the time is spent. Skipped stories give their time back.
export function planOf(brief, st = {}) {
  const done = new Set(st.done || []), skipped = new Set(st.skipped || []);
  const total = brief.budget.total_seconds, reserve = brief.budget.reserved_seconds || 0;
  const live = brief.items.filter((i) => !skipped.has(i.c));
  const planned = reserve + live.reduce((a, i) => a + i.seconds, 0);
  const doneSeconds = live.filter((i) => done.has(i.c)).reduce((a, i) => a + i.seconds, 0) + (done.size ? reserve : 0);
  const pending = live.filter((i) => !done.has(i.c));
  return { total, reserve, live, planned, doneSeconds, left: Math.max(0, planned - doneSeconds), spare: Math.max(0, total - planned), pending, finished: brief.items.length > 0 && !pending.length };
}

export function ringHTML(brief, st = {}, animate = false) {
  const p = planOf(brief, st), done = new Set(st.done || []);
  let offset = 0;
  const arc = (seconds, cls, key, extra = '') => {
    const len = (seconds / p.total) * SEG_C, shown = Math.max(0.5, len - 3);
    const el = `<circle class="bx-seg ${cls}${key ? ` th-${key}` : ''}${animate ? ' anim' : ''}" cx="100" cy="100" r="${SEG_R}" stroke-dasharray="${shown.toFixed(2)} ${SEG_C.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"${extra}/>`;
    offset += len; return el;
  };
  const segs = [p.reserve ? arc(p.reserve, 'is-bluf', '') : '', ...p.live.map((i) => arc(i.seconds, `${done.has(i.c) ? 'is-done' : ''}${st.open === i.c ? ' is-open' : ''}`, theme(i.thread).key))].join('');
  const center = p.finished
    ? `<small>All clear</small><span class="bx-left ok">${icon('check', 34)}</span><small>${clock(p.spare)} to spare</small>`
    : `<small>${p.doneSeconds ? 'still to go' : 'your brief'}</small><span class="bx-left">${clock(p.left)}</span><small>of ${clock(p.total)}</small>`;
  const threads = [];
  for (const i of p.live) { const t = threads.find((x) => x.label === i.thread) || threads[threads.push({ label: i.thread, count: 0, seconds: 0 }) - 1]; t.count++; t.seconds += i.seconds; }
  const legend = threads.map((t) => { const th = theme(t.label); return `<li class="th-${th.key}">${icon(th.icon, 17)}<span>${esc(t.label)}</span><em>${t.count} · ${clock(t.seconds)}</em><i style="--w:${pctOf(t.seconds, p.planned)}%"></i></li>`; }).join('');
  const note = p.finished ? `You finished with <b>${clock(p.spare)}</b> of your ${clock(p.total)} left over.`
    : `${p.pending.length} ${p.pending.length === 1 ? 'story' : 'stories'} to go. Skip one and you get its time back.`;
  return `<section class="bx-card0 bx-ring" aria-label="Your time budget"><div class="bx-ringbox" role="img" aria-label="${clock(p.left)} left of ${clock(p.total)}"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="bx-track" cx="100" cy="100" r="${SEG_R}"/>${segs}</svg><div class="bx-ring-c">${center}</div></div><ul class="bx-legend">${legend}</ul><p class="bx-ringnote">${note}</p></section>`;
}

function itemHTML(item, st, startAt) {
  const th = theme(item.thread), kind = KINDS[item.kind] || KINDS.context;
  const isOpen = st.open === item.c, isDone = (st.done || []).includes(item.c);
  const id = esc(item.c), url = safeUrl(item.u), rx = (signal) => ((st.reacted || {})[item.c] || []).includes(signal);
  const outlets = (item.outlets || []).filter(Boolean);
  const conf = item.confidence === 'confirmed' ? `Confirmed by ${item.source_count} ${item.source_count === 1 ? 'outlet' : 'outlets'}`
    : item.confidence === 'reported' ? 'Reported by 2 outlets' : 'Single source: check the original';
  const stakes = item.stakes === 'high' ? 'High stakes for you' : item.stakes === 'medium' ? 'Worth a look' : 'Background';
  const tease = item.why_it_matters || item.summary || '';
  const summary = item.summary
    ? `<p class="bx-sum">${esc(item.summary)}</p>`
    : item.x ? `<p class="bx-sum">${esc(String(item.x).slice(0, 320))}</p>`
      : `<p class="bx-sum is-pending">${icon('spark', 16)}<span>The AI summary for this story is on its way. Open the original for the full piece.</span></p>`;
  return `<li class="bx-item th-${th.key}${isOpen ? ' is-open' : ''}${isDone ? ' is-done' : ''}" data-id="${id}" data-rank="${item.rank}">
<span class="bx-t" title="You reach this story ${clock(startAt)} into your brief">${icon('clock', 12)} ${clock(startAt)}</span><span class="bx-dot">${icon('check', 11)}</span>
<article class="bx-card">
<button type="button" class="bx-head2" data-b15="toggle" data-id="${id}" aria-expanded="${isOpen}">
<span class="bx-meta"><span class="src">${avatar(item.s, '', { url: item.u })}${esc(item.s)}</span><span class="kind k-${esc(item.kind)}">${icon(kind[1], 13)}${esc(kind[0])}</span>${item.is_new ? '<span class="new-dot">New</span>' : ''}<span class="sp"></span><span class="it" title="How old this is">${icon('clock', 13)}${ageLabel(item.age_min)}</span><span class="secs" title="Reading time">${icon('clock', 13)}${clock(item.seconds)}</span></span>
<span class="bx-h">${esc(item.headline)}</span>
</button>
${tease ? `<p class="bx-tease">${esc(tease)}</p>` : ''}
<div class="bx-body">${summary}
${item.why_it_matters ? `<div class="bx-block">${icon('target', 18)}<div><b>Why it matters to you</b><span>${esc(item.why_it_matters)}</span></div></div>` : ''}
${item.do_next ? `<div class="bx-block">${icon('eye', 18)}<div><b>Watch for</b><span>${esc(item.do_next)}</span></div></div>` : ''}
<div class="bx-facts"><span>${icon(th.icon, 15)}${esc(item.thread)}</span><span title="How much is at stake for you"><span class="stk" data-l="${esc(item.stakes || 'low')}"><i></i><i></i><i></i></span>${stakes}</span><span>${icon(item.confidence === 'single' ? 'info' : 'shieldCheck', 15)}${conf}</span>${outlets.length > 1 ? `<span>${icon('layers', 15)}${esc(outlets.slice(0, 3).join(', '))}${item.source_count > 3 ? ` +${item.source_count - 3}` : ''}</span>` : ''}</div>
${item.why_ranked_here ? `<p class="bx-note">Why it is here: ${esc(item.why_ranked_here)}</p>` : ''}
<div class="bx-acts">
<button type="button" class="bx-btn main" data-b15="done" data-id="${id}">${icon('check', 17)}Done</button>
<button type="button" class="bx-btn" data-b15="skip" data-id="${id}" title="Skip this story and get its reading time back">${icon('skip', 17)}Skip, get ${clock(item.seconds)} back</button>
<span class="sp"></span>
<button type="button" class="bx-btn ic1 bx-up${rx('like') ? ' on' : ''}" data-b15="like" data-id="${id}" title="Useful: show me more like this" aria-label="Useful"${rx('like') ? ' disabled' : ''}>${icon('thumbUp', 18)}</button>
<button type="button" class="bx-btn ic1 bx-down${rx('less') ? ' on' : ''}" data-b15="less" data-id="${id}" title="Not useful: show me less like this" aria-label="Not useful"${rx('less') ? ' disabled' : ''}>${icon('thumbDown', 18)}</button>
<button type="button" class="bx-btn ic1${rx('save') ? ' on' : ''}" data-b15="save" data-id="${id}" title="Save for the Read tab" aria-label="${rx('save') ? 'Saved' : 'Save for Read'}"${rx('save') ? ' disabled' : ''}>${icon('bookmark', 18)}</button>
<a class="bx-btn" data-b15="open" data-id="${id}" href="${url}" target="_blank" rel="noopener noreferrer">${icon('external', 16)}Original: ${esc(item.s)}</a>
</div></div>
</article></li>`;
}

function focusHTML(brief, st) {
  const item = brief.items.find((i) => i.c === st.focus);
  if (!item) return '';
  const p = planOf(brief, st), th = theme(item.thread), kind = KINDS[item.kind] || KINDS.context, id = esc(item.c);
  const total = brief.items.length - (st.skipped || []).length, doneCount = (st.done || []).length;
  return `<div class="bx-focus th-${th.key}" role="dialog" aria-modal="true" aria-label="Focus mode"><div class="bx-ftop"><button type="button" class="bx-btn ic1" data-b15="fclose" aria-label="Leave focus mode" title="Leave focus mode (Esc)">${icon('x', 18)}</button><div class="bx-fbar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}"><i style="width:${pctOf(doneCount, total)}%"></i></div><small>${doneCount + 1} of ${total} · ${clock(p.left)} left</small></div>
<div class="bx-fmain"><article class="bx-fcard"><span class="bx-meta"><span class="src">${avatar(item.s, 'lg', { url: item.u })}${esc(item.s)}</span><span class="kind k-${esc(item.kind)}">${icon(kind[1], 13)}${esc(kind[0])}</span><span class="sp"></span><span class="secs">${icon('clock', 13)}${clock(item.seconds)}</span></span>
<h2 class="bx-h">${esc(item.headline)}</h2>
${item.summary ? `<p class="bx-sum">${esc(item.summary)}</p>` : item.x ? `<p class="bx-sum">${esc(String(item.x).slice(0, 320))}</p>` : `<p class="bx-sum is-pending">${icon('spark', 16)}<span>The AI summary for this story is on its way. Open the original for the full piece.</span></p>`}
${item.why_it_matters ? `<div class="bx-block">${icon('target', 18)}<div><b>Why it matters to you</b><span>${esc(item.why_it_matters)}</span></div></div>` : ''}
${item.do_next ? `<div class="bx-block">${icon('eye', 18)}<div><b>Watch for</b><span>${esc(item.do_next)}</span></div></div>` : ''}
<p class="bx-hint">${'ontouchstart' in globalThis ? 'Swipe right for Done, left to Skip.' : `<span class="kbd">Enter</span> Done · <span class="kbd">S</span> Skip · <span class="kbd">O</span> Original · <span class="kbd">Esc</span> Leave`}</p></article></div>
<div class="bx-fbot"><button type="button" class="bx-btn" data-b15="skip" data-id="${id}">${icon('skip', 17)}Skip</button><button type="button" class="bx-btn main" data-b15="done" data-id="${id}">${icon('check', 17)}Done, next</button><a class="bx-btn" data-b15="open" data-id="${id}" href="${safeUrl(item.u)}" target="_blank" rel="noopener noreferrer">${icon('external', 16)}Original</a></div></div>`;
}

const slotName = (n) => (n === 'morning' ? 'Morning' : n === 'evening' ? 'Evening' : 'Live');
export const countdownText = (atIso, now = Date.now()) => { const ms = Date.parse(atIso) - now; if (!(ms > 0)) return 'It is ready now.'; const m = Math.ceil(ms / 60000), h = Math.floor(m / 60); return `Ready in ${h ? `${h}h ` : ''}${m % 60}m.`; };
const slotNote = (slot) => (slot && slot.name !== 'now' ? ` · ${slotName(slot.name)} brief, ready ${t12(slot.time)}${slot.state === 'upcoming' ? ' (preview)' : ''}` : '');

// "Morning 7:00 AM | Evening 6:00 PM | Live now": which brief you are reading, when the next one is ready, and a calendar reminder for both.
export function slotBarHTML(st = {}) {
  const list = (st.slots || []).filter((x) => x.on);
  if (!list.length) return '';
  const active = st.slot?.name || 'now';
  const chip = (x) => `<button type="button" class="fchip slot${x.state === 'upcoming' ? ' soon' : ''}" data-b15="slot" data-slot="${x.name}" aria-pressed="${active === x.name}">${icon(x.name === 'morning' ? 'sun' : 'moon', 15)}${slotName(x.name)} <em>${t12(x.time)}</em>${x.state === 'upcoming' ? '<small>soon</small>' : ''}</button>`;
  return `<div class="bx-slots" role="group" aria-label="Your daily briefs">${list.map(chip).join('')}<button type="button" class="fchip slot" data-b15="slot" data-slot="now" aria-pressed="${active === 'now'}">${icon('refresh', 15)}Live now</button><span class="sp"></span><button type="button" class="link" data-b15="ics" title="Add your brief times to your calendar">${icon('bell', 15)} Add to calendar</button><button type="button" class="link" data-b15="tune">${icon('sliders', 15)} Edit times</button></div>`;
}

// Shown when the brief you picked has not been built yet (for example the evening brief at 3 PM).
export function pendingHTML(st = {}, opts = {}) {
  const slot = st.slot || { name: 'evening', time: '18:00' }, when = t12(slot.time), name = opts.name ? `${esc(opts.name)}, your ` : 'Your ';
  return `<section class="bx" aria-label="Featured brief"><header class="bx-head"><div><div class="bx-date">${icon(slot.name === 'morning' ? 'sun' : 'moon', 17)}${esc(opts.dateLabel || '')}${slotNote({ ...slot, state: '' })}</div>
<h1 class="bx-title serif">${name}<span>${slotName(slot.name).toLowerCase()} brief</span> is on its way</h1>
<p class="bx-sub">It is built for exactly ${when}${st.tz ? ` (${esc(st.tz)})` : ''} and does not change after that. ${countdownText(slot.at)}</p></div></header>${slotBarHTML(st)}
<section class="bx-card0 bx-pending"><span class="big">${icon('clock', 30)}</span><h2 class="serif">${when}</h2><p class="bx-note">${countdownText(slot.at)} Open this page then, or add the time to your calendar.</p>
<div class="bx-acts"><button type="button" class="bx-btn main" data-b15="preview" data-slot="${esc(slot.name)}">${icon('play', 17)}Preview with today’s news so far</button><button type="button" class="bx-btn" data-b15="slot" data-slot="now">${icon('refresh', 17)}Live brief now</button></div></section></section>`;
}

export function briefHTML(brief, state = {}, opts = {}) {
  const st = { done: [], skipped: [], group: false, filters: {}, ...state };
  if (st.open === undefined) st.open = brief.items[0]?.c || null;   // by default the lead story is open
  const { name = '', dateLabel = '', setupDone = true, canListen = false } = opts;
  const p = planOf(brief, st), mins = brief.minutes;
  const filters = st.filters || {}, picked = new Set(filters.threads || []);
  const filtering = !!(picked.size || filters.confirmed || filters.watch);
  const visible = brief.items.filter((i) => !(st.skipped || []).includes(i.c));
  let running = p.reserve;
  const startOf = new Map(visible.map((i) => { const at = running; running += i.seconds; return [i.c, at]; }));
  const li = (i) => itemHTML(i, st, startOf.get(i.c) || 0);
  let list;
  if (st.group) {
    const groups = [];
    for (const i of visible) { const g = groups.find((x) => x.label === i.thread) || groups[groups.push({ label: i.thread, items: [] }) - 1]; g.items.push(i); }
    list = groups.map((g) => { const th = theme(g.label); return `<li class="bx-thread b15-thread th-${th.key}">${icon(th.icon, 16)}${esc(g.label)}<em>${g.items.length} · ${clock(g.items.reduce((a, i) => a + i.seconds, 0))}</em></li>${g.items.map(li).join('')}`; }).join('');
  } else list = visible.map(li).join('');
  const bluf = (brief.bottom_line || []).map((b) => { const th = theme(b.thread); return `<li class="th-${th.key}">${icon(th.icon, 18)}<div><strong>${esc(b.text)}</strong>${b.why ? `<small>${esc(b.why)}</small>` : ''}</div></li>`; }).join('');
  const avail = (brief.available_threads || brief.threads || []).filter((t) => t.label);
  const chips = avail.length > 1 ? `<button type="button" class="fchip" data-b15="thread" data-th="" aria-pressed="${!picked.size}">All</button>${avail.map((t) => { const th = theme(t.label); return `<button type="button" class="fchip th-${th.key}" data-b15="thread" data-th="${esc(t.label)}" aria-pressed="${picked.has(t.label)}">${icon(th.icon, 15)}${esc(shortThread(t.label))}${t.count ? ` <em>${t.count}</em>` : ''}</button>`; }).join('')}` : '';
  const cut = brief.cut || {}, left = [
    cut.duplicates ? `${cut.duplicates} repeats of stories you already have` : '', cut.low_trust ? `${cut.low_trust} from sources we trust less` : '',
    cut.blocked ? `${cut.blocked} on topics you blocked` : '', cut.off_interest ? `${cut.off_interest} outside your interests` : '', cut.stale ? `${cut.stale} too old for this time of day` : '',
    cut.filtered ? `${cut.filtered} hidden by your filters` : '', cut.no_time ? `${cut.no_time} good stories that did not fit your ${mins} minutes` : '',
  ].filter(Boolean);
  const later = (brief.later || []).slice(0, 5);
  const end = p.finished
    ? `<section class="bx-card0 bx-end" aria-live="polite"><span class="big">${icon('check', 32)}</span><h2 class="serif">You’re done. ${clock(p.spare)} to spare.</h2><p class="bx-note">${st.done.length} read, ${(st.skipped || []).length} skipped, out of the ${clock(p.total)} you set aside. A fresh brief is built every time you open this page.</p><ul class="bx-sumlist">${brief.items.map((i) => `<li class="${(st.done || []).includes(i.c) ? 'done' : 'skipped'}">${icon((st.done || []).includes(i.c) ? 'check' : 'skip', 14)}${esc(i.headline)}</li>`).join('')}</ul></section>`
    : '';
  const empty = !brief.items.length ? `<section class="bx-card0 bx-empty"><p>${filtering ? 'Nothing matches those filters right now.' : 'We would rather show you nothing than filler: nothing cleared your bar for this brief yet. New stories are added every few hours.'}</p>${filtering ? '<button type="button" class="bx-btn" data-b15="clear">Clear filters</button>' : ''}</section>` : '';
  const setupLine = setupDone ? '' : '<p class="bx-note">This brief is general. <button class="link" data-b15="tune">Tell us your role</button> and it will be ranked for you.</p>';
  const toast = st.toast ? `<div class="toast" role="status">${esc(st.toast.text)}${st.toast.undo ? '<button type="button" data-b15="undo">Undo</button>' : ''}${st.toast.slot ? `<button type="button" data-b15="slot" data-slot="${esc(st.toast.slot)}">Open</button>` : ''}</div>` : '';
  return `<section class="bx" aria-label="Featured brief">
<header class="bx-head"><div><div class="bx-date">${icon(new Date().getHours() < 18 ? 'sun' : 'moon', 17)}${esc(dateLabel)}${brief.mode_label ? ` · ${esc(brief.mode_label)}` : ''}${slotNote(st.slot)}</div>
<h1 class="bx-title serif">${name ? `${esc(name)}, your <span>${mins} minutes</span>` : `Your <span>${mins} minutes</span>`}</h1>
<p class="bx-sub">${brief.items.length ? `${brief.items.length} ${brief.items.length === 1 ? 'story' : 'stories'} picked from ${(cut.candidates || 0).toLocaleString('en-US')} read. Summaries are AI-assisted: always use the link to read the original.` : 'Your brief is empty for now.'}</p>${setupLine}</div>
<div class="bx-controls"><div class="seg" role="group" aria-label="Brief length">${[5, 15, 30].map((m) => `<button type="button" data-b15="minutes" data-m="${m}" aria-pressed="${m === mins}">${icon('clock', 15)}${m} min</button>`).join('')}</div>
${brief.items.length && !p.finished ? `<button type="button" class="bx-go" data-b15="focus">${icon('play', 17)}Start brief</button>` : ''}${canListen && brief.items.length ? `<button type="button" class="bx-ghost" data-b15="listen" aria-pressed="${!!st.speaking}">${icon(st.speaking ? 'pause' : 'headphones', 17)}${st.speaking ? 'Stop' : 'Listen'}</button>` : ''}</div></header>
${slotBarHTML(st)}
<div class="bx-mini"><b>${clock(p.left)}</b><small>left of ${clock(p.total)}</small><div class="bar" role="progressbar" aria-label="Brief progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctOf(p.doneSeconds, p.planned)}"><i style="width:${pctOf(p.doneSeconds, p.planned)}%"></i></div></div>
<div class="bx-grid"><div class="bx-main${st.busy ? ' bx-busy' : ''}">
${bluf ? `<section class="bx-card0 bx-bluf"><h2>${icon('bolt', 18)}If you only have 60 seconds</h2><ol>${bluf}</ol></section>` : ''}
${(chips || filtering || avail.length) ? `<div class="bx-filters" role="group" aria-label="Filter your brief">${chips}<span class="sp"></span><button type="button" class="fchip" data-b15="confirmed" aria-pressed="${!!filters.confirmed}" title="Only stories confirmed by several outlets or an official source">${icon('shieldCheck', 15)}Confirmed only</button><button type="button" class="fchip" data-b15="watch" aria-pressed="${!!filters.watch}" title="Only stories that mention something on your watchlist">${icon('eye', 15)}My watchlist</button></div>` : ''}
${empty}<ol class="bx-run">${list}</ol>${end}
${later.length ? `<details class="bx-card0 bx-left-out"><summary>${icon('layers', 17)}Also worth knowing<span class="bx-note"> · ${later.length} that did not fit</span></summary><ul>${later.map((l) => `<li><b>${esc(l.headline)}</b>${esc(l.reason)}</li>`).join('')}</ul></details>` : ''}
</div>
<aside class="bx-rail">${ringHTML(brief, st, !!st.animate)}
<section class="bx-card0 bx-tune"><h3>${icon('sliders', 17)}Tune this brief</h3><div class="seg" role="group" aria-label="Order"><button type="button" data-b15="order" data-g="0" aria-pressed="${!st.group}">${icon('list', 15)}Priority</button><button type="button" data-b15="order" data-g="1" aria-pressed="${!!st.group}">${icon('layers', 15)}Theme</button></div><p class="bx-note">Ranked from your role, decisions, watchlist and every like, skip and save. <button class="link" data-b15="tune">Edit my profile</button></p><p class="bx-note"><button class="link" data-b15="keys">${icon('keyboard', 15)} Keyboard shortcuts</button></p><div class="bx-keys${st.keys ? ' show' : ''}"><span><span class="kbd">J</span><span class="kbd">K</span> next / previous</span><span><span class="kbd">D</span> done</span><span><span class="kbd">S</span> skip</span><span><span class="kbd">O</span> original</span><span><span class="kbd">F</span> focus mode</span></div></section>
<details class="bx-card0 bx-left-out"><summary>${icon('layers', 17)}What we left out</summary><ul>${left.length ? left.map((x) => `<li>${esc(x)}</li>`).join('') : '<li>Nothing was held back for this brief.</li>'}</ul></details>
</aside></div>${st.focus ? focusHTML(brief, st) : ''}${toast}</section>`;
}

async function call(path, init = {}) {
  const token = await window.BSAuth?.token();
  if (!token) throw new Error('Your sign-in expired. Please sign in again.');
  const response = await fetch(path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}
const storeKey = (minutes) => `bs.brief.${new Date().toISOString().slice(0, 10)}.${minutes}`;
const load = (key) => { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && Array.isArray(v.done) ? v : { done: [], skipped: [] }; } catch { return { done: [], skipped: [] }; } };
const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: progress simply is not remembered */ } };

// What the server accepts for a time of day: HH:MM in 15-minute steps. The database hands it back as HH:MM:SS.
export const cleanTime = (value) => { const m = String(value || '').match(/^(\d{1,2}):(\d{2})/); if (!m || +m[1] > 23) return '07:00'; return `${String(+m[1]).padStart(2, '0')}:${['00', '15', '30', '45'][Math.min(3, Math.round(+m[2] / 15))] || '00'}`.replace(/^(\d\d):(00)$/, '$1:$2'); };
const strings = (list, max, len, rx) => (Array.isArray(list) ? list : []).filter((v) => typeof v === 'string' && v.length <= len && (!rx || rx.test(v))).slice(0, max);
const friendly = (message) => (/invalid briefing profile|invalid/i.test(message) ? 'We could not save these settings. Please check each answer and try again.' : message);

// ---------- usage counters: which features are used. Batched, best effort, never blocks anything ----------
const usageQueue = new Map();
const track = (feature, action) => { const key = `${feature}|${action}`; usageQueue.set(key, (usageQueue.get(key) || 0) + 1); };
let usageSending = false;
async function flushUsage() {
  if (!usageQueue.size || usageSending) return;
  const events = [...usageQueue].slice(0, 10).map(([key, n]) => { const [feature, action] = key.split('|'); return { feature, action, n }; });
  for (const e of events) usageQueue.delete(`${e.feature}|${e.action}`);
  usageSending = true;
  try { await call('/api/usage', { method: 'POST', keepalive: true, body: JSON.stringify({ events }) }); } catch { /* counters are best effort */ } finally { usageSending = false; }
}
let hooks = null;   // document-level listeners of the page that is on screen (only one Featured page lives at a time)

export async function renderBrief(root, { name = '' } = {}) {
  let accepted = '';   // a city the reader chose to keep exactly as typed
  let slotMode = 'auto', manualMinutes = false, previewing = false, slotsInfo = [], slotNow = { name: 'now' }, tz = '', slotTimer = null;
  let minutes = 15, group = false, tuning = false, skipSetup = false, brief = null, profile = null, open = null, focus = null;
  let keys = false, speaking = false, busy = false, animate = true, toast = null, toastTimer = null, allThreads = [];
  const filters = { threads: new Set(), confirmed: false, watch: false };
  const reacted = {}, history = [];
  const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const live = typeof Element !== 'undefined' && root instanceof Element;
  const canListen = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  const memKey = () => storeKey(minutes) + (slotNow?.name && slotNow.name !== 'now' ? `.${slotNow.name}` : '');
  const mem = () => load(memKey());
  const filterQuery = () => [filters.threads.size ? `threads=${encodeURIComponent([...filters.threads].join('|'))}` : '', filters.confirmed ? 'confirmed=1' : '', filters.watch ? 'watch=1' : ''].filter(Boolean).join('&');
  const pendingItems = () => { const m = mem(); return brief.brief.items.filter((i) => !m.done.includes(i.c) && !m.skipped.includes(i.c)); };

  const draw = () => {
    if (tuning || (!brief.setup_complete && !skipSetup)) { root.innerHTML = setupHTML(profile || {}, { skippable: !tuning }); return; }
    if (!brief.brief) { root.innerHTML = pendingHTML({ slot: slotNow, slots: slotsInfo, tz }, { name, dateLabel }) + (toast ? `<div class="toast" role="status">${esc(toast.text)}</div>` : ''); return; }
    const m = mem();
    const was = live && typeof document !== 'undefined' && root.contains(document.activeElement) ? { act: document.activeElement.dataset?.b15, id: document.activeElement.dataset?.id, th: document.activeElement.dataset?.th } : null;
    const view = { ...brief.brief, available_threads: allThreads.length ? allThreads : brief.brief.available_threads };
    root.innerHTML = briefHTML(view, { done: m.done, skipped: m.skipped, open, group, focus, keys, speaking, busy, animate, toast, reacted, slots: slotsInfo, slot: slotNow, tz,
      filters: { threads: [...filters.threads], confirmed: filters.confirmed, watch: filters.watch } }, { name, dateLabel, setupDone: brief.setup_complete, canListen });
    animate = false;
    if (live) {
      document.body.classList.toggle('bx-lock', !!focus);
      if (was?.act) root.querySelector(`[data-b15="${was.act}"]${was.id ? `[data-id="${CSS.escape(was.id)}"]` : ''}${was.th !== undefined && was.act === 'thread' ? `[data-th="${CSS.escape(was.th)}"]` : ''}`)?.focus?.({ preventScroll: true });
    }
  };
  const scrollToOpen = () => { if (!live) return; const el = root.querySelector('.bx-item.is-open'); el?.scrollIntoView?.({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  const showToast = (text, undo = false) => {
    toast = { text, undo };
    if (!live) return;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast = null; root.querySelector('.toast')?.remove(); }, 6500);
  };
  // While the page is open, announce the next brief the moment it is ready.
  const armSlotTimer = () => {
    clearTimeout(slotTimer);
    if (!live) return;
    const next = slotsInfo.filter((x) => x.on && x.state === 'upcoming').map((x) => ({ ...x, ms: Date.parse(x.at) - Date.now() })).filter((x) => x.ms > 0 && x.ms < 2 ** 31 - 1).sort((a, b) => a.ms - b.ms)[0];
    if (!next) return;
    slotTimer = setTimeout(() => { toast = { text: `Your ${next.name} brief is ready.`, slot: next.name }; if (brief && !tuning) draw(); }, next.ms + 400);
  };
  const fetchBrief = async ({ first = false } = {}) => {
    if (first || !brief) root.innerHTML = '<section class="bx"><div class="bx-skel" aria-busy="true" aria-label="Building your brief"><div></div><div></div><div></div></div></section>';
    else { busy = true; draw(); }
    const q = filterQuery();
    const params = [manualMinutes ? `minutes=${minutes}` : '', `slot=${slotMode}`, previewing ? 'preview=1' : '', q].filter(Boolean).join('&');
    const [b, p] = await Promise.all([call(`/api/brief?${params}`), profile && !first ? Promise.resolve({ profile }) : call('/api/profile')]);
    slotsInfo = b.slots || []; slotNow = b.slot || { name: 'now' }; tz = b.timezone || tz;
    brief = { brief: b.brief || null, setup_complete: b.setup_complete }; profile = p.profile;
    if (b.brief) { minutes = b.brief.minutes; if (!allThreads.length || !q) allThreads = b.brief.available_threads || []; open = b.brief.items[0]?.c || null; }
    focus = null; busy = false; animate = true;
    draw(); armSlotTimer();
    if (first) track('brief', 'open');
  };
  const finishIfDone = async () => {
    const m = mem(), items = brief.brief.items;
    if (items.length && items.every((i) => m.done.includes(i.c) || m.skipped.includes(i.c)) && !m.reported) {
      m.reported = true; save(memKey(), m);
      const used = items.filter((i) => m.done.includes(i.c)).reduce((a, i) => a + i.seconds, 0) + (brief.brief.budget.reserved_seconds || 0);
      call('/api/brief/event', { method: 'POST', body: JSON.stringify({ event_name: 'brief_completed', minutes_used: used / 60, items_done: m.done.length }) }).catch(() => {});
      track('brief', 'brief_completed'); flushUsage();
    }
  };
  const feedback = (id, signal) => call('/api/feedback', { method: 'POST', body: JSON.stringify({ story_id: id, signal }) }).catch(() => {});
  const mark = async (act, id) => {
    const m = mem();
    if (!id || m.done.includes(id) || m.skipped.includes(id)) return;
    (act === 'done' ? m.done : m.skipped).push(id); save(memKey(), m);
    history.push({ act, id });
    const item = brief.brief.items.find((i) => i.c === id), next = pendingItems()[0];
    open = next?.c || null; if (focus) focus = next?.c || null;
    showToast(act === 'done' ? 'Marked done.' : `Skipped. You got ${clock(item?.seconds || 0)} back.`, true);
    feedback(id, act === 'done' ? 'dwell' : 'skip'); track('brief', act === 'done' ? 'item_done' : 'item_skipped');
    draw(); scrollToOpen(); await finishIfDone();
  };
  const undo = () => {
    const last = history.pop(); if (!last) return;
    const m = mem(); m.done = m.done.filter((x) => x !== last.id); m.skipped = m.skipped.filter((x) => x !== last.id); save(memKey(), m);
    open = last.id; if (focus) focus = last.id; toast = null; track('brief', 'item_undone'); draw(); scrollToOpen();
  };
  const react = (el, id, signal, fb, label) => {
    (reacted[id] ||= []).push(signal); feedback(id, fb); track('brief', { like: 'like', less: 'not_useful', save: 'save' }[signal]);
    el.disabled = true; el.classList?.add('on'); el.setAttribute?.('aria-label', label);
  };
  const startFocus = () => { const next = pendingItems()[0]; if (!next) return; focus = next.c; track('brief', 'focus_started'); draw(); };
  const listen = () => {
    if (!canListen) return;
    if (speaking) { speechSynthesis.cancel(); speaking = false; draw(); return; }
    const b = brief.brief, lines = [`Your ${b.minutes} minute brief.`];
    if (b.bottom_line?.length) { lines.push('The bottom line.'); for (const x of b.bottom_line) lines.push(`${x.text}.`); }
    for (const i of pendingItems()) lines.push(`${i.headline}.`, i.summary || '', i.why_it_matters ? `Why it matters to you: ${i.why_it_matters}` : '');
    speechSynthesis.cancel();
    const parts = lines.filter(Boolean);
    parts.forEach((text, n) => {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 1.02;
      if (n === parts.length - 1) u.onend = () => { speaking = false; if (root.isConnected) draw(); };
      speechSynthesis.speak(u);
    });
    speaking = true; track('brief', 'listen_started'); draw();
  };
  // Checks the city against the chosen state, fixes small mistakes, and explains anything it cannot fix. Returns { block, city }.
  const checkCity = (forSave) => {
    const input = root.querySelector('#b15-city'), stateEl = root.querySelector('#b15-state'), hint = root.querySelector('#b15-cityhint');
    if (!input || !stateEl || !hint) return { block: false, city: '' };
    const show = (html) => { hint.innerHTML = html; };
    const buttons = (list) => list.map((x) => `<button class="link" type="button" data-b15="city-use" data-city="${esc(x.city)}" data-state="${esc(x.state)}">${esc(x.city)}, ${esc(x.state)}</button>`).join(' · ');
    const r = resolveCity(input.value, stateEl.value);
    if (r.status === 'empty') { show(''); return { block: false, city: '' }; }
    if (r.status === 'exact' || r.status === 'fixed') {
      input.value = r.city; if (r.state && r.state !== stateEl.value) stateEl.value = r.state;
      show(r.status === 'fixed' ? `Using <b>${esc(r.city)}, ${esc(r.state)}</b> (you typed “${esc(r.typed)}”). <button class="link" type="button" data-b15="city-clear">Not your city? Leave it empty</button>` : `${esc(r.city)}, ${esc(r.state)} ✓`);
      return { block: false, city: r.city };
    }
    const typed = titleCase(r.typed || input.value);
    if (accepted === `${typed}|${stateEl.value}`) { show(`Using “${esc(typed)}” as typed.`); return { block: false, city: typed }; }
    if (r.status === 'other_state') show(`${esc(r.city)} is in ${esc(STATE_NAME[r.state])}, not ${esc(STATE_NAME[r.chosen] || 'the state you chose')}. <button class="link" type="button" data-b15="city-use" data-city="${esc(r.city)}" data-state="${esc(r.state)}">Use ${esc(r.city)}, ${esc(r.state)}</button> · <button class="link" type="button" data-b15="city-keep">Keep “${esc(typed)}” in ${esc(STATE_NAME[r.chosen] || 'this state')}</button> · <button class="link" type="button" data-b15="city-clear">Leave city empty</button>`);
    else if (r.status === 'ambiguous') show(`Which one? ${buttons(r.suggestions)} · <button class="link" type="button" data-b15="city-clear">Leave city empty</button>`);
    else show(`We could not find “${esc(typed)}”${stateEl.value ? ` in ${esc(STATE_NAME[stateEl.value])}` : ''}. Check the spelling${r.suggestions?.length ? `. Did you mean ${buttons(r.suggestions)}?` : '.'} <button class="link" type="button" data-b15="city-keep">Use it anyway</button> · <button class="link" type="button" data-b15="city-clear">Leave city empty</button>`);
    return { block: forSave, city: '' };
  };
  const syncChips = () => root.querySelectorAll('label.chip.pick').forEach((label) => { const box = label.querySelector('input'); label.classList.toggle('on', !!box?.checked); });
  root.addEventListener?.('change', (event) => {
    const id = event.target?.id;
    if (id === 'b15-city' || id === 'b15-state') checkCity(false);
    else syncChips();
  });
  root.onclick = async (event) => {
    const el = event.target.closest('[data-b15]'); if (!el) return;
    const act = el.dataset.b15, id = el.dataset.id;
    if (act === 'open') { feedback(id, 'open'); track('brief', 'original_opened'); return; }
    event.preventDefault?.();
    try {
      if (act === 'toggle') { open = open === id ? null : id; draw(); if (open) scrollToOpen(); }
      else if (act === 'done' || act === 'skip') await mark(act, id);
      else if (act === 'undo') undo();
      else if (act === 'save') react(el, id, 'save', 'save', 'Saved');
      else if (act === 'like') react(el, id, 'like', 'like', 'Marked useful');
      else if (act === 'less') react(el, id, 'less', 'less_like', 'Marked not useful');
      else if (act === 'slot') { slotMode = el.dataset.slot; previewing = false; manualMinutes = false; toast = null; await fetchBrief(); }
      else if (act === 'preview') { slotMode = el.dataset.slot; previewing = true; manualMinutes = false; await fetchBrief(); }
      else if (act === 'ics') downloadIcs(Object.fromEntries(slotsInfo.map((x) => [x.name, { on: x.on, time: x.time, minutes: x.minutes }])), tz || 'America/New_York');
      else if (act === 'minutes') { minutes = Number(el.dataset.m); manualMinutes = true; track('brief', 'length_changed'); await fetchBrief(); }
      else if (act === 'thread') { const th = el.dataset.th; if (!th) filters.threads.clear(); else if (filters.threads.has(th)) filters.threads.delete(th); else filters.threads.add(th); track('brief', 'filter_used'); await fetchBrief(); }
      else if (act === 'confirmed') { filters.confirmed = !filters.confirmed; track('brief', 'filter_used'); await fetchBrief(); }
      else if (act === 'watch') { filters.watch = !filters.watch; track('brief', 'filter_used'); await fetchBrief(); }
      else if (act === 'clear') { filters.threads.clear(); filters.confirmed = false; filters.watch = false; await fetchBrief(); }
      else if (act === 'focus') startFocus();
      else if (act === 'fclose') { focus = null; draw(); }
      else if (act === 'listen') listen();
      else if (act === 'keys') { keys = !keys; draw(); }
      else if (act === 'order') { group = el.dataset.g === '1'; draw(); }
      else if (act === 'tune') { tuning = true; draw(); }
      else if (act === 'later') { skipSetup = true; draw(); }
      else if (act === 'city-use') { root.querySelector('#b15-city').value = el.dataset.city; root.querySelector('#b15-state').value = el.dataset.state; checkCity(false); }
      else if (act === 'city-keep') { const st = root.querySelector('#b15-state').value; accepted = `${titleCase(root.querySelector('#b15-city').value)}|${st}`; checkCity(false); }
      else if (act === 'city-clear') { root.querySelector('#b15-city').value = ''; checkCity(false); }
    } catch (error) {
      busy = false; if (brief && !tuning) draw();
      root.insertAdjacentHTML?.('afterbegin', `<p class="err" role="alert">${esc(error.message)}</p>`);
    }
  };
  // Swipe in focus mode: right = Done, left = Skip.
  let sx = 0, sy = 0;
  root.addEventListener?.('touchstart', (e) => { const t = e.touches?.[0]; if (t) { sx = t.clientX; sy = t.clientY; } }, { passive: true });
  root.addEventListener?.('touchend', (e) => {
    if (!focus) return;
    const t = e.changedTouches?.[0]; if (!t) return;
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 1.6) mark(dx > 0 ? 'done' : 'skip', focus);
  }, { passive: true });
  root.addEventListener?.('click', async (event) => {
    if (event.target.id !== 'b15-save') return;
    const $ = (sel) => root.querySelector(sel), err = $('#b15-err');
    err.hidden = true;
    let state = $('#b15-state').value, city = '';
    const cityResult = checkCity(true);
    if (cityResult.block) return;
    city = cityResult.city; state = $('#b15-state').value || state;
    if (!state) { err.textContent = 'Please choose your state so local news can rank for you.'; err.hidden = false; return; }
    const decisions = [...root.querySelectorAll('input[name="decisions"]:checked')].map((x) => x.value);
    const slotData = readSlots(root);
    const cadence = slotData.cadence;
    const depth = root.querySelector('input[name="depth"]:checked')?.value || 'balanced';
    if (!cadence.length) { err.textContent = 'Switch on at least one daily brief.'; err.hidden = false; return; }
    event.target.disabled = true;
    try {
      const current = (await call('/api/profile')).profile;
      const sector = $('#b15-sector').value.trim();
      await call('/api/profile', { method: 'PUT', body: JSON.stringify({
        role: $('#b15-role').value, industry: (sector || current.industry || '').slice(0, 80), region: 'US', timezone: slotData.timezone || current.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York',
        delivery_time: slotData.delivery_time, delivery_channel: ['app', 'email', 'telegram'].includes(current.delivery_channel) ? current.delivery_channel : 'app', brief_length: slotData.brief_length,
        interests: strings(current.interests, 20, 40, /^[a-z0-9_-]+$/), blocked_topics: strings(current.blocked_topics, 30, 80), muted_sources: strings(current.muted_sources, 50, 120),
        city, state, sector: sector.slice(0, 80), decisions, depth, cadence, brief_slots: slotData.brief_slots, never_show: strings(current.never_show, 30, 40, /^[a-z0-9_-]+$/),
      }) });
      tuning = false; await fetchBrief();
    } catch (error) { err.textContent = friendly(error.message); err.hidden = false; event.target.disabled = false; }
  });
  if (live) {
    hooks?.dispose();
    const original = (id) => { const item = brief?.brief.items.find((i) => i.c === id); if (item && /^https:\/\//i.test(item.u)) { window.open(item.u, '_blank', 'noopener'); feedback(id, 'open'); track('brief', 'original_opened'); } };
    const move = (step) => {
      const m = mem(), list = brief.brief.items.filter((i) => !m.skipped.includes(i.c));
      const at = list.findIndex((i) => i.c === open), next = list[Math.max(0, Math.min(list.length - 1, at < 0 ? 0 : at + step))];
      if (next) { open = next.c; draw(); scrollToOpen(); }
    };
    const onKey = (e) => {
      if (!root.isConnected || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !brief || tuning) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target?.isContentEditable) return;
      const key = e.key.toLowerCase(), onButton = !!e.target?.closest?.('button,a');
      if (focus) {
        if (key === 'escape') { focus = null; draw(); }
        else if ((key === 'enter' && !onButton) || key === 'arrowright' || key === 'd') { e.preventDefault(); mark('done', focus); }
        else if (key === 's' || key === 'arrowleft') { e.preventDefault(); mark('skip', focus); }
        else if (key === 'o') original(focus);
        return;
      }
      if (key === 'j' || key === 'arrowdown') { e.preventDefault(); move(1); }
      else if (key === 'k' || key === 'arrowup') { e.preventDefault(); move(-1); }
      else if (key === 'd' && open) mark('done', open);
      else if (key === 's' && open) mark('skip', open);
      else if (key === 'o' && open) original(open);
      else if (key === 'f') startFocus();
      else if (key === '?') { keys = !keys; draw(); }
    };
    const onVisibility = () => { if (document.hidden) flushUsage(); };
    const onHide = () => { flushUsage(); if (canListen) speechSynthesis.cancel(); };
    const timer = setInterval(() => { if (!root.isConnected) hooks?.dispose(); else flushUsage(); }, 15000);
    hooks = { dispose() {
      document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVisibility); removeEventListener('pagehide', onHide);
      clearInterval(timer); clearTimeout(toastTimer); clearTimeout(slotTimer); document.body.classList.remove('bx-lock'); if (canListen) speechSynthesis.cancel(); flushUsage(); hooks = null;
    } };
    document.addEventListener('keydown', onKey); document.addEventListener('visibilitychange', onVisibility); addEventListener('pagehide', onHide);
  }
  try { await fetchBrief({ first: true }); } catch (error) { root.innerHTML = `<div class="card end" role="alert">${esc(error.message)}</div>`; }
}
