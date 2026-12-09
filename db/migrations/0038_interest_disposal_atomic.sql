-- =============================================================================
-- Migration 0038: atomic interest disposal with stage sync
--
-- recordDisposal previously inserted interest_disposals rows first, then called
-- syncEntryStage() for each affected entry. If a stage sync failed, disposal
-- rows were committed but entry stages were stale — inconsistent state.
--
-- This migration adds record_interest_disposal_batch(), a single RPC that
-- inserts all disposal rows and updates all affected entry stages inside one
-- database transaction. Either everything commits or nothing does.
-- =============================================================================

create or replace function public.record_interest_disposal_batch(
  p_allocations jsonb,
  p_occurred_on date default current_date,
  p_notes text default null,
  p_recipient text default null,
  p_purpose text default null
)
returns setof public.interest_disposals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid := auth.uid();
  v_recipient text := coalesce(nullif(trim(coalesce(p_recipient, '')), ''), 'Interest disposal');
  v_purpose   text := coalesce(nullif(trim(coalesce(p_purpose, '')), ''), 'Interest disposal');
begin
  if v_owner_id is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  if p_allocations is null or jsonb_array_length(p_allocations) = 0 then
    raise exception 'At least one disposal allocation is required.' using errcode = 'P0001';
  end if;

  -- Insert every disposal row in one statement; the whole RPC runs in a
  -- single transaction so a failure anywhere rolls back every insert.
  return query
  insert into public.interest_disposals (
    id, owner_id, entry_id, occurred_on, amount, recipient, purpose, notes,
    created_at, updated_at
  )
  select
    gen_random_uuid(),
    v_owner_id,
    (elem->>'entry_id')::uuid,
    coalesce(p_occurred_on, current_date),
    (elem->>'amount')::numeric,
    v_recipient,
    v_purpose,
    p_notes,
    now(),
    now()
  from jsonb_array_elements(p_allocations) as alloc(elem)
  returning *;

  -- Update the stage of every affected entry whose disposals now fully cover
  -- its amount. Runs in the same transaction as the inserts above.
  update public.interest_entries e
  set stage = 'disposed', updated_at = now()
  from (
    select entry_id, sum(amount) as total_disposed
    from public.interest_disposals
    where owner_id = v_owner_id
      and occurred_on = coalesce(p_occurred_on, current_date)
    group by entry_id
  ) d
  where e.id = d.entry_id
    and e.owner_id = v_owner_id
    and e.amount <= d.total_disposed
    and e.stage <> 'disposed';
end;
$$;

grant execute on function public.record_interest_disposal_batch(jsonb, date, text, text, text) to authenticated;
revoke execute on function public.record_interest_disposal_batch(jsonb, date, text, text, text) from public, anon;
