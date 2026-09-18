-- Migration 0012: standing crops (docs/PRODUCT_PLAN.md item 16).
--
-- A coconut palm is not a season. It is planted once, bears for forty years, is harvested in
-- rounds every 45 to 60 days and is eventually felled — which is a dairy cow, not a broiler lot.
-- So it reuses the two tables the app already has for exactly that choice: count the grove as a
-- whole (a batch with kind 'grove') or tag the palms you want to watch (an animal with kind
-- 'tree'), the same choice a farmer already makes between a flock and a named goat.
--
-- Five columns and nothing else:
--   animals.kind / crop_type_id / bearing_from   a tagged palm, its crop and the day it started bearing
--   batches.bearing_from                          the same for a grove counted as a whole
--   crop_types.grades                             nuts, tender nuts and copra sell differently
--   output_logs.grade                             which of them a harvest was
--
-- None of it is money, so a worker receives all of it and logs a harvest round as they always
-- have. push_changes / pull_changes read the column list from information_schema, so adding the
-- columns is the whole change; no function needs touching. Idempotent.

alter table public.animals add column if not exists kind text;
alter table public.animals add column if not exists crop_type_id text;
alter table public.animals add column if not exists bearing_from text;

alter table public.batches add column if not exists bearing_from text;

alter table public.crop_types add column if not exists grades jsonb;

alter table public.output_logs add column if not exists grade text;
