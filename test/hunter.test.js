import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attempt, bookingRange, spaceAdvanceDays } from '../src/hunter.js';

const cfg = { personId: 1, hubId: 2, spaceId: 3, start: '08:00', end: '20:00', tz: 'Europe/Madrid' };
const before = new Date('2026-12-10T12:00:00Z');
const noSleep = async () => {};

// Fake API: answers by path prefix and records every call.
function fakeApi({ mine = [], free = 5, task = { status: 'success', response: { body: { id: 9, deskId: 7 } } } } = {}) {
  const calls = [];
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path.startsWith('/v1/booking/search')) return { data: mine };
    if (path.includes('/availability')) return [{ availableResourceCount: free }];
    if (method === 'PUT') return 'Accepted';
    if (path.startsWith('/v1/tasks/bookings?')) return [task];
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { request, calls };
}

test('books the full day when there is a free desk', async () => {
  const api = fakeApi();
  const r = await attempt(api.request, cfg, '2026-12-14', { now: before, sleep: noSleep });
  assert.equal(r.outcome, 'booked');
  const put = api.calls.find(c => c.method === 'PUT');
  assert.deepEqual(put.body, { person: 1, space: 3, type: 'desk', from: '2026-12-14T07:00:00.000Z', to: '2026-12-14T19:00:00.000Z' });
});

test('never books twice: an existing booking stops before any write', async () => {
  const api = fakeApi({ mine: [{ id: 5, deskId: 7 }] });
  const r = await attempt(api.request, cfg, '2026-12-14', { now: before, sleep: noSleep });
  assert.equal(r.outcome, 'already');
  assert.equal(api.calls.some(c => c.method === 'PUT'), false);
  assert.match(api.calls[0].path, /hub=2/);
});

test('a full day does not try to book', async () => {
  const api = fakeApi({ free: 0 });
  assert.equal((await attempt(api.request, cfg, '2026-12-14', { now: before, sleep: noSleep })).outcome, 'full');
  assert.equal(api.calls.some(c => c.method === 'PUT'), false);
});

test('dry run never writes', async () => {
  const api = fakeApi();
  assert.equal((await attempt(api.request, cfg, '2026-12-14', { now: before, dryRun: true, sleep: noSleep })).outcome, 'dry');
  assert.equal(api.calls.some(c => c.method === 'PUT'), false);
});

test('API error codes map to outcomes', async () => {
  for (const [code, outcome] of [['INVALID_DATE_RANGE', 'closed'], ['BOOKING_CONFLICT', 'full'], ['SOMETHING_ELSE', 'error']]) {
    const api = fakeApi({ task: { status: 'error', response: { body: { errorCode: code } } } });
    assert.equal((await attempt(api.request, cfg, '2026-12-14', { now: before, sleep: noSleep })).outcome, outcome);
  }
});

test('booking range keeps the slot start during the day and is null once the day is over', () => {
  assert.equal(bookingRange('2026-12-14', cfg, new Date('2026-12-14T10:07:00Z')).from.toISOString(), '2026-12-14T07:00:00.000Z');
  assert.equal(bookingRange('2026-12-14', cfg, new Date('2026-12-14T19:00:00Z')), null);
});

test('the window comes from the space config when not set', async () => {
  const request = async () => ({ config: { bookingDaysAdvance: 10 } });
  assert.equal(await spaceAdvanceDays(request, cfg), 10);
  await assert.rejects(spaceAdvanceDays(async () => ({ config: {} }), cfg), /ZH_ADVANCE_BUSINESS_DAYS/);
});
