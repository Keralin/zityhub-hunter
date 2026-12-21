<p align="center">
  <img src="assets/banner.jpg" alt="zityhub-hunter: ZityHub CLI and desk booking bot" width="100%">
</p>

# zityhub-hunter

ZityHub CLI and desk booking bot for [ZityHub](https://zityhub.com) that you run on your own machine. It books your desk the moment a new day opens for booking, and it can keep watching a full day until someone frees a desk.

In Spanish: bot y CLI para la reserva automática de puesto en ZityHub.

Unofficial. Not affiliated with ZityHub. It talks to the same API the ZityHub web app uses, which is not public and can change without notice.

## What it does

- **snipe**: waits for midnight, then books the day that just entered the booking window.
- **watch**: retries one day every few minutes until it gets a desk. Useful for full days: bookings without check-in are cancelled automatically (`checkinAutoCancelTimeLimit` in the space config, 180 minutes in the space we use), so desks free up during the morning.
- **check**: verifies the session and shows free desks without booking anything.

It always checks first whether you already hold a booking that day and stops if you do. The API itself happily accepts two bookings for the same person on the same day, so this check is what keeps the bot from taking two desks.

## Quick start (local)

Needs Node.js 22 or later.

```bash
git clone https://github.com/Keralin/zityhub-hunter.git
cd zityhub-hunter
npm install          # only needed for the session helper
cp .env.example .env # then fill in your ids
```

### 1. Get a session

ZityHub accounts that sign in through SSO (Google, Microsoft) have no password the bot could use, so the bot reuses the session cookie of a browser where you are logged in. The session lasts about 30 days.

```bash
# macOS: a separate Chrome profile with a local debugging port
open -na "Google Chrome" --args --user-data-dir="$HOME/.zityhub-hunter/chrome" \
  --remote-debugging-port=9222 https://app.zityhub.com/app/
# Linux
google-chrome --user-data-dir="$HOME/.zityhub-hunter/chrome" \
  --remote-debugging-port=9222 https://app.zityhub.com/app/
```

Log in to ZityHub in that window, then:

```bash
npm run session      # writes ZITYHUB_COOKIE and its expiry into .env (mode 600)
```

Close that Chrome afterwards: while the debugging port is open, any process on your machine can use the session. The cookie is never printed.

### 2. Find your ids

Open ZityHub in your browser with the developer tools on the Network tab, filter by `api.zityhub.com`, and open the booking page of the area where you sit:

| Variable | Where to find it |
|---|---|
| `ZH_PERSON_ID` | the number in `/api/v1/person/<id>` |
| `ZH_SPACE_ID` | the number in `/api/v1/resources/<id>/availability` (the area, not a single desk) |
| `ZH_HUB_ID` | `hub.id` in the response of `/api/v1/space/<space id>` |

### 3. Run it

```bash
npm run -s check                                   # session and free desks, books nothing
npm run -s watch -- --date 2026-12-14 --every 2    # retry every 2 minutes until 19:00
npm run -s snipe                                   # wait for midnight, book the new day
```

On macOS you get a notification when it books. Keep the machine awake while it waits: `caffeinate -i npm run -s watch -- --date ...`.

### Use it as a `zityhub` command

From the clone, `npm link` puts two commands on your PATH, `zityhub` and `zityhub-hunter`. Run them from the folder that holds your `.env`; they load it on their own, and variables already set in the shell take precedence:

```bash
npm link
zityhub check
zityhub watch --date 2026-12-14 --every 2
```

## Running it unattended (optional)

The bot is meant to be run by hand on your machine. If you want it to run on a schedule without your laptop, [`examples/github-actions/hunt.yml`](examples/github-actions/hunt.yml) is a starting point for GitHub Actions: copy it to `.github/workflows/` in your own private copy of the repo, store the session with `npm run session -- --gh-secret`, and add `ZH_PERSON_ID`, `ZH_HUB_ID` and `ZH_SPACE_ID` as repository variables. It runs `snipe` Sunday to Thursday night. Keep that copy private, since the logs show when you book.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `ZITYHUB_COOKIE` | required | session cookie, see above |
| `ZITYHUB_COOKIE_EXPIRES` | | ISO date, enables the expiry warning |
| `ZH_PERSON_ID`, `ZH_HUB_ID`, `ZH_SPACE_ID` | required | your ids |
| `ZH_START`, `ZH_END` | `08:00`, `20:00` | booking time range, local time |
| `ZH_TZ` | `Europe/Madrid` | time zone of the office |
| `ZH_ADVANCE_BUSINESS_DAYS` | from the space | how many business days ahead the space accepts bookings; read from `bookingDaysAdvance` when unset |
| `ZH_HOLIDAYS` | | `YYYY-MM-DD` list, comma separated, skipped when counting business days |

The bot books the whole area (`ZH_SPACE_ID`) and ZityHub assigns a free desk in it.

## How ZityHub behaves

What we have observed so far. Each space has its own settings, so check yours with `check` and a manual booking.

- **Space settings** are public to any logged-in user in `GET /api/v1/space/<id>`: `config.bookingDaysAdvance` (booking window), `config.checkinAutoCancelTimeLimit` (minutes until a booking without check-in is cancelled), `config.bookingStrategy` and the time slots in `schedules`. Teams can have their own window in `config.bookingDaysAdvanceTeams`; the bot uses the general one.
- **Booking window.** Requests beyond it fail with `INVALID_DATE_RANGE`. With `bookingDaysAdvance: 10`, a Saturday allowed booking up to the second Friday, so the days count as business days. Midnight as opening time is not confirmed yet.
- **Slots.** With `bookingStrategy: bySlots` the app keeps offering a slot start after it has passed, so the bot books from `ZH_START` all day long.
- **Bookings are asynchronous.** The web app sends `PUT /api/v1/tasks/bookings/<uuid>` and polls `GET /api/v1/tasks/bookings?id=<uuid>` until the task succeeds or fails.
- **Full days** answer `BOOKING_CONFLICT`. Some spaces also limit bookings per day (`DAILY_BOOKING_LIMIT_REACHED`).
- **Draft validation** (`isDraft`) does not check the window or duplicates, so the bot does not rely on it.
- **Sessions** are the `koa.sess` and `koa.sess.sig` cookies of `api.zityhub.com`, valid about 30 days and not renewed by API calls.

## Fair use

Shared desks are shared. Book only the days you will go, cancel what you will not use, and keep the retry interval at a few minutes. The bot never holds more than one booking per day.

## License

[MIT](LICENSE)
