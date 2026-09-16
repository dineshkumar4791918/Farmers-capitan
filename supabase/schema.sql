-- Farmers Captain cloud backup. Run once in the Supabase SQL editor.
-- One row per (user, farm). The whole farm is stored as a JSON backup document.

create table if not exists public.farm_backups (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  farm_id    text        not null,
  name       text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, farm_id)
);

alter table public.farm_backups enable row level security;

create policy "own rows: select" on public.farm_backups
  for select using (auth.uid() = user_id);
create policy "own rows: insert" on public.farm_backups
  for insert with check (auth.uid() = user_id);
create policy "own rows: update" on public.farm_backups
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows: delete" on public.farm_backups
  for delete using (auth.uid() = user_id);

-- Authentication: in Supabase → Authentication → Providers enable Email, and under
-- Email templates make sure the "Magic Link" template includes {{ .Token }} so the
-- 6-digit code is sent. The app signs in with a one-time code, no password.
