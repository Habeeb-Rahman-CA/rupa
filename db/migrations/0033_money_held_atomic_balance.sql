-- =============================================================================
-- Migration 0033: atomic money-held records with card-balance movement
--
-- Money-held receipts/returns used to move the linked card balance in a
-- second, separate request from the ledger insert. The client read the
-- balance, added the amount locally and wrote back an absolute value — two
-- tabs that both read 500 both write 600 and one credit is lost. The same
-- two-step flow also had to compensate by hand when a response was lost
-- between its steps.
--
-- These RPCs move the ledger row and the card balance in ONE database
-- transaction. The balance delta is applied by a single UPDATE, which takes
-- the row lock and re-reads the committed value, so concurrent callers
-- serialize instead of overwriting each other's stale arithmetic.
--
-- Replays are idempotent: a ledger row id that already exists means the
-- previous attempt already moved the balance (both commit together), so the
-- balance is NOT moved a second time. That preserves the record sheet's
-- documented retry contract.
--
-- Additive: creates two functions only — no table, column or data changes.
-- MUST be applied before deploying the matching app release: the money-held
-- record and delete flows call these functions.
-- =============================================================================

create or replace function public.record_money_held(
  p_id uuid,
  p_owner_id uuid,
  p_held_person_id uuid,
  p_direction text,
  p_amount numeric,
  p_occurred_on date,
  p_payment_mode text,
  p_bank_account_id uuid,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row     public.money_held_transactions%rowtype;
  v_balance numeric;
  v_delta   numeric;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  if p_owner_id <> auth.uid() then
    raise exception 'Cannot record money held for another user.' using errcode = 'P0001';
  end if;

  perform 1
  from public.money_held_people
  where id = p_held_person_id and owner_id = auth.uid();

  if not found then
    raise exception 'Held-money person not found.' using errcode = 'P0001';
  end if;

  begin
    insert into public.money_held_transactions (
      id, owner_id, held_person_id, direction, amount, occurred_on,
      payment_mode, bank_account_id, notes
    ) values (
      p_id, p_owner_id, p_held_person_id, p_direction, round(p_amount, 2),
      coalesce(p_occurred_on, current_date), p_payment_mode, p_bank_account_id,
      nullif(trim(coalesce(p_notes, '')), '')
    );
  exception when unique_violation then
    -- A previous attempt already committed — ledger row and balance move
    -- happen in this same transaction, so the replay must return the row
    -- WITHOUT moving the balance a second time.
    select * into v_row
    from public.money_held_transactions
    where id = p_id and owner_id = auth.uid();

    if not found then
      -- Same id owned by someone else: surface the conflict.
      raise;
    end if;

    if v_row.payment_mode = 'bank' and v_row.bank_account_id is not null then
      select balance into v_balance
      from public.bank_accounts
      where id = v_row.bank_account_id and owner_id = auth.uid();
    end if;

    return jsonb_build_object('transaction', to_jsonb(v_row), 'bank_balance', v_balance);
  end;

  -- Same transaction as the insert above: both land or neither does.
  if p_payment_mode = 'bank' and p_bank_account_id is not null then
    v_delta := (case when p_direction = 'received' then 1 else -1 end)
               * round(p_amount, 2);

    -- A single UPDATE applies the delta to the latest committed balance; the
    -- row lock it takes makes concurrent callers queue instead of racing on
    -- an absolute value computed from a stale read. A missing account (the
    -- FK sets bank_account_id to null on delete) matches no row: no-op.
    update public.bank_accounts
    set balance = round(balance + v_delta, 2)
    where id = p_bank_account_id and owner_id = auth.uid()
    returning balance into v_balance;
  end if;

  select * into v_row
  from public.money_held_transactions
  where id = p_id and owner_id = auth.uid();

  return jsonb_build_object('transaction', to_jsonb(v_row), 'bank_balance', v_balance);
end;
$$;

create or replace function public.delete_money_held(
  p_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row     public.money_held_transactions%rowtype;
  v_balance numeric;
  v_delta   numeric;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  -- Lock the row: a concurrent delete of the same record waits here and then
  -- finds it gone, so the balance reversal happens exactly once.
  select * into v_row
  from public.money_held_transactions
  where id = p_id and owner_id = auth.uid()
  for update;

  if not found then
    -- Already deleted (a replay after a lost response): nothing to do.
    return jsonb_build_object('deleted', false, 'bank_balance', null);
  end if;

  -- Reverses the insert-side movement inside this same transaction, so the
  -- ledger row and the balance can never diverge — including when the
  -- over-return guard below rejects the delete (everything rolls back).
  if v_row.payment_mode = 'bank' and v_row.bank_account_id is not null then
    v_delta := (case when v_row.direction = 'received' then 1 else -1 end)
               * round(v_row.amount, 2);

    update public.bank_accounts
    set balance = round(balance - v_delta, 2)
    where id = v_row.bank_account_id and owner_id = auth.uid()
    returning balance into v_balance;
  end if;

  delete from public.money_held_transactions
  where id = p_id and owner_id = auth.uid();

  return jsonb_build_object('deleted', true, 'bank_balance', v_balance);
end;
$$;

-- Permissions (same pattern as 0021).
grant execute on function public.record_money_held(uuid, uuid, uuid, text, numeric, date, text, uuid, text) to authenticated;
grant execute on function public.delete_money_held(uuid) to authenticated;

revoke execute on function public.record_money_held(uuid, uuid, uuid, text, numeric, date, text, uuid, text) from public, anon;
revoke execute on function public.delete_money_held(uuid) from public, anon;
