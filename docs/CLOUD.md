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
2. Open **SQL Editor** and run, in this order, the contents of:
   1. `supabase/schema.sql` – tables, triggers, row-level security;
   2. `supabase/functions.sql` – the functions the app calls;
   3. `supabase/grants.sql` – what signed-in and signed-out clients may call.

   All three can be re-run after an upgrade of the app.

   A project created before backlog item 9 (rations) must also run
   `supabase/migrations/0002_rations.sql` once (idempotent: it adds the four
   ration columns to `feed_items`); a phone with a ration gets "unknown
   columns" rejections on push until it is applied.
3. **Authentication → Providers → Email**: enabled. Turn off "Confirm email"
   if you want first sign-in to be a single step.
4. **Authentication → Email Templates → Magic Link**: make sure the body
   contains `{{ .Token }}` so the 6-digit code is sent (the app never uses the
   link).
5. **Project Settings → API**: copy the Project URL and the `anon` public key.
6. In Vercel, **Project → Settings → Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | the Project URL |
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

## Not included

- Photos are not synced (same as file backups).
- Fine-grained permissions beyond owner and worker (for example a
  read-only accountant) are not planned.
- Merging two edits of the same record: the later edit replaces the earlier
  one in full. Records are logs, so this is rare in practice.
- Realtime push: phones notice each other's changes at the next sync, not
  instantly.
