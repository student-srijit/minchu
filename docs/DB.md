# A free database that keeps your data (Neon Postgres)

## Why you need this

Render's free plan has no permanent disk. Without a database URL the engine stores everything in a small file, and **that file is erased every time Render restarts or redeploys the engine**. People who registered, their sign-in codes, alerts and field reports all vanish, and the app asks everyone to register again.

Give the engine a free Postgres database and all of that is kept. A restart or a new deploy then changes nothing for users.

You do not need to learn Postgres. It is one connection string pasted into Render.

## Setup (about 5 minutes)

1. Go to **https://neon.tech** and sign up (the GitHub login is quickest). No card is needed.
2. Click **Create project**.
   - Name: `minchu`
   - Region: **AWS Asia Pacific 1 (Singapore)**. Pick this on purpose: the Minchu engine runs in Render's Singapore region, and a database in the same city answers in a few milliseconds. A database on another continent makes the engine noticeably slower (see "Limits" below).
   - Leave the Postgres version at the default.
3. On the project page click **Connect**. You will see a connection string that starts with `postgresql://` and ends with `?sslmode=require`. Either the pooled or the direct version works. Click the copy button.
4. In the Render dashboard open **minchu-engine**, then **Environment**, then **Add Environment Variable**:
   - Key: `DATABASE_URL`
   - Value: paste the whole string
5. Save. Render restarts the engine, which takes 2 to 3 minutes.

That is all. You can paste the string exactly as Neon shows it (even the `psql '...'` command line works). The engine rewrites it for its database driver on its own.

> The connection string contains your database password. Put it only in Render, never in the repository, a chat, or a screenshot. If it leaks, open the Neon dashboard, reset the password for the role and paste the new string into Render.

## What happens at first boot

- The engine connects, creates its tables, and loads the 1,490 real villages and 20 beacons (a few seconds).
- **Nobody is pre-registered.** The people list starts empty and fills with real registrations only.
- On every later boot the engine finds the data already there and loads nothing again. People and their sign-in codes are kept.
- If two copies of the engine start together (Render overlaps the old and the new one during a deploy), one waits for the other, so nothing is loaded twice.
- If Neon was asleep, the engine retries for up to half a minute before giving up, so a cold database does not break a deploy.
- Anything that was in flight when the old engine stopped is tidied up: alerts still marked active are closed (a real storm is detected again within a minute and people are re-notified) and messages that were never sent are marked failed with the reason, instead of looking pending forever.

## Check that it is working

- **Render logs** (minchu-engine, Logs) show a line like
  `Database ready: postgresql · postgresql+psycopg://user:***@ep-...neon.tech/neondb · 1490 villages · 3 people registered · persistent: data survives restarts`.
  If it says `EPHEMERAL ... SQLite file`, the `DATABASE_URL` is missing or empty.
- **`/api/health`** returns `{"ok": true, ...}`.
- **`/api/config`** has a `database` entry under `integrations`, and the website's **Settings** page shows it as on and persistent.
- **From your computer**, to see the row counts without starting the engine:
  ```bash
  cd engine
  # set DATABASE_URL to the Neon string first (in PowerShell: $env:DATABASE_URL = "postgresql://...")
  python -m scripts.db_check
  ```
  It prints the server version, whether data persists, and how many rows each table has. It never prints the password.
- **The real test:** register someone, open Render, press **Manual Deploy**, and check they are still there afterwards.

## Back up and reset

**Back up** (needs the PostgreSQL client tools, `pg_dump`; use the *direct* connection string, not the pooled one):
```bash
pg_dump "postgresql://user:password@host/neondb?sslmode=require" --no-owner -f minchu-backup.sql
```
Neon also keeps a short history you can restore from in its dashboard (Branches or Backup & Restore, depending on plan).

**Restore** into an empty database:
```bash
psql "postgresql://user:password@host/neondb?sslmode=require" -f minchu-backup.sql
```

**Reset to a clean slate** (deletes every registration; the 1,490 villages are loaded again on the next boot). In Neon's **SQL Editor** run:
```sql
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
```
then restart the engine in Render.

## Running the tests on Postgres (optional, for developers)

The test suite writes fake people and alerts, so it only runs on a database whose **name contains "test"**. It refuses anything else, on purpose, so it can never touch your real data. Create a second database called `minchu_test` in the same Neon project (Neon console, Databases), then:
```bash
cd engine
MINCHU_TEST_DATABASE_URL="postgresql://user:password@host/minchu_test?sslmode=require" python -m pytest -q
```
Without that variable the suite runs on a temporary SQLite file, exactly as before.

## Limits, honestly

- **Neon's free plan is small and can change.** About 0.5 GB of storage per project (plenty: the village list is a megabyte or two and a registration is a few hundred bytes) and a monthly allowance of compute hours. Check **neon.tech/pricing** for today's numbers.
- **It sleeps when idle.** After about 5 minutes without queries Neon pauses the database. The first request afterwards waits a second or two while it wakes. The engine is built to cope with this (it reconnects and retries), but the very first page load after a quiet period can feel slow.
- **A heavy moment is slower than on a local file.** When a storm reaches many villages in the same minute, the engine writes an alert for each village one at a time, over a thousand small database calls. That is a few seconds on a local file and noticeably longer over a network. A database in the same region as the engine (Singapore) keeps it acceptable; a faraway one does not. Fewer, larger writes are a planned engine improvement.
- **Supabase** also gives a free Postgres, but it **pauses free projects after a week of inactivity** and then needs a manual restart in its dashboard, which is a bad surprise before a demo. That is why this guide recommends Neon. If you do use Supabase, copy the *Session pooler* or *Direct* connection string from Project Settings, then Database.
- **Render's own free Postgres** is deleted after a short trial period. Do not use it for data you want to keep.
- **This is not a medical-grade or highly available setup.** One free database, one engine. For a real rollout use a paid plan with backups.
