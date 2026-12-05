import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/config.js';

const base = { ZITYHUB_COOKIE: 'c', ZH_PERSON_ID: '1', ZH_HUB_ID: '2', ZH_SPACE_ID: '3' };

test('defaults to a full day in Madrid, with the window left to the space config', () => {
  const cfg = readConfig(base);
  assert.deepEqual([cfg.start, cfg.end, cfg.tz, cfg.advanceBusinessDays, cfg.holidays], ['08:00', '20:00', 'Europe/Madrid', null, []]);
});

test('lists every missing variable', () => {
  assert.throws(() => readConfig({}), /ZITYHUB_COOKIE, ZH_PERSON_ID, ZH_HUB_ID, ZH_SPACE_ID/);
});

test('rejects bad values', () => {
  assert.throws(() => readConfig({ ...base, ZH_SPACE_ID: 'abc' }), /ZH_SPACE_ID/);
  assert.throws(() => readConfig({ ...base, ZH_START: '20:00', ZH_END: '08:00' }), /before/);
  assert.throws(() => readConfig({ ...base, ZH_TZ: 'Mars/Base' }), /time zone/);
});
