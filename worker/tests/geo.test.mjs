import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCity, distance, squash, titleCase, stateFrom, CITY_COUNT, STATE_LIST } from '../../public/geo.js';

const r = (typed, state) => { const x = resolveCity(typed, state); return [x.status, x.city, x.state]; };

test('Typos, capitals, spacing and punctuation all land on the real city inside the chosen state', () => {
  assert.deepEqual(r('senfransisco', 'CA'), ['fixed', 'San Francisco', 'CA']);
  assert.deepEqual(r('  SAN   FRANCISCO ', 'CA'), ['exact', 'San Francisco', 'CA']);
  assert.deepEqual(r('san-francisco', 'ca'), ['exact', 'San Francisco', 'CA']);
  for (const [typed, state, city] of [['Austn', 'TX', 'Austin'], ['hoston', 'TX', 'Houston'], ['Los Angelas', 'CA', 'Los Angeles'], ['Seatle', 'WA', 'Seattle'], ['Springfeld', 'IL', 'Springfield'],
    ['Philadelfia', 'PA', 'Philadelphia'], ['Chigaco', 'IL', 'Chicago'], ['Bostn', 'MA', 'Boston'], ['Hosuton', 'TX', 'Houston']]) assert.deepEqual(r(typed, state), ['fixed', city, state], typed);
  assert.deepEqual(r('st louis', 'MO'), ['exact', 'St. Louis', 'MO']);
  assert.deepEqual(r('Saint Louis', 'MO'), ['exact', 'St. Louis', 'MO']);
  assert.deepEqual(r('ft worth', 'TX'), ['exact', 'Fort Worth', 'TX']);
});

test('Nicknames, "City, ST" and a missing state are handled', () => {
  assert.deepEqual(r('NYC', ''), ['exact', 'New York', 'NY']);
  assert.deepEqual(r('sf', 'CA'), ['exact', 'San Francisco', 'CA']);
  assert.deepEqual(r('austin, tx', ''), ['exact', 'Austin', 'TX']);
  assert.deepEqual(r('Austin, Texas', ''), ['exact', 'Austin', 'TX']);
  assert.deepEqual(r('san francisco', ''), ['exact', 'San Francisco', 'CA'], 'the state is filled in when only one city matches');
  assert.equal(resolveCity('Portland', '').status, 'ambiguous');
  assert.deepEqual(resolveCity('Portland', '').suggestions.map((s) => s.state).sort(), ['ME', 'OR']);
  assert.deepEqual(r('Portland', 'OR'), ['exact', 'Portland', 'OR']);
  assert.deepEqual(r('Washington dc', ''), ['exact', 'Washington', 'DC']);
});

test('A real city in the wrong state is reported, a city we do not know is never refused outright, and empty is fine', () => {
  assert.deepEqual(r('San Francisco', 'TX'), ['other_state', 'San Francisco', 'CA']);
  assert.equal(resolveCity('San Francisco', 'TX').chosen, 'TX');
  assert.deepEqual(r('sf', 'TX'), ['other_state', 'San Francisco', 'CA']);
  assert.equal(resolveCity('Zzyzxville', 'TX').status, 'unknown');
  assert.equal(resolveCity('Bangalore', 'CA').status, 'unknown', 'a foreign city is not guessed into a US one');
  assert.equal(resolveCity('Alton', 'IL').status, 'unknown', 'a small town that is not on the list');
  assert.equal(resolveCity('', 'TX').status, 'empty');
  assert.equal(resolveCity('   ', '').status, 'empty');
  assert.equal(resolveCity('a', 'TX').status, 'unknown');
});

test('Helpers: spelling distance counts a swapped pair as one mistake, title case, state lookup, and the list is big enough', () => {
  assert.equal(distance('houston', 'hosuton'), 1);
  assert.equal(distance('austin', 'austin'), 0);
  assert.equal(squash("St. Louis"), squash('saint louis'));
  assert.equal(titleCase('  zzyzx   ville '), 'Zzyzx Ville');
  assert.equal(titleCase('winston-salem'), 'Winston-Salem');
  assert.equal(stateFrom('texas'), 'TX');
  assert.equal(stateFrom('tx'), 'TX');
  assert.equal(stateFrom('Atlantis'), '');
  assert.equal(STATE_LIST.length, 51);
  assert.ok(CITY_COUNT > 1500);
});
