// Featured 15 Minutes: a finite, time-budgeted briefing. The server (worker/src/ranking.js) decides WHAT is in it and how long each item takes;
// this file only draws it. Everything dynamic is escaped, only https links are used, and no third-party script or font is loaded.
import { STATE_LIST, STATE_NAME, resolveCity, titleCase } from './geo.js';
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (value) => (/^https:\/\//i.test(String(value || '')) ? esc(value) : '#');
export const clock = (seconds) => { const s = Math.max(0, Math.round(Number(seconds) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const ROLES = [['ceo_founder', 'Founder or CEO'], ['engineer', 'Engineer'], ['product', 'Product'], ['investor', 'Investor'], ['cfo', 'Finance leader'],
  ['policy_gov', 'Policy or government'], ['legal', 'Legal'], ['healthcare', 'Healthcare'], ['marketing_brand', 'Marketing or brand'], ['consultant', 'Consultant'], ['other', 'Other']];
export const DECISION_LIST = [['compliance', 'Compliance & security'], ['vendors', 'Vendor choices'], ['fundraising', 'Fundraising'], ['hiring', 'Hiring'],
  ['roadmap', 'Product roadmap'], ['markets', 'Markets & portfolio'], ['policy', 'Policy & regulation']];
export const STATES = STATE_LIST;
const KINDS = { watchlist: 'On your watchlist', local: 'Near you', breaking: 'Breaking', official: 'Official source', top: 'Lead story', context: 'Context' };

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
<fieldset class="b15-f"><legend class="lab">When</legend><small>Morning stresses what changed overnight. Evening stresses the day.</small><div class="chips">${[['morning', 'Morning pulse'], ['evening', 'Evening wrap']].map(([id, label]) => chip('cadence', id, label, has(profile.cadence || ['morning', 'evening'], id))).join('')}</div></fieldset>
<p class="err" id="b15-err" role="alert" hidden></p>
<div class="b15-row"><button class="btn fill" id="b15-save" type="button">Build my brief</button>${skippable ? '<button class="btn" data-b15="later" type="button">Skip for now</button>' : ''}<small>Every skip and “not useful” tap teaches it. We never send your answers to an AI service.</small></div></section>`;
}

const dotSize = (rank, total) => Math.round(22 - ((22 - 9) * (rank - 1)) / Math.max(1, total - 1));

function itemHTML(item, state, total) {
  const done = state.done.has(item.c), skipped = state.skipped.has(item.c), open = state.open === item.c && !done && !skipped;
  const reasons = (item.reasons || []).slice(0, 3).map((r) => `<span class="chip sm">${esc(r)}</span>`).join('');
  const unconfirmed = item.confirmed ? '' : '<span class="b15-warn">Reported by one outlet so far</span>';
  const meta = `<div class="b15-meta"><span class="tag">#${item.rank} · ${esc(KINDS[item.kind] || 'Context')}</span><span class="chip sm">${esc(item.thread)}</span><span class="mu">${esc(item.s || '')}${item.source_count > 1 ? ` · ${item.source_count} sources` : ''} · ${clock(item.seconds)}</span></div>`;
  const body = open ? `<div class="b15-body">${item.summary ? `<p>${esc(item.summary)}</p>` : ''}${item.why_it_matters ? `<div class="b15-why"><span class="lab">Why it matters to you</span><p>${esc(item.why_it_matters)}</p></div>` : ''}${item.do_next ? `<div><span class="lab">Watch for</span><p>${esc(item.do_next)}</p></div>` : ''}
<div class="chips">${reasons}${unconfirmed}</div>
<div class="b15-row"><button class="btn fill sm" data-b15="done" data-id="${esc(item.c)}" type="button">Done</button><button class="btn sm" data-b15="skip" data-id="${esc(item.c)}" type="button">Skip, get ${clock(item.seconds)} back</button><button class="btn sm" data-b15="save" data-id="${esc(item.c)}" type="button">Save for Read</button><a class="link" href="${safeUrl(item.u)}" target="_blank" rel="noopener noreferrer" data-b15="open" data-id="${esc(item.c)}">Original: ${esc(item.s || 'source')} →</a></div>
<div class="b15-row"><small class="mu">Was this useful?</small><button class="btn sm" data-b15="like" data-id="${esc(item.c)}" type="button" aria-label="Useful">Useful</button><button class="btn sm" data-b15="less" data-id="${esc(item.c)}" type="button" aria-label="Not useful">Not useful</button></div></div>` : '';
  const head = `<button class="b15-head" data-b15="toggle" data-id="${esc(item.c)}" type="button" aria-expanded="${open ? 'true' : 'false'}"><h2 class="serif">${esc(item.headline)}</h2></button>`;
  const status = done ? '<span class="b15-state">Done</span>' : skipped ? '<span class="b15-state">Skipped</span>' : '';
  return `<li class="b15-item${open ? ' open' : ''}${done || skipped ? ' off' : ''}" data-id="${esc(item.c)}"><span class="b15-dot" aria-hidden="true" style="width:${dotSize(item.rank, total)}px;height:${dotSize(item.rank, total)}px;left:${20 - dotSize(item.rank, total) / 2}px"></span><article class="card">${meta}${status}${head}${body}</article></li>`;
}

export function briefHTML(brief, state = {}, opts = {}) {
  const nudge = opts.setupDone === false ? '<div class="card b15-nudge" role="note">This brief is general. <button class="link" data-b15="tune" type="button">Add your city and decisions</button> to make it fit you.</div>' : '';
  const s = { done: new Set(state.done || []), skipped: new Set(state.skipped || []), open: state.open ?? brief.items[0]?.c, group: !!state.group };
  const items = brief.items || [];
  const doneSeconds = items.filter((i) => s.done.has(i.c)).reduce((a, i) => a + i.seconds, 0);
  const skippedSeconds = items.filter((i) => s.skipped.has(i.c)).reduce((a, i) => a + i.seconds, 0);
  const planned = Math.max(0, brief.budget.used_seconds - skippedSeconds);
  const finished = items.length > 0 && items.every((i) => s.done.has(i.c) || s.skipped.has(i.c));
  const order = s.group ? [...items].sort((a, b) => brief.threads.findIndex((t) => t.label === a.thread) - brief.threads.findIndex((t) => t.label === b.thread) || a.rank - b.rank) : items;
  let last = '';
  const list = order.map((item) => {
    const heading = s.group && item.thread !== last ? `<li class="b15-thread" aria-hidden="false"><span class="eyebrow">${esc(item.thread)}</span></li>` : '';
    last = item.thread;
    return heading + itemHTML(item, s, items.length);
  }).join('');
  const bluf = (brief.bottom_line || []).length
    ? `<section class="card b15-bluf" aria-labelledby="b15-bl"><div class="lab" id="b15-bl">If you only have 60 seconds</div><ul>${brief.bottom_line.map((b) => `<li><b>${esc(b.thread)}:</b> ${esc(b.text)}${b.why ? ` <span class="mu">${esc(b.why)}</span>` : ''}</li>`).join('')}</ul></section>` : '';
  const cut = brief.cut || {};
  const later = (brief.later || []).length ? `<ul class="b15-later">${brief.later.map((l) => `<li>${esc(l.headline)}</li>`).join('')}</ul>` : '';
  const empty = !items.length ? `<div class="card end">Nothing has cleared your bar for this brief yet. That is deliberate: we would rather show you nothing than filler. Check back after the next refresh, or <a href="#/me/read">open your reading list</a>.</div>` : '';
  const spare = Math.max(0, brief.budget.total_seconds - doneSeconds - (brief.budget.reserved_seconds || 0));
  const done = finished ? `<section class="card b15-done" role="status"><h2 class="serif">You’re done. ${clock(spare)} to spare.</h2><p class="mu">That is everything that cleared your bar. A fresh brief arrives with the next refresh.</p></section>` : '';
  const pct = planned ? Math.min(100, Math.round((doneSeconds / planned) * 100)) : 0;
  const rail = `<aside class="b15-rail" aria-label="Time budget"><div class="card"><div class="eyebrow">Time budget</div><div class="b15-big serif">${clock(planned)} <span class="mu">of ${clock(brief.budget.total_seconds)}</span></div>
<div class="b15-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Brief progress"><i style="width:${pct}%"></i></div>
<ol class="b15-ledger">${items.map((i) => `<li class="${s.done.has(i.c) ? 'done' : s.skipped.has(i.c) ? 'skipped' : ''}"><span>#${i.rank} ${esc(i.thread)}</span><span>${clock(i.seconds)}</span></li>`).join('')}</ol>
<div class="lab">Length</div><div class="b15-seg">${[5, 15, 30].map((m) => `<button class="btn sm" data-b15="minutes" data-m="${m}" type="button" aria-pressed="${brief.minutes === m}">${m} min</button>`).join('')}</div>
<div class="lab">Order by</div><div class="b15-seg"><button class="btn sm" data-b15="order" data-g="0" type="button" aria-pressed="${!s.group}">Priority</button><button class="btn sm" data-b15="order" data-g="1" type="button" aria-pressed="${s.group}">Theme</button></div>
<details class="b15-cut"><summary>What we left out</summary><p class="mu">From ${esc(cut.candidates ?? 0)} candidates: ${esc(cut.duplicates || 0)} duplicates merged, ${esc((cut.low_trust || 0) + (cut.blocked || 0))} removed for source quality or your filters, ${esc(cut.off_interest || 0)} outside your interests${(cut.stale || 0) ? `, ${esc(cut.stale)} too old` : ''}.</p>${later}</details>
<p><button class="link" data-b15="tune" type="button">Edit my profile</button></p></div></aside>`;
  const who = opts.name ? `${esc(opts.name)}, your` : 'Your';
  return `<div class="b15">${nudge}<section class="sum"><div class="eyebrow">${esc(brief.mode_label)} · ${esc(opts.dateLabel || '')}</div><h1 class="serif">${who} ${esc(brief.minutes)} minutes</h1><small>${items.length} item${items.length === 1 ? '' : 's'} picked from ${esc(cut.candidates ?? 0)} candidates, most important first. Summaries are AI-assisted: always use the link to read the original.</small></section>
<div class="b15-layout"><div>${bluf}<ol class="b15-spine">${list}</ol>${empty}${done}</div>${rail}</div></div>`;
}

// ---------- the page ----------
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

export async function renderBrief(root, { name = '' } = {}) {
  let accepted = '';   // a city the reader chose to keep exactly as typed
  let minutes = 15, group = false, tuning = false, skipSetup = false, brief = null, profile = null, open;
  const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  const mem = () => load(storeKey(minutes));
  const draw = () => {
    if (tuning || (!brief.setup_complete && !skipSetup)) { root.innerHTML = setupHTML(profile || {}, { skippable: !tuning }); return; }
    const m = mem();
    root.innerHTML = briefHTML(brief.brief, { done: m.done, skipped: m.skipped, open, group }, { name, dateLabel, setupDone: brief.setup_complete });
  };
  const fetchBrief = async () => {
    root.innerHTML = '<div class="end">Building your brief…</div>';
    const [b, p] = await Promise.all([call(`/api/brief?minutes=${minutes}`), call('/api/profile')]);
    brief = { brief: b.brief, setup_complete: b.setup_complete }; profile = p.profile;
    open = brief.brief.items[0]?.c;
    draw();
  };
  const finishIfDone = async () => {
    const m = mem(), items = brief.brief.items;
    if (items.length && items.every((i) => m.done.includes(i.c) || m.skipped.includes(i.c)) && !m.reported) {
      m.reported = true; save(storeKey(minutes), m);
      const used = items.filter((i) => m.done.includes(i.c)).reduce((a, i) => a + i.seconds, 0) + (brief.brief.budget.reserved_seconds || 0);
      call('/api/brief/event', { method: 'POST', body: JSON.stringify({ event_name: 'brief_completed', minutes_used: used / 60, items_done: m.done.length }) }).catch(() => {});
    }
  };
  const feedback = (id, signal) => call('/api/feedback', { method: 'POST', body: JSON.stringify({ story_id: id, signal }) }).catch(() => {});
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
    if (act === 'open') { feedback(id, 'open'); return; }
    event.preventDefault?.();
    try {
      if (act === 'toggle') { open = open === id ? null : id; draw(); }
      else if (act === 'done' || act === 'skip') {
        const m = mem(); (act === 'done' ? m.done : m.skipped).push(id); save(storeKey(minutes), m);
        const items = brief.brief.items, next = items.find((i) => !m.done.includes(i.c) && !m.skipped.includes(i.c));
        open = next?.c; feedback(id, act === 'done' ? 'dwell' : 'skip'); draw(); await finishIfDone();
      } else if (act === 'save') { feedback(id, 'save'); el.textContent = 'Saved'; el.disabled = true; }
      else if (act === 'like') { feedback(id, 'like'); el.textContent = 'Thanks'; el.disabled = true; }
      else if (act === 'less') { feedback(id, 'less_like'); el.textContent = 'Noted'; el.disabled = true; }
      else if (act === 'minutes') { minutes = Number(el.dataset.m); await fetchBrief(); }
      else if (act === 'order') { group = el.dataset.g === '1'; draw(); }
      else if (act === 'tune') { tuning = true; draw(); }
      else if (act === 'later') { skipSetup = true; draw(); }
      else if (act === 'city-use') { root.querySelector('#b15-city').value = el.dataset.city; root.querySelector('#b15-state').value = el.dataset.state; checkCity(false); }
      else if (act === 'city-keep') { const st = root.querySelector('#b15-state').value; accepted = `${titleCase(root.querySelector('#b15-city').value)}|${st}`; checkCity(false); }
      else if (act === 'city-clear') { root.querySelector('#b15-city').value = ''; checkCity(false); }
    } catch (error) { root.insertAdjacentHTML?.('afterbegin', `<p class="err" role="alert">${esc(error.message)}</p>`); }
  };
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
    const cadence = [...root.querySelectorAll('input[name="cadence"]:checked')].map((x) => x.value);
    const depth = root.querySelector('input[name="depth"]:checked')?.value || 'balanced';
    if (!cadence.length) { err.textContent = 'Choose at least one time of day.'; err.hidden = false; return; }
    event.target.disabled = true;
    try {
      const current = (await call('/api/profile')).profile;
      const sector = $('#b15-sector').value.trim();
      await call('/api/profile', { method: 'PUT', body: JSON.stringify({
        role: $('#b15-role').value, industry: (sector || current.industry || '').slice(0, 80), region: 'US', timezone: current.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York',
        delivery_time: cleanTime(current.delivery_time), delivery_channel: ['app', 'email', 'telegram'].includes(current.delivery_channel) ? current.delivery_channel : 'app', brief_length: [5, 10, 15].includes(current.brief_length) ? current.brief_length : 10,
        interests: strings(current.interests, 20, 40, /^[a-z0-9_-]+$/), blocked_topics: strings(current.blocked_topics, 30, 80), muted_sources: strings(current.muted_sources, 50, 120),
        city, state, sector: sector.slice(0, 80), decisions, depth, cadence, never_show: strings(current.never_show, 30, 40, /^[a-z0-9_-]+$/),
      }) });
      tuning = false; await fetchBrief();
    } catch (error) { err.textContent = friendly(error.message); err.hidden = false; event.target.disabled = false; }
  });
  try { await fetchBrief(); } catch (error) { root.innerHTML = `<div class="card end" role="alert">${esc(error.message)}</div>`; }
}
