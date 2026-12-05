#!/usr/bin/env node
// Copies the ZityHub session from a Chrome you are logged into, so SSO accounts work too.
//
// 1. Start a separate Chrome profile with a local debugging port and log in to ZityHub:
//      open -na "Google Chrome" --args --user-data-dir="$HOME/.zityhub-hunter/chrome" --remote-debugging-port=9222 https://app.zityhub.com/app/
//    (Linux: google-chrome --user-data-dir=... --remote-debugging-port=9222 https://app.zityhub.com/app/)
// 2. node scripts/session.mjs [--env-file .env] [--gh-secret]
//      --env-file   writes ZITYHUB_COOKIE and ZITYHUB_COOKIE_EXPIRES into that file (mode 600)
//      --gh-secret  stores them as GitHub Actions secret/variable of the current repo with gh
// The cookie value is never printed. Close that Chrome afterwards: the debugging port gives any
// local process access to the session.
import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const { values: opt } = parseArgs({ options: {
  'env-file': { type: 'string' }, 'gh-secret': { type: 'boolean', default: false }, port: { type: 'string', default: '9222' },
} });
if (!opt['env-file'] && !opt['gh-secret']) { console.error('pass --env-file <path> and/or --gh-secret'); process.exit(2); }

let chromium;
try { ({ chromium } = await import('playwright-core')); } catch { console.error('run npm install first (needs playwright-core)'); process.exit(1); }

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${opt.port}`);
const cookies = (await browser.contexts()[0].cookies('https://api.zityhub.com')).filter(c => c.name.startsWith('koa.'));
if (cookies.length < 2) { console.error('no ZityHub session in that Chrome: log in first'); process.exit(1); }

const cookie = cookies.map(c => `${c.name}=${c.value}`).join('; ');
const expires = new Date(Math.min(...cookies.map(c => c.expires)) * 1000).toISOString();

if (opt['env-file']) {
  const path = opt['env-file'];
  const kept = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(l => l && !/^ZITYHUB_COOKIE(_EXPIRES)?=/.test(l)) : [];
  writeFileSync(path, [...kept, `ZITYHUB_COOKIE=${cookie}`, `ZITYHUB_COOKIE_EXPIRES=${expires}`].join('\n') + '\n', { mode: 0o600 });
  console.log(`session written to ${path}`);
}
if (opt['gh-secret']) {
  execFileSync('gh', ['secret', 'set', 'ZITYHUB_COOKIE'], { input: cookie, stdio: ['pipe', 'inherit', 'inherit'] });
  execFileSync('gh', ['variable', 'set', 'ZITYHUB_COOKIE_EXPIRES', '--body', expires], { stdio: 'inherit' });
}
console.log(`session expires ${expires}`);
process.exit(0); // drops the CDP connection and leaves Chrome running
