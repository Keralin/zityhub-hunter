import { randomUUID } from 'node:crypto';
import { zonedToUtc } from './time.js';

/**
 * Time range to book on `day`, or null when it is already over. Spaces that book by slots keep
 * offering the slot start after it has passed, so the start is not moved forward during the day.
 */
export function bookingRange(day, cfg, now = new Date()) {
  const from = zonedToUtc(day, cfg.start, cfg.tz);
  const to = zonedToUtc(day, cfg.end, cfg.tz);
  return now < to ? { from, to } : null;
}

/** Business days ahead the space accepts bookings, as configured in ZityHub. */
export async function spaceAdvanceDays(request, cfg) {
  const space = await request('GET', `/v1/space/${cfg.spaceId}`);
  const days = (Array.isArray(space) ? space[0] : space)?.config?.bookingDaysAdvance;
  if (!Number.isInteger(days)) throw new Error('the space has no bookingDaysAdvance: set ZH_ADVANCE_BUSINESS_DAYS');
  return days;
}

// The API lets one person hold several bookings on the same day, so this lookup is what stops duplicates.
// The search returns nothing unless `hub` is set.
export async function findMyBooking(request, cfg, day) {
  const q = new URLSearchParams({
    sortBy: 'from', direction: 'asc', type: 'desk', status: 'created', perPage: '30',
    hub: String(cfg.hubId), creator: String(cfg.personId),
    from: zonedToUtc(day, '00:00', cfg.tz).toISOString(),
    to: zonedToUtc(day, '23:59', cfg.tz).toISOString(),
  });
  const res = await request('GET', `/v1/booking/search?${q}`);
  if (!Array.isArray(res?.data)) throw new Error(`unexpected booking search answer: ${JSON.stringify(res).slice(0, 200)}`);
  return res.data[0] ?? null;
}

export async function freeDesks(request, cfg, day) {
  const res = await request('GET', `/v1/resources/${cfg.spaceId}/availability?date=${day}`);
  return res?.[0]?.availableResourceCount ?? 0;
}

// Booking goes through a task queue: PUT a task under a client-generated id, then poll it.
async function createBooking(request, cfg, range, { sleep, pollMs = 750, maxPolls = 40 }) {
  const id = randomUUID();
  await request('PUT', `/v1/tasks/bookings/${id}`, {
    person: cfg.personId, space: cfg.spaceId, type: 'desk',
    from: range.from.toISOString(), to: range.to.toISOString(),
  });
  for (let i = 0; i < maxPolls; i++) {
    await sleep(pollMs);
    const task = (await request('GET', `/v1/tasks/bookings?id=${id}`))?.[0];
    if (task?.status === 'success') return { ok: true, booking: task.response.body };
    if (task?.status && task.status !== 'pending') {
      return { ok: false, code: task.response?.body?.errorCode, message: task.response?.body?.message };
    }
  }
  return { ok: false, code: 'TIMEOUT', message: 'booking task still pending' };
}

const OUTCOME_BY_CODE = { INVALID_DATE_RANGE: 'closed', BOOKING_CONFLICT: 'full', DAILY_BOOKING_LIMIT_REACHED: 'already' };

/**
 * One booking attempt for `day`. Resolves to one of:
 * booked | already | full | closed (window not open yet) | over (day finished) | dry | error.
 */
export async function attempt(request, cfg, day, { dryRun = false, now = new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const mine = await findMyBooking(request, cfg, day);
  if (mine) return { outcome: 'already', booking: mine };
  const range = bookingRange(day, cfg, now);
  if (!range) return { outcome: 'over' };
  const free = await freeDesks(request, cfg, day);
  if (free === 0) return { outcome: 'full' };
  if (dryRun) return { outcome: 'dry', free };

  const res = await createBooking(request, cfg, range, { sleep });
  if (res.ok) return { outcome: 'booked', booking: res.booking };
  return { outcome: OUTCOME_BY_CODE[res.code] ?? 'error', code: res.code, message: res.message };
}
