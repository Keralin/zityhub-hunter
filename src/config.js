const HHMM = /^\d{2}:\d{2}$/;

/** Reads and validates the configuration from environment variables. */
export function readConfig(env = process.env) {
  const missing = ['ZITYHUB_COOKIE', 'ZH_PERSON_ID', 'ZH_HUB_ID', 'ZH_SPACE_ID'].filter(k => !env[k]);
  if (missing.length) throw new Error(`missing environment variables: ${missing.join(', ')} (see .env.example)`);

  const int = k => {
    const n = Number(env[k]);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${k} must be a positive integer, got '${env[k]}'`);
    return n;
  };
  const cfg = {
    cookie: env.ZITYHUB_COOKIE,
    cookieExpires: env.ZITYHUB_COOKIE_EXPIRES ? new Date(env.ZITYHUB_COOKIE_EXPIRES) : null,
    personId: int('ZH_PERSON_ID'),
    hubId: int('ZH_HUB_ID'),
    spaceId: int('ZH_SPACE_ID'),
    start: env.ZH_START || '08:00',
    end: env.ZH_END || '20:00',
    tz: env.ZH_TZ || 'Europe/Madrid',
    advanceBusinessDays: env.ZH_ADVANCE_BUSINESS_DAYS ? int('ZH_ADVANCE_BUSINESS_DAYS') : null, // null: read from the space
    holidays: (env.ZH_HOLIDAYS || '').split(',').map(s => s.trim()).filter(Boolean),
  };
  for (const k of ['start', 'end']) if (!HHMM.test(cfg[k])) throw new Error(`ZH_${k.toUpperCase()} must be HH:MM, got '${cfg[k]}'`);
  if (cfg.start >= cfg.end) throw new Error('ZH_START must be before ZH_END');
  try { new Intl.DateTimeFormat('en', { timeZone: cfg.tz }); } catch { throw new Error(`ZH_TZ is not a valid time zone: '${cfg.tz}'`); }
  return cfg;
}
