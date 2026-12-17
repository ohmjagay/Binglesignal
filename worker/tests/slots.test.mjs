import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSlots, parseSlots, legacyFields, zonedToUtc, slotStatus, chooseSlot, SLOT_DEFAULTS } from '../src/slots.js';

test('Defaults: morning 7:00 and evening 18:00, 15 minutes each, both on', () => {
  assert.deepEqual(normalizeSlots(undefined), SLOT_DEFAULTS);
  assert.deepEqual(normalizeSlots({}, {}), SLOT_DEFAULTS);
});

test('People who never saved times keep what they had: the morning/evening ticks (which did nothing before) and their one delivery time', () => {
  const eveningOnly = normalizeSlots(null, { cadence: ['evening'], delivery_time: '19:30:00' });
  assert.deepEqual(eveningOnly, { morning: { on: false, time: '07:00', minutes: 15 }, evening: { on: true, time: '19:30', minutes: 15 } });
  assert.equal(normalizeSlots(null, { cadence: ['morning', 'evening'], delivery_time: '06:45' }).morning.time, '06:45');
});

test('Saved times are validated strictly; a half-bad object is refused, not repaired', () => {
  const ok = { morning: { on: true, time: '06:30', minutes: 5 }, evening: { on: false, time: '21:00', minutes: 30 } };
  assert.deepEqual(parseSlots(ok), ok);
  for (const bad of [null, [], { morning: { on: 'yes', time: '07:00', minutes: 15 } }, { morning: { on: true, time: '7am', minutes: 15 } }, { morning: { on: true, time: '07:00', minutes: 10 } }, { night: { on: true, time: '23:00', minutes: 5 } }, 'x']) assert.equal(parseSlots(bad), null, JSON.stringify(bad));
  assert.deepEqual(parseSlots({ evening: { on: true, time: '17:15', minutes: 15 } }).morning, SLOT_DEFAULTS.morning, 'a missing slot keeps its default');
});

test('Older parts of the system still get one delivery time, the ticked slots and a length they understand', () => {
  assert.deepEqual(legacyFields(parseSlots({ morning: { on: false, time: '07:00', minutes: 15 }, evening: { on: true, time: '18:30', minutes: 30 } })), { cadence: ['evening'], delivery_time: '18:30', brief_length: 15 });
  assert.deepEqual(legacyFields(normalizeSlots({ morning: { on: true, time: '06:00', minutes: 5 } })), { cadence: ['morning', 'evening'], delivery_time: '06:00', brief_length: 5 });
});

test('Local times convert to the right instant, including daylight saving and zones without it', () => {
  // New York is UTC-5 in winter, UTC-4 in summer; India is UTC+5:30 all year.
  assert.equal(new Date(zonedToUtc('America/New_York', 2026, 12, 12, 18, 0)).toISOString(), '2026-12-12T23:00:00.000Z');
  assert.equal(new Date(zonedToUtc('America/New_York', 2026, 7, 1, 7, 0)).toISOString(), '2026-07-01T11:00:00.000Z');
  assert.equal(new Date(zonedToUtc('Asia/Kolkata', 2026, 12, 12, 7, 0)).toISOString(), '2026-12-12T01:30:00.000Z');
  // the day the clocks go forward in the US (2026-03-08): 07:00 is already summer time
  assert.equal(new Date(zonedToUtc('America/New_York', 2026, 3, 8, 7, 0)).toISOString(), '2026-03-08T11:00:00.000Z');
  assert.equal(new Date(zonedToUtc('America/Los_Angeles', 2026, 11, 1, 7, 0)).toISOString(), '2026-11-01T15:00:00.000Z');
});

test('A slot is "ready" from its exact minute in the person\'s own zone, and the right one is chosen', () => {
  const slots = normalizeSlots({ morning: { on: true, time: '07:00', minutes: 15 }, evening: { on: true, time: '18:00', minutes: 5 } });
  const at = (iso) => slotStatus(slots, 'America/New_York', Date.parse(iso));
  // 05:59 New York (10:59 UTC): nothing has arrived yet today
  let s = at('2026-12-12T10:59:00Z');
  assert.deepEqual(s.map((x) => x.state), ['upcoming', 'upcoming']);
  assert.equal(chooseSlot(s, 'auto'), null, 'before the first brief of the day: a live brief');
  // 07:00 sharp
  s = at('2026-12-12T12:00:00Z');
  assert.equal(chooseSlot(s, 'auto').name, 'morning');
  // 15:00: still the morning brief; evening is upcoming and says when
  s = at('2026-12-12T20:00:00Z');
  assert.equal(chooseSlot(s, 'auto').name, 'morning');
  assert.equal(s[1].state, 'upcoming');
  assert.equal(new Date(s[1].at).toISOString(), '2026-12-12T23:00:00.000Z');
  // 18:01
  s = at('2026-12-12T23:01:00Z');
  assert.equal(chooseSlot(s, 'auto').name, 'evening');
  assert.equal(chooseSlot(s, 'auto').minutes, 5);
  assert.equal(chooseSlot(s, 'morning').name, 'morning');
  assert.equal(chooseSlot(s, 'now'), null);
  // a switched-off slot is never chosen
  const off = slotStatus(normalizeSlots({ evening: { on: false, time: '18:00', minutes: 15 } }), 'America/New_York', Date.parse('2026-12-12T23:30:00Z'));
  assert.equal(chooseSlot(off, 'evening'), null);
  assert.equal(chooseSlot(off, 'auto').name, 'morning');
});

test('Someone in India sees their own day: 18:00 in Kolkata is 12:30 UTC and an unknown zone falls back instead of crashing', () => {
  const slots = normalizeSlots({});
  const s = slotStatus(slots, 'Asia/Kolkata', Date.parse('2026-12-12T13:00:00Z'));
  assert.equal(new Date(s[1].at).toISOString(), '2026-12-12T12:30:00.000Z');
  assert.equal(s[1].state, 'ready');
  assert.doesNotThrow(() => slotStatus(slots, 'Not/AZone', Date.now()));
});
