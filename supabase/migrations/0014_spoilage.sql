-- Migration 0014: feed spoilage (docs/PRODUCT_PLAN.md, Deferred: ration preparation batches
-- and spoilage).
--
-- A soaked batch that went off, a sack the rain got to: feed the farm paid for that no animal
-- ate. One flag on the feed log. A wasted log draws the stock and lands its cost on the pen's
-- occupants, as the feed would have, but adds nothing to the kilos an animal is judged on, so
-- an FCR is not spoiled along with the feed. Not money, so a worker writes it as any feed log.
-- Idempotent.

alter table public.feed_logs add column if not exists wasted boolean;
