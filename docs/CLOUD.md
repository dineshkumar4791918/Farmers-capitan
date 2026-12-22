# Cloud sync setup

**Status (2026-09-16): configured.** The production app is wired to the Supabase
project `farmers-captain` (ref `evzclzpdpyeydxjzylnq`, region ap-south-1) through
`.env.production`, which Vite reads at build time. The three SQL files below were
applied as migrations and verified live: a worker's pull carries no money column
and no expenses or purchases table, a worker's push of a price is refused, and
direct table reads by a worker return no rows under row-level security.

Email: a custom SMTP sender is configured (Supabase only allows template edits
with custom SMTP). The sign-in email template lives in
`supabase/email/magic-link.html`; paste it into **Authentication → Email
Templates**, into BOTH **Magic Link** and **Confirm signup** (a new address gets
the signup template on its first sign-in), with the subject
`{{ .Token }} is your Farmers Captain sign-in code`. It carries the 6-digit code
in English and Tamil; the app never uses the link. Brevo note: keep Brevo's
"Authorized IPs" security setting off, or sends fail with `525 Unauthorized IP
address` because Supabase's outbound addresses change.

## Deliverability

Sign-in codes are useless if they land in spam or arrive late. Four things keep
them arriving:

1. **Authenticate a sending domain in Brevo** (Senders & IP → Domains → Add a
   domain, then add the DKIM record it shows you at your DNS host). Add a
   **DMARC** record too: `_dmarc.yourdomain` TXT
   `v=DMARC1; p=quarantine; rua=mailto:postmaster@yourdomain` (start with
   `p=none` if you want to watch the reports first). Brevo's domain page shows
   green ticks once the DNS has propagated, usually within an hour.
2. **Send from that domain**, for example `codes@yourdomain` with the sender
   name "Farmers Captain", and put the same address in Supabase
   **Authentication → SMTP Settings → Sender email**. Do not send from a Gmail
   or Outlook address: Gmail treats a bare, freshly created sender with no DKIM
   or DMARC that suddenly sends bursts of near identical one-code emails as a
   phishing pattern and quarantines it, and a `From:` at gmail.com fails
   Gmail's own DMARC policy when Brevo sends it.
3. **Warm up gently.** A new domain that sends dozens of similar emails on day
   one looks like a bot. Invite a handful of workers first, ask them to mark
   the code email "Not spam" once, and reputation follows.
4. **Raise Supabase's email rate limit.** The built-in mailer allows only a few
   auth emails per hour, which three workers retrying a code exceed the first
   morning. With custom SMTP enabled go to **Authentication → Rate Limits →
   Rate limit for sending emails** and set it to about 60 per hour (the free
   tier allows this once the SMTP is your own). Keep **Authentication →
   Providers → Email → OTP expiry** at 3600 s or less.

If a code still does not arrive, check Brevo **Statistics → Email → Logs** for
the address: "soft bounce" or "blocked" is the sender's problem; "delivered"
means the mailbox filtered it and the user should search spam for the subject.

Cloud sync is optional. Without it the app works fully offline and backs up to a
file. With it, the owner and the farm's workers use the same farm from several
phones: every phone keeps its full local database, works offline, and exchanges
changed records with the server whenever it is online. A worker never receives a
price, cost or profit figure; that rule is enforced on the server, not only
hidden in the app.

It uses [Supabase](https://supabase.com) (free tier is enough): email one-time
code sign-in and a Postgres database whose tables mirror the app's local tables.
The design is in `docs/SYNC_DESIGN.md`.

## One-time setup

1. Create a Supabase project.
2. Apply the migrations in `supabase/migrations/` in file-name order, each
   once: `0001_initial.sql` (tables, triggers, row-level security, the
   functions the app calls, the role grants), then `0002_rations`,
   `0003_health_schedules`, `0004_delete_wins`, `0005_ping`,
   `0006_create_farm_health_schedules`, and whatever comes after. Either paste
   each file into **SQL Editor** or apply it as a named migration (the
   `farmers-captain` project has them recorded as `farmers_captain_*`). All
   are idempotent.

   **Migrations are the single source of truth for the cloud schema.**
   `supabase/schema.sql`, `functions.sql` and `grants.sql` are a readable
   snapshot of the database the migrations build (tables, functions, grants);
   `src/sync/sql.test.ts` brings up one PGlite database from the migrations
   alone and one from the three files and fails when they differ in any
   column, constraint, index, trigger, policy, function body or grant. The
   rule for a schema change: add a new numbered migration, update the
   snapshot files, and let the test confirm the two agree. Never edit an
   applied migration. Running the three snapshot files on a fresh project
   gives the same database, minus the recorded history.

   Where the live project stands: `0001`–`0005` are applied. `0006` only
   records the `create_farm` body that `0003` asked to be applied by
   re-running `functions.sql`; applying it changes nothing if that was done,
   and it is safe to apply either way.

3. **Authentication → Providers → Email**: enabled. Turn off "Confirm email"
   if you want first sign-in to be a single step.
4. **Authentication → Email Templates → Magic Link**: make sure the body
   contains `{{ .Token }}` so the 6-digit code is sent (the app never uses the
   link).
5. **Project Settings → API**: copy the Project URL and the `anon` public key.
6. In Vercel, **Project → Settings → Environment Variables**, add:

   | Name                     | Value               |
   | ------------------------ | ------------------- |
   | `VITE_SUPABASE_URL`      | the Project URL     |
   | `VITE_SUPABASE_ANON_KEY` | the anon public key |

7. Redeploy. The **More → Cloud** screen now shows the sign-in form.

For local development put the same two lines in a `.env.local` file.

### Upgrading from the phase-3 cloud backup

`schema.sql` keeps the old `farm_backups` table so phones still running the
one-document backup keep working until they update. It is deprecated: the new
app does not read or write it. Drop it once every phone has updated.

## How it behaves

- **Sign in** with an email address; a 6-digit code arrives by email. Any
  invite waiting for that address is accepted automatically.
- **Upload this farm.** The first time an owner signs in with a farm already on
  the phone, the farm is created in the account and every record is pushed.
- **Sync** runs in the background: on start, every few minutes, shortly after a
  change, and when the phone comes back online. Changed records go up, changed
  records come down; when the same record was edited on two phones the later
  edit wins. Deletions are kept as "deleted" markers so they reach every phone.
- **Members.** The owner invites a worker by email (More → Cloud → Members) and
  can remove them later. A worker can log feed, weights, outputs, health
  events, batch counts and pen moves, and can edit only what they logged. A
  worker cannot delete records, and never receives purchase prices, sale
  prices, feed purchases, expenses, market rates or any cost figure: the
  server removes those columns before answering a worker and refuses any
  write that contains them.
- **Delete from cloud** (owner only) removes the farm and every record, member
  and invite from the account.

## What the server enforces

The app never reads the tables directly; it calls SQL functions
(`pull_changes`, `push_changes`, `create_farm`, `invite_member`,
`accept_invites`, `my_farms`, `list_members`, `remove_member`, `delete_farm`).
Each function checks the caller's membership and role. The tables also carry
row-level security so that even a direct query only ever shows an owner their
own farms. `src/sync/sql.test.ts` runs the real SQL in an embedded Postgres and
checks these rules on every test run.

> **Applying a migration: do not paste it into the dashboard SQL editor.** The
> editor scans submitted SQL for new tables so it can offer to enable row-level
> security on them, and `select ... into <var>` inside a PL/pgSQL body looks to
> it exactly like `SELECT ... INTO <table>`, which does create a table. It then
> splices `ALTER TABLE <var> ENABLE ROW LEVEL SECURITY` into the middle of the
> function body and the statement fails with `unterminated dollar-quoted
string`. Use `psql "$SUPABASE_DB_URL" -f supabase/migrations/<file>.sql`, or
> the Supabase CLI, or the management API — all three send the file verbatim.

**Quotas** (`supabase/migrations/0008_quotas.sql`, proved in
`src/sync/quotas.test.ts`). Signing in creates an account for any email that
asks — which is exactly what makes an invited worker's first sign-in work — and
the publishable key ships in the bundle, so anyone who finds the app can reach
`create_farm` and `push_changes`. Three ceilings stop one of them filling a
500 MB project:

|                         | limit               | what happens at it                                                                                          |
| ----------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------- |
| `max_farms_per_owner()` | 3 farms per account | `create_farm` refuses; the app says so                                                                      |
| `max_rows_per_farm()`   | 250 000 synced rows | new rows are rejected with `farm is full`; **edits and deletes still apply**, so the farm can be cleaned up |
| `max_pending_invites()` | 50 outstanding      | `invite_member` refuses                                                                                     |

They are abuse ceilings, not product limits: a real smallholding with three
years of daily logs is around 50 000 rows, and `farm_usage()` warns the owner
on the Cloud screen from four fifths of the row ceiling. What they do **not**
limit is how many accounts exist; that is Supabase's own auth rate limiting,
and an allowlist in `create_farm` if it is ever needed.

**Crops** (`supabase/migrations/0011_crops.sql`, proved in `src/sync/sql.test.ts`). Adds
the `crop_types` table — the crops a farm grows, with the same trigger, pull index,
row-level security and grants as every other synced table — and the columns that make a plot
a pen with an area, a season a batch with a crop type, an input a feed item with a category
and a harvest an output log in the crop's own unit. None of it is money, so a worker receives
all of it; `crop_types` is not worker-writable, because a worker logs a harvest and does not
define a crop. Apply it before a phone running this version syncs, or its crop rows are
rejected with `unknown columns`.

**Standing crops** (`supabase/migrations/0012_standing_crops.sql`, proved in
`src/sync/sql.test.ts`). Five columns and no new table: a tagged tree is an animal
(`animals.kind`, `crop_type_id`, `bearing_from`), a grove is a batch
(`batches.bearing_from`), and a crop that sells more than one way carries its grades
(`crop_types.grades`) which a harvest names (`output_logs.grade`). None of it is money, so a
worker receives all of it and logs a harvest round as they always have.

**Fodder** (`supabase/migrations/0013_fodder.sql`, proved in `src/sync/sql.test.ts`). One
column: `crop_types.feed_item_id`, the feed item a fodder crop's cuttings go into. The purchase
a fed-back cutting becomes is worked out on the owner's phone and never written to the cloud,
so there is nothing here for a worker to be kept from: they push the cutting as a harvest
without a price and receive no purchases, as before. Apply it before a phone running this
version syncs, or a crop type with the link is rejected with `unknown columns`.

**Spoilage** (`supabase/migrations/0014_spoilage.sql`). One column, `feed_logs.wasted`: feed
that spoiled or was thrown away. Not money; a worker writes it like any feed log.

**Leaving, and pulling in pages** (`supabase/migrations/0015_leave_and_paged_pull.sql`,
proved in `src/sync/sql.test.ts`). `leave_farm` lets a member give up their own membership,
and refuses the only owner; `pull_changes` gains a page size and a per-table cursor, and the
old two-argument call is unchanged. Apply it before a phone on this version syncs: the phone
asks for pages, and a server without the new signature refuses the call.

**Referential checks** (`supabase/migrations/0016_referential_checks.sql`, proved in
`src/sync/sql.test.ts`). `push_changes` refuses a new log row whose target, feed item, batch
or pen is missing or deleted in the farm, with reason `missing reference: <table>/<id>`; edits
still land. The phone drops a refused row.

**Photos** (`supabase/migrations/0017_photos.sql`). `animals.photo_at`, and a private Storage
bucket `photos` with policies: any member of a farm reads its photos, only owners write them,
paths are `<farm id>/<animal id>`. The bucket and policies are created only where the storage
schema exists, which on Supabase it does; the PGlite tests skip them.

**The owner's note** (`supabase/migrations/0018_owner_note.sql`). One column, `farms.note`:
the owner's note to the workers, shown at the top of a worker's screens. Not money; a
worker receives it and cannot write it, because a worker may not write `farms` at all.

**Products** (`supabase/migrations/0019_products.sql`, proved in `src/sync/sql.test.ts`).
Two tables, `products` and `product_logs`, and the column `farms.makes_products`; the money
columns join `money_columns()`, `product_logs` joins `worker_writable_tables()` and the
referential check, and `create_farm` carries the switch and the owner's note, which it dropped
before. Idempotent. **The owner applies it to Supabase before the build that uses it is
deployed**, which with `main` deploying on push means before the branch is merged: a phone on
the new build pushes two tables an old database does not have.

**Crash reports** (`supabase/migrations/0009_error_reports.sql`). Off until a
farmer switches them on in More → Privacy. `report_error()` is the only way in:
members only, every field truncated, 20 entries a call and 100 a day per user.
Rows are deleted after 30 days by `purge_error_reports()`, which the nightly
backup job calls, and with the farm when the farm goes. Only the farm's owner
can read them: `select at, version, screen, message from public.error_reports
order by received_at desc limit 50` in the SQL editor.

## Keeping the free project alive and backed up

The project is on Supabase's free tier: **paused after seven days without API
activity**, **no managed backups**. Two GitHub Actions workflows (**Actions**
tab) cover both; a red run is GitHub's email to the owner that something is wrong.

- **Keep Supabase awake** (`.github/workflows/keepalive.yml`): daily, sends
  one call to `public.ping()` (`/rest/v1/rpc/ping`, the only function a
  signed-out client may run) and one to `/auth/v1/health` with the publishable
  key from `.env.production` (no secret needed); fails unless both answer 200.
- **Nightly database backup** (`.github/workflows/backup.yml`): at 02:30 IST,
  installs `pg_dump` 17 (the project's Postgres major), dumps the `public`
  schema (tables, rows, policies, triggers, functions) and the rows of
  `auth.users` (ids and emails, so memberships survive a restore), checks both
  with `pg_restore --list`, writes the account ids and emails alongside as a
  two-column `-auth-users.csv`, **encrypts everything** with `BACKUP_PASSPHRASE`
  (AES-256), and keeps them 30 days as the run's artifact
  `farmers-captain-db-<date>`. Not backed up: sessions, auth settings, email
  templates, SMTP and rate limits (all in the dashboard).
- **Restore the backup into an empty Postgres** (the second job of the same
  workflow): decrypts what was just uploaded, loads it into a fresh Postgres 17
  and checks the app came back — the tables, the policies, every function by
  name, that not one table lost row-level security, and that the restored
  database answers `pull_changes` for a real owner. A backup nobody has
  restored is a hope; this is the thing that makes it a backup.

**One-time: add two secrets.** In the Supabase dashboard click **Connect** (top
bar), choose **Session pooler**, copy the connection string and replace
`[YOUR-PASSWORD]` with the database password (Project Settings → Database →
Reset if forgotten). In GitHub go to **Settings → Secrets and variables →
Actions → New repository secret**, name `SUPABASE_DB_URL`, paste, save. Never
commit it.

Then a second one, `BACKUP_PASSPHRASE`: `openssl rand -base64 32`. The dump
holds every farm's records and the email address of every account, so it is not
uploaded in the clear, and the job refuses to run without this rather than
doing so quietly. **Keep a copy somewhere other than this repository** — a
password manager, written down at home. Without it the archives cannot be read,
and nobody can reset it for you.

The backup fails with a clear message until both secrets exist.

**Run by hand:** Actions → the workflow → **Run workflow**. Do it once after
adding the secret and check the run is green with the artifact listed at the
bottom of its page. GitHub disables schedules in a repository with no commits
for 60 days; a push or a manual run re-enables them.

**If the project has paused anyway** (keepalive red, app cannot reach the
cloud): Supabase dashboard → the project → **Restore project**, wait a few
minutes, then run the keepalive workflow by hand until it is green. Phones
catch up at their next sync; nothing on a phone is lost. A project left paused
for 90 days is deleted, which is what the nightly dump is for.

**Restore a dump into a fresh project** (the same steps repair a damaged one):

1. Download the artifact from the run page, unzip it, and decrypt each file:
   `gpg --batch --passphrase "$BACKUP_PASSPHRASE" -o farmers-captain-<date>.dump
-d farmers-captain-<date>.dump.gpg` (and the same for the `-auth-users` file).
   Create the project (region ap-south-1), apply `supabase/migrations/*.sql` in
   order once so the `public` schema and extensions exist, and copy its Session
   pooler string into `NEW_DB_URL`.

   Three files come out: the `public` schema, the full `auth.users` dump, and a
   two-column `-auth-users.csv` of ids and emails. Use the full dump here — it
   restores the accounts as they were, which is what keeps every membership
   pointing at the right person. The CSV is what the nightly restore drill uses
   (a throwaway Postgres has no real `auth.users` for the full dump to land in)
   and what you would re-point memberships from by hand if the full dump were
   ever missing.

2. Users first, so the ids that `farm_members.user_id` and `created_by` point
   at exist: `pg_restore --data-only --no-owner --dbname "$NEW_DB_URL"
farmers-captain-<date>-auth-users.dump`.
3. Data: `pg_restore --clean --if-exists --no-owner --dbname "$NEW_DB_URL"
farmers-captain-<date>.dump`. "does not exist, skipping" notices are fine.
   Restoring into a database that has never been touched instead? The dump
   carries `create schema public` and every new database already has one, so
   run `drop schema if exists public cascade` first or the restore stops on its
   first statement. (This is why step 1 applies the migrations: the `--clean`
   above then has something to clean.)
4. Re-run `supabase/functions.sql` and `supabase/grants.sql` (the readable
   snapshot; the dump carries no grants) in the SQL editor, then redo the
   dashboard settings in "One-time setup" and the email template above.
5. Put the new project's URL and publishable key in `.env.production`, commit,
   and let Vercel deploy. Add the secret again for the new project.

Every phone keeps working: rows carry the same ids on phone and server, so the
next sync simply continues. Sessions are not restored: every user signs in
again with an emailed code and lands in the same farms, because their
`auth.users` row, same id, came back in step 2. If the backup run warned that
`auth.users` could not be dumped, that file is missing: each user gets a new id
at sign-in and sees no farm until the owner re-points them in the SQL editor:
`update public.farm_members set user_id = '<new id from Authentication →
Users>' where user_id = '<old id in the row>'`.

## Not included

- Fine-grained permissions beyond owner and worker (for example a
  read-only accountant) are not planned.
- Merging two edits of the same record: the later edit replaces the earlier
  one in full. Records are logs, so this is rare in practice.
- Realtime push: phones notice each other's changes at the next sync, not
  instantly.
