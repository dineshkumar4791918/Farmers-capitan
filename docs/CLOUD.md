# Cloud backup setup

Cloud backup is optional. Without it the app works fully offline and backs up
to a file. With it, a signed-in farmer keeps a copy of the farm online, can
restore it on a new phone, and can hold several farms in one account and open
any of them on a phone.

It uses [Supabase](https://supabase.com) (free tier is enough): email one-time
code sign-in and one Postgres table protected by row-level security.

## One-time setup

1. Create a Supabase project.
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, run it.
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

7. Redeploy. The **More → Cloud backup** screen now shows the sign-in form.

For local development put the same two lines in a `.env.local` file.

## How it behaves

- **Sign in** with an email address; a 6-digit code arrives by email.
- **Upload** stores the whole farm as one JSON document. With "upload
  automatically" on, the app uploads about 20 seconds after the last change,
  and again when the phone comes back online.
- **Two phones, one farm.** Each upload only lands if the cloud copy is the
  one this phone last saw. If another phone uploaded in between, the app shows
  a conflict and the farmer chooses: download the other phone's copy, or
  overwrite it. Nothing is merged silently.
- **Several farms.** Every farm in the account is listed; "Open on this phone"
  replaces the local data with that farm. Upload first if the phone has
  changes.
- **Delete from cloud** removes that farm's copy from the account only.

## Not included

- Farm workers with limited access. That needs row-level sync of individual
  records rather than one document per farm, and roles. Planned as a later
  phase.
- Photos are not part of the uploaded document (same as file backups).
