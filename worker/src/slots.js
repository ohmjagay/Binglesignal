// Morning and evening briefs: each person picks a time and a length for each, in their own time zone.
// The brief for a slot is built "as of" that exact moment (today's date, the chosen time, their zone), so the evening brief really is the 6:00 PM brief
// whenever it is opened, and it becomes available to the minute. No cron job is involved, so nothing can run late.
export const SLOT_NAMES = ['morning', 'evening'];
export const SLOT_MINUTES = [5, 15, 30];
export const SLOT_DEFAULTS = { morning: { on: true, time: '07:00', minutes: 15 }, evening: { on: true, time: '18:00', minutes: 15 } };
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const trimTime = (value) => String(value || '').replace(/^(\d{2}:\d{2}):\d{2}$/, '$1');   // the database returns 07:00:00

// What to use when a person has never saved times: their old single delivery time and morning/evening ticks (which until now did nothing).
function fromLegacy(legacy = {}) {
  const out = { morning: { ...SLOT_DEFAULTS.morning }, evening: { ...SLOT_DEFAULTS.evening } };
  const cadence = Array.isArray(legacy.cadence) ? legacy.cadence : null;
  if (cadence) for (const name of SLOT_NAMES) out[name].on = cadence.includes(name);
  const time = trimTime(legacy.delivery_time);
  if (TIME.test(time)) out[Number(time.slice(0, 2)) < 12 ? 'morning' : 'evening'].time = time;
  return out;
}

// Always returns a complete, valid { morning, evening }. Bad or missing parts fall back to the defaults.
export function normalizeSlots(raw, legacy = {}) {
  const base = raw && typeof raw === 'object' && (raw.morning || raw.evening) ? { morning: { ...SLOT_DEFAULTS.morning }, evening: { ...SLOT_DEFAULTS.evening } } : fromLegacy(legacy);
  if (raw && typeof raw === 'object') for (const name of SLOT_NAMES) {
    const part = raw[name]; if (!part || typeof part !== 'object') continue;
    if (typeof part.on === 'boolean') base[name].on = part.on;
    if (TIME.test(String(part.time || ''))) base[name].time = part.time;
    if (SLOT_MINUTES.includes(Number(part.minutes))) base[name].minutes = Number(part.minutes);
  }
  return base;
}

// Strict version for saving: returns the normalized slots, or null if anything is wrong.
export function parseSlots(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  for (const name of SLOT_NAMES) {
    const part = raw[name];
    if (part === undefined) continue;
    if (!part || typeof part !== 'object' || typeof part.on !== 'boolean' || !TIME.test(String(part.time || '')) || !SLOT_MINUTES.includes(Number(part.minutes))) return null;
  }
  if (Object.keys(raw).some((k) => !SLOT_NAMES.includes(k))) return null;
  return normalizeSlots(raw);
}

// What older parts of the system still read: one delivery time, the ticked slots, and a length from the old 5 / 10 / 15 list.
export function legacyFields(slots) {
  const on = SLOT_NAMES.filter((n) => slots[n].on);
  const first = slots[on[0] || 'morning'];
  return { cadence: on, delivery_time: first.time, brief_length: [5, 10, 15].includes(first.minutes) ? first.minutes : 15 };
}

// ---------- time zones ----------
const formatters = new Map();
function localParts(zone, ms) {
  let f = formatters.get(zone);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); formatters.set(zone, f); }
  const o = {}; for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
}
const offsetMinutes = (zone, ms) => { const p = localParts(zone, ms); return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / 60000); };
// The UTC instant at which the wall clock in `zone` reads y-mo-d h:mi (two passes, so daylight-saving changes land correctly).
export function zonedToUtc(zone, y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetMinutes(zone, guess) * 60000;
  return guess - offsetMinutes(zone, first) * 60000;
}
export const safeZone = (zone) => { try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(); return zone; } catch { return 'America/New_York'; } };

// Today's moment for each slot in the person's zone, and whether it has arrived yet.
export function slotStatus(slots, zone, nowMs) {
  zone = safeZone(zone);
  const p = localParts(zone, nowMs);
  return SLOT_NAMES.map((name) => {
    const s = slots[name], [h, m] = s.time.split(':').map(Number);
    const at = zonedToUtc(zone, p.y, p.mo, p.d, h, m);
    const ready = at <= nowMs;
    return { name, on: s.on, time: s.time, minutes: s.minutes, at, state: ready ? 'ready' : 'upcoming', next_at: ready ? zonedToUtc(zone, p.y, p.mo, p.d + 1, h, m) : at };
  });
}

// Which slot a request means. 'auto' = the latest brief that has already arrived today (nothing yet = a live brief), 'morning'/'evening' = that one, anything else = live.
export function chooseSlot(list, requested) {
  if (requested === 'auto') return list.filter((s) => s.on && s.state === 'ready').sort((a, b) => b.at - a.at)[0] || null;
  if (requested === 'morning' || requested === 'evening') return list.find((s) => s.name === requested && s.on) || null;
  return null;
}
