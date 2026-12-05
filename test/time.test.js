import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc, todayIn, nthBusinessDayAfter, isBusinessDay } from '../src/time.js';

test('zonedToUtc handles winter and summer time', () => {
  assert.equal(zonedToUtc('2026-12-14', '08:00', 'Europe/Madrid').toISOString(), '2026-12-14T07:00:00.000Z');
  assert.equal(zonedToUtc('2027-07-14', '08:00', 'Europe/Madrid').toISOString(), '2027-07-14T06:00:00.000Z');
  assert.equal(zonedToUtc('2027-03-28', '08:00', 'Europe/Madrid').toISOString(), '2027-03-28T06:00:00.000Z'); // DST starts that night
});

test('todayIn uses the zone, not UTC', () => {
  assert.equal(todayIn('Europe/Madrid', new Date('2026-12-05T23:30:00Z')), '2026-12-06');
});

test('the window of 10 business days seen on a Saturday ends on the second Friday', () => {
  assert.equal(nthBusinessDayAfter('2026-12-05', 10), '2026-12-18');
  assert.equal(nthBusinessDayAfter('2026-12-03', 10), '2026-12-17');
});

test('holidays are skipped', () => {
  assert.equal(isBusinessDay('2026-12-08', ['2026-12-08']), false);
  assert.equal(nthBusinessDayAfter('2026-12-07', 1, ['2026-12-08']), '2026-12-09');
});
