-- Migration 0018: the owner's note to the workers (docs/REDESIGN.md, the worker rule set).
--
-- One short text on the farm row, written by an owner in Settings and shown at the top of
-- Home and every list page on a worker's phone: "Goat shed gets the new concentrate from
-- Monday", "Vet comes Thursday". It is not money, so a worker receives it as they receive the
-- farm's name; a worker cannot write it, because a worker may not write the farms table at all
-- (worker_writable_tables). push_changes and pull_changes read the column list from
-- information_schema, so the column needs nothing beyond being added. Idempotent.

alter table public.farms add column if not exists note text;
