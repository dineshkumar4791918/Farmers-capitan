-- Migration 0013: fodder and the loop (docs/PRODUCT_PLAN.md item 17).
--
-- Grass the farm grows for its own goats was free until now, and the plot's costs vanished
-- into farm expenses, so neither half of the ledger could say whether growing beats buying.
-- The loop closes with one column: which feed item a fodder crop's cuttings go into. A cutting
-- fed rather than sold is then read as a purchase of that item at the lot's cost per kilo, on
-- the owner's phone, from the lot's inputs and expenses — nothing is stored, and a worker who
-- logs the cutting holds neither the expenses nor the price. Idempotent.

alter table public.crop_types add column if not exists feed_item_id text;
