#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readConfig } from '../src/config.js';
import { createClient, SessionError } from '../src/zityhub.js';
import { attempt, spaceAdvanceDays } from '../src/hunter.js';
import { addDays, nthBusinessDayAfter, todayIn, zonedToUtc } from '../src/time.js';

const USAGE = `Usage:
  zityhub-hunter check [--date YYYY-MM-DD]
      Check the session and free desks without booking anything.
  zityhub-hunter watch --date YYYY-MM-DD [--every 5] [--until 19:00]
      Try every N minutes until a desk is booked or the --until time passes on that day.
  zityhub-hunter snipe [--date YYYY-MM-DD] [--max-wait 45] [--retry-for 20] [--only-at-midnight]
      Wait for midnight if it is close, then book the day that just opened in the window.`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

function notify(msg, level = 'notice') {
  log(msg);
  if (process.env.GITHUB_ACTIONS) console.log(`::${level}::${msg}`);
  else if (process.platform === 'darwin') execFile('osascript', ['-e', `display notification ${JSON.stringify(msg)} with title "zityhub-hunter"`]);
}

function describe(day, r) {
  switch (r.outcome) {
    case 'booked': return `booked ${day}: desk ${r.booking.deskId}, booking ${r.booking.id}`;
    case 'already': return `you already have a booking on ${day} (desk ${r.booking?.deskId ?? '?'})`;
    case 'full': return `${day} is full`;
    case 'closed': return `${day} is not open for booking yet`;
    case 'over': return `${day} is over`;
    case 'dry': return `session OK, ${r.free} free desks on ${day} (the booking window is only checked by a real booking)`;
    default: return `error on ${day}: ${r.code ?? ''} ${r.message ?? ''}`.trim();
  }
}

const done = r => r.outcome === 'booked' || r.outcome === 'already';

async function main() {
  const { positionals: [command], values: opt } = parseArgs({
    allowPositionals: true,
    options: {
      date: { type: 'string' }, every: { type: 'string', default: '5' }, until: { type: 'string', default: '19:00' },
      'max-wait': { type: 'string', default: '45' }, 'retry-for': { type: 'string', default: '20' },
      'only-at-midnight': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (opt.help || !['check', 'watch', 'snipe'].includes(command)) { console.log(USAGE); return opt.help ? 0 : 2; }
  if (opt.date && !/^\d{4}-\d{2}-\d{2}$/.test(opt.date)) throw new Error(`--date must be YYYY-MM-DD, got '${opt.date}'`);

  // The linked `zityhub` command runs without --env-file; variables already set still win.
  if (existsSync('.env')) process.loadEnvFile('.env');
  const cfg = readConfig();
  if (cfg.cookieExpires && cfg.cookieExpires - Date.now() < 5 * 86_400_000) {
    notify(`the ZityHub session expires on ${cfg.cookieExpires.toISOString()}: refresh ZITYHUB_COOKIE`, 'warning');
  }
  const request = createClient({ cookie: cfg.cookie });
  const run = (day, opts) => attempt(request, cfg, day, opts);
  const lastOpenDay = async () => nthBusinessDayAfter(todayIn(cfg.tz), cfg.advanceBusinessDays ?? await spaceAdvanceDays(request, cfg), cfg.holidays);

  if (command === 'check') {
    const day = opt.date ?? await lastOpenDay();
    log(describe(day, await run(day, { dryRun: true })));
    return 0;
  }

  if (command === 'watch') {
    if (!opt.date) throw new Error('watch needs --date');
    const deadline = zonedToUtc(opt.date, opt.until, cfg.tz);
    const everyMs = Math.max(0.5, Number(opt.every)) * 60_000;
    while (Date.now() < deadline) {
      const r = await run(opt.date);
      if (done(r)) { notify(describe(opt.date, r)); return 0; }
      log(describe(opt.date, r));
      if (r.outcome === 'over') break;
      await sleep(everyMs * (0.9 + Math.random() * 0.2));
    }
    notify(`gave up on ${opt.date}: no desk before ${opt.until}`, 'error');
    return 1;
  }

  // snipe
  const midnight = zonedToUtc(addDays(todayIn(cfg.tz), 1), '00:00', cfg.tz).getTime();
  const waitMs = midnight - Date.now();
  if (!opt.date && waitMs > 0 && waitMs <= Number(opt['max-wait']) * 60_000) {
    log(`waiting ${Math.round(waitMs / 1000)}s for midnight in ${cfg.tz}`);
    await sleep(waitMs + 3000);
  } else if (opt['only-at-midnight'] && !opt.date) {
    log('midnight is not within --max-wait, nothing to do'); // the other DST cron entry lands here
    return 0;
  }
  const day = opt.date ?? await lastOpenDay();
  const stopAt = Date.now() + Number(opt['retry-for']) * 60_000;
  let r;
  do {
    r = await run(day);
    if (done(r)) { notify(describe(day, r)); return 0; }
    log(describe(day, r));
    if (r.outcome === 'over') break;
    await sleep(15_000);
  } while (Date.now() < stopAt);
  notify(`could not book ${day}: ${describe(day, r)}`, 'error');
  return 1;
}

main().then(code => process.exit(code), err => {
  console.error(process.env.DEBUG ? err.stack : `error: ${err.message}`);
  if (err instanceof SessionError) notify(err.message, 'error');
  process.exit(1);
});
