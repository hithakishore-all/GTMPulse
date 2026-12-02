# Set up Postgres (live mode)

Live mode stores runs, decisions, hand-offs and the audit trail in Postgres 14 or newer. You need two connection strings: an **owner** string, used only for setup and engine runs, and an **app** string for the least-privilege `gtm_pulse_app` login that the running app uses.

## 1. Pick a Postgres

| Option | Cost | Good for | Notes |
| --- | --- | --- | --- |
| [Neon](https://neon.tech) | Free tier | Quickest hosted option | Copy the connection string from the dashboard; it ends with `?sslmode=require` |
| [Supabase](https://supabase.com) | Free tier | Hosted, with a SQL editor | Project Settings → Database → Connection string (URI). Add `?sslmode=require` |
| [Postgres.app](https://postgresapp.com) (Mac) | Free | Local | Owner string: `postgresql://<your-mac-user>@localhost:5432/postgres` |
| Docker | Free | Local | `docker run -d --name pulse-pg -e POSTGRES_PASSWORD=<choose one> -p 5432:5432 postgres:16` |

Create a database for the demo, or use the default `postgres` database. Everything lives in one schema, `gtm_pulse`.

## 2. Put the owner string in `app/.env`

```bash
cd app
cp .env.example .env
```

Open `app/.env` in a text editor and paste your owner string after `GTM_PULSE_ADMIN_DATABASE_URL=`. Leave `DATABASE_URL` empty for now.

Tip (Mac): copy the string, then run `pbpaste | head -c 20; echo` to check you copied the right thing without printing the whole secret.

## 3. Create the schema, load the data and the app role

```bash
npm run db:setup -- --app-role
```

This runs `postgres/01_schema.sql`, `02_views.sql`, `03_seed.sql` and `04_app_role.sql` through Node (you don't need `psql`), then builds the first engine run. It's safe to re-run. `03_seed.sql` replaces the inputs inside a transaction, and an unchanged run is skipped.

## 4. Build a run (whenever inputs change)

```bash
npm run engine
```

This reads the inputs in source order, runs the engine and writes the run, its signals and its audit events in one transaction. The same inputs always give the same run ID.

## 5. Give the app role a password and switch to live

The `gtm_pulse_app` role is created **without a password**. Set one yourself, so it never passes through anyone else:

```bash
psql "<your owner connection string>" -c "\password gtm_pulse_app"
```

No `psql`? Run `ALTER ROLE gtm_pulse_app PASSWORD '...'` in your provider's SQL editor (Neon or Supabase) while signed in as the owner.

Then set `DATABASE_URL` in `app/.env`. It's the owner string with the user and password swapped:

```
DATABASE_URL=postgresql://gtm_pulse_app:<the password you chose>@<host>/<database>?sslmode=require
```

## 6. Start live

```bash
npm start
```

The log should say `live mode · web console on http://127.0.0.1:3000`, and the console's top tag should say **Live: Postgres**.

## 7. Check it

```bash
npm run db:check
```

Every row should say `ok`, and the latest run should match `fixtures/run.json`.

## Refresh on a schedule (optional)

To rebuild the run every morning at 6:00, run `crontab -e` and add:

```
0 6 * * * cd /path/to/GTMPulse/app && /usr/bin/env npm run engine >> /tmp/gtm-pulse-engine.log 2>&1
```

## Remove everything

```sql
DROP SCHEMA gtm_pulse CASCADE;
DROP ROLE gtm_pulse_app;  -- only if no other database on this server uses it
```

Then clear `DATABASE_URL` and `GTM_PULSE_ADMIN_DATABASE_URL` in `app/.env`.
