-- =============================================================================
-- Migration 0035: Idempotent transaction creation
--
-- create_transaction_with_balance_update minted a fresh row id on every call
-- (0021), so a lost HTTP response followed by a user tapping Save again
-- created a duplicate transaction and moved the bank balance twice. The
-- wallet RPC already solves this with p_request_id (0011); this gives the
-- regular transaction RPC the same contract:
--
--   * when p_request_id is supplied it doubles as the row's primary key;
--   * a retry whose request id already exists returns the committed row
--     without inserting again or moving any balance;
--   * a concurrent retry that loses the insert race recovers the same way
--     (scoped to this request id only — any other unique violation re-raises);
--   * the old 10-parameter signature is DROPPED rather than overloaded, so
--     callers that omit p_request_id keep resolving against the new
--     function's defaults instead of hitting PostgREST ambiguity.
--
-- APPLY BEFORE deploying the client build that sends p_request_id: PostgREST
-- rejects unknown named arguments (PGRST202), so an old schema would break
-- the new client. The reverse order (migration first) is safe — the new
-- parameter has a default, so older clients keep working unchanged.
-- =============================================================================

drop function if exists public.create_transaction_with_balance_update(uuid, numeric, text, date, uuid, text, text, uuid, text, uuid);

create or replace function public.create_transaction_with_balance_update(
  p_owner_id uuid,
  p_amount numeric,
  p_direction text,
  p_occurred_on date,
  p_category_id uuid default null,
  p_notes text default null,
  p_source text default 'manual',
  p_source_ref_id uuid default null,
  p_payment_mode text default 'cash',
  p_bank_account_id uuid default null,
  p_request_id uuid default null
)
returns setof public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  new_tx_id uuid := coalesce(p_request_id, gen_random_uuid());
  delta numeric(14,2);
  existing_tx public.transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  if p_owner_id <> auth.uid() then
    raise exception 'Cannot create transaction for another user.' using errcode = 'P0001';
  end if;

  perform set_config('rupa.tx_bank_rpc', 'on', true);

  -- Idempotent replay: an earlier attempt committed but its response was
  -- lost. Return the row as-is — no second insert, no second balance move.
  if p_request_id is not null then
    select * into existing_tx
    from public.transactions
    where id = new_tx_id;

    if found then
      if existing_tx.owner_id <> auth.uid() then
        raise exception 'Transaction request id is already in use.' using errcode = 'P0001';
      end if;
      return query
      select * from public.transactions where id = new_tx_id;
      return;
    end if;
  end if;

  begin
    -- Insert the transaction row.
    insert into public.transactions (
      id, owner_id, occurred_on, amount, direction, category_id, notes,
      source, source_ref_id, payment_mode, bank_account_id
    ) values (
      new_tx_id, p_owner_id, coalesce(p_occurred_on, current_date),
      round(p_amount, 2), p_direction, p_category_id,
      nullif(trim(coalesce(p_notes, '')), ''),
      p_source, p_source_ref_id, p_payment_mode, p_bank_account_id
    );
  exception
    when unique_violation then
      -- A concurrent retry with the same request id committed first. Only
      -- recover when that request id row is genuinely ours; every other
      -- unique violation (e.g. the wallet ledger index) re-raises.
      select * into existing_tx
      from public.transactions
      where id = new_tx_id;

      if found and existing_tx.owner_id = auth.uid() then
        return query
        select * from public.transactions where id = new_tx_id;
        return;
      end if;
      raise;
  end;

  -- If bank-mode, update the linked bank account balance in the same transaction.
  if p_payment_mode = 'bank' and p_bank_account_id is not null then
    delta := round(p_amount, 2);

    -- Lock the bank account row to prevent concurrent balance races.
    perform id
    from public.bank_accounts
    where id = p_bank_account_id and owner_id = p_owner_id
    for update;

    -- Prevent overdraft on bank debits: you cannot spend more than you have.
    if p_direction = 'out' then
      perform id
      from public.bank_accounts
      where id = p_bank_account_id and owner_id = p_owner_id
        and balance >= delta;

      if not found then
        raise exception 'Insufficient balance in the selected bank account.' using errcode = 'P0001';
      end if;
    end if;

    if p_direction = 'in' then
      update public.bank_accounts
      set balance = balance + delta
      where id = p_bank_account_id and owner_id = p_owner_id;
    else
      update public.bank_accounts
      set balance = balance - delta
      where id = p_bank_account_id and owner_id = p_owner_id;
    end if;
  end if;

  return query
  select * from public.transactions where id = new_tx_id;
end;
$$;

grant execute on function public.create_transaction_with_balance_update(uuid, numeric, text, date, uuid, text, text, uuid, text, uuid, uuid) to authenticated;

revoke execute on function public.create_transaction_with_balance_update(uuid, numeric, text, date, uuid, text, text, uuid, text, uuid, uuid) from public, anon;
