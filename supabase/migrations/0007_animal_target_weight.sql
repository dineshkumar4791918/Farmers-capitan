-- Migration 0007: animals.target_weight_kg (backlog item 12, "Entry weight").
--
-- An optional sale target in kg live weight, set on the animal form. The animal page shows
-- progress towards it and the date it is reached at the current daily gain. It is not money,
-- so it is absent from money_columns() and a worker's phone receives it like any other column.
-- push_changes / pull_changes read the column list from information_schema, so adding the
-- column is all that is needed. Idempotent.

alter table public.animals add column if not exists target_weight_kg double precision;
