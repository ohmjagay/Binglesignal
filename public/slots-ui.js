// The "Your daily briefs" part of both settings forms, and the calendar file that makes the times show up in Google, Apple or Outlook calendar.
import { icon } from './icons.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const t12 = (hhmm) => { const [h, m] = String(hhmm || '07:00').split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const DEFAULTS = { morning: { on: true, time: '07:00', minutes: 15 }, evening: { on: true, time: '18:00', minutes: 15 } };
const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto', 'America/Vancouver',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];

export function slotsFieldsHTML(profile = {}, { withZone = true } = {}) {
  const slots = profile.brief_slots || DEFAULTS;
  const row = (key, name, ic, s = DEFAULTS[name]) => `<div class="slot-row"><label class="slot-on"><input type="checkbox" name="cadence" value="${name}" id="sl-${key}-on"${s.on ? ' checked' : ''}><span>${icon(ic, 17)}${name === 'morning' ? 'Morning' : 'Evening'} brief</span></label>
<label class="slot-f">Ready at<input type="time" id="sl-${key}-time" step="900" value="${esc(s.time)}"></label>
<label class="slot-f">Length<select id="sl-${key}-min">${[5, 15, 30].map((m) => `<option value="${m}"${m === s.minutes ? ' selected' : ''}>${m} minutes</option>`).join('')}</select></label></div>`;
  const zone = profile.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  return `<fieldset class="slots b15-f"><legend class="lab">Your daily briefs</legend>
<p class="slot-note">Choose when each brief is ready and how long it should take. It is built for exactly that time in your time zone, so your ${'morning'} brief is the 7:00 AM brief all day, and your evening brief arrives on the minute.</p>
${row('m', 'morning', 'sun', slots.morning)}${row('e', 'evening', 'moon', slots.evening)}
${withZone ? `<label class="slot-f slot-tz">Time zone<input id="sl-tz" list="sl-zones" value="${esc(zone)}" autocomplete="off"><datalist id="sl-zones">${ZONES.map((z) => `<option value="${z}">`).join('')}</datalist></label>` : ''}</fieldset>`;
}

// Read the two rows back out of a form. Also returns the older single-time fields that other parts of the system still use.
export function readSlots(root) {
  const get = (id) => root.querySelector(`#${id}`);
  const one = (key, fallback) => {
    const time = get(`sl-${key}-time`)?.value || '';
    return { on: get(`sl-${key}-on`) ? !!get(`sl-${key}-on`).checked : true, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : fallback, minutes: [5, 15, 30].includes(Number(get(`sl-${key}-min`)?.value)) ? Number(get(`sl-${key}-min`).value) : (get(`sl-${key}-min`) ? 15 : 10) };
  };
  const slots = { morning: one('m', '07:00'), evening: one('e', '18:00') };
  const on = ['morning', 'evening'].filter((n) => slots[n].on);
  const first = slots[on[0] || 'morning'];
  return { brief_slots: slots, timezone: (get('sl-tz')?.value || '').trim() || undefined, cadence: on, delivery_time: first.time, brief_length: [5, 10, 15].includes(first.minutes) ? first.minutes : 15 };
}

// A calendar file with a repeating daily event for each brief that is switched on.
export function icsFor(slots, zone, link = 'https://binglesignal.com/#/me/brief') {
  const pad = (n) => String(n).padStart(2, '0'), now = new Date();
  const ymd = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`, stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const event = (name, s) => {
    if (!s?.on) return null;
    const [h, m] = s.time.split(':').map(Number), end = h * 60 + m + s.minutes;
    return ['BEGIN:VEVENT', `UID:bingle-${name}@binglesignal.com`, `DTSTAMP:${stamp}`, `DTSTART;TZID=${zone}:${ymd}T${pad(h)}${pad(m)}00`, `DTEND;TZID=${zone}:${ymd}T${pad(Math.floor(end / 60) % 24)}${pad(end % 60)}00`,
      'RRULE:FREQ=DAILY', `SUMMARY:BingleSignal ${name} brief (${s.minutes} min)`, `DESCRIPTION:Open your brief: ${link}`, `URL:${link}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Your brief is ready', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'].join('\r\n');
  };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BingleSignal//Briefs//EN', 'CALSCALE:GREGORIAN', `X-WR-TIMEZONE:${zone}`, event('morning', slots.morning), event('evening', slots.evening), 'END:VCALENDAR'].filter(Boolean).join('\r\n') + '\r\n';
}
export function downloadIcs(slots, zone) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([icsFor(slots, zone)], { type: 'text/calendar' }));
  a.download = 'bingle-signal-briefs.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
