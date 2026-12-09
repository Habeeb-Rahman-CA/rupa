-- =============================================================================
-- Migration 0037: optimistic locking version column on wallets
--
-- Wallet balance updates (recharge/spend/delete) go through atomic RPCs that
-- lock the wallet row with FOR UPDATE and apply relative deltas
-- (balance = balance +/- amount). That serializes concurrent callers at the
-- database level, so no balance update is ever lost.
--
-- However, the client pre-validation in validateInput() reads the wallet
-- balance from local (possibly stale) state before calling the RPC. Two tabs
-- can both read balance ₹500, both pass validation, and one operation is then
-- rejected by the RPC with a stale-data error that the client has no way to
-- recover from.
--
-- Add a version column so the client can detect when a wallet row has changed
-- underneath it. The client sends the version it last read with each mutation;
-- the RPC only applies the change if the row version still matches and bumps
-- the version on success. On a version conflict the client refreshes the wallet
-- and retries the operation.
-- =============================================================================

alter table public.wallets
  add column if not exists version integer not null default 1;

-- =============================================================================
-- Update the wallet RPCs to use optimistic locking.
-- =============================================================================

-- 1. create_wallet_transaction: add p_expected_version param, gate the balance
--    UPDATE on version match, bump version on success.
drop function if exists public.create_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, uuid, integer);

create or replace function public.create_wallet_transaction(
  p_wallet_id uuid,
  p_kind text,
  p_amount numeric,
  p_occurred_on date,
  p_category_id uuid default null,
  p_funding_mode text default null,
  p_bank_account_id uuid default null,
  p_notes text default null,
  p_request_id uuid default null,
  p_expected_version integer default null
)
returns setof public.wallet_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  wallet_row public.wallets%rowtype;
  amount_to_move numeric(14,2);
  source_balance numeric(14,2);
  wallet_transaction_id uuid := gen_random_uuid();
  debit_transaction_id uuid := gen_random_uuid();
  credit_transaction_id uuid;
  existing_transaction public.wallet_transactions%rowtype;
  updated_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  perform set_config('rupa.wallet_rpc', 'on', true);

  wallet_transaction_id := coalesce(p_request_id, wallet_transaction_id);
  if p_request_id is not null then
    select * into existing_transaction
    from public.wallet_transactions
    where id = wallet_transaction_id;

    if found then
      if existing_transaction.owner_id <> auth.uid() then
        raise exception 'Wallet transaction request id is already in use.' using errcode = 'P0001';
      end if;
      return query
      select * from public.wallet_transactions where id = wallet_transaction_id;
      return;
    end if;
  end if;

  amount_to_move := round(p_amount, 2);
  if amount_to_move is null or amount_to_move <= 0 then
    raise exception 'Wallet transaction amount must be greater than zero.' using errcode = 'P0001';
  end if;

  select * into wallet_row
  from public.wallets
  where id = p_wallet_id and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet not found.' using errcode = 'P0001';
  end if;

  -- Optimistic locking: reject if the row version has changed since the client
  -- last read it. The FOR UPDATE lock above ensures the version can't change
  -- between this read and the UPDATE below, so a mismatch means a concurrent
  -- transaction already committed and this call must be retried.
  if p_expected_version is not null and wallet_row.version <> p_expected_version then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;

  if p_kind not in ('recharge', 'spend') then
    raise exception 'Wallet transaction type is invalid.' using errcode = 'P0001';
  end if;

  if p_kind = 'spend' then
    if p_funding_mode is not null or p_bank_account_id is not null then
      raise exception 'Wallet spending cannot include a recharge source.' using errcode = 'P0001';
    end if;

    if wallet_row.balance < amount_to_move then
      raise exception 'Insufficient balance in the wallet.' using errcode = 'P0001';
    end if;
  else
    if p_category_id is not null then
      raise exception 'Wallet recharges cannot have an expense category.' using errcode = 'P0001';
    end if;

    if p_funding_mode not in ('cash', 'bank') then
      raise exception 'Choose cash or a bank account for the recharge.' using errcode = 'P0001';
    end if;

    if p_funding_mode = 'cash' then
      if p_bank_account_id is not null then
        raise exception 'Cash recharges cannot include a bank account.' using errcode = 'P0001';
      end if;
    else
      if p_bank_account_id is null then
        raise exception 'A bank account is required for this recharge.' using errcode = 'P0001';
      end if;

      perform id
      from public.bank_accounts
      where id = p_bank_account_id and owner_id = auth.uid()
      for update;

      select balance into source_balance
      from public.bank_accounts
      where id = p_bank_account_id and owner_id = auth.uid();

      if source_balance is null then
        raise exception 'Bank account not found.' using errcode = 'P0001';
      end if;
      if source_balance < amount_to_move then
        raise exception 'Insufficient balance in the selected bank account.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  insert into public.transactions (
    id, owner_id, occurred_on, amount, direction, category_id, notes,
    source, source_ref_id, payment_mode, bank_account_id, wallet_id
  ) values (
    debit_transaction_id,
    auth.uid(),
    coalesce(p_occurred_on, current_date),
    amount_to_move,
    'out',
    null,
    nullif(trim(coalesce(p_notes, '')), ''),
    case when p_kind = 'spend' then 'wallet_spend' else 'wallet_recharge' end,
    wallet_transaction_id,
    case when p_kind = 'recharge' then p_funding_mode else 'cash' end,
    case when p_kind = 'recharge' and p_funding_mode = 'bank' then p_bank_account_id else null end,
    p_wallet_id
  );

  if p_kind = 'recharge' then
    credit_transaction_id := gen_random_uuid();
    insert into public.transactions (
      id, owner_id, occurred_on, amount, direction, category_id, notes,
      source, source_ref_id, payment_mode, bank_account_id, wallet_id
    ) values (
      credit_transaction_id,
      auth.uid(),
      coalesce(p_occurred_on, current_date),
      amount_to_move,
      'in',
      null,
      nullif(trim(coalesce(p_notes, '')), ''),
      'wallet_recharge',
      wallet_transaction_id,
      'cash',
      null,
      p_wallet_id
    );
  end if;

  insert into public.wallet_transactions (
    id, owner_id, wallet_id, kind, amount, occurred_on, category_id,
    funding_mode, bank_account_id, notes, debit_transaction_id, credit_transaction_id
  ) values (
    wallet_transaction_id,
    auth.uid(),
    p_wallet_id,
    p_kind,
    amount_to_move,
    coalesce(p_occurred_on, current_date),
    null,
    case when p_kind = 'recharge' then p_funding_mode else null end,
    case when p_kind = 'recharge' and p_funding_mode = 'bank' then p_bank_account_id else null end,
    nullif(trim(coalesce(p_notes, '')), ''),
    debit_transaction_id,
    credit_transaction_id
  );

  if p_kind = 'recharge' then
    if p_funding_mode = 'bank' then
      update public.bank_accounts
      set balance = balance - amount_to_move
      where id = p_bank_account_id and owner_id = auth.uid();
    end if;

    update public.wallets
    set balance = balance + amount_to_move,
        version = version + 1
    where id = p_wallet_id and owner_id = auth.uid()
      and (p_expected_version is null or version = p_expected_version);
  else
    update public.wallets
    set balance = balance - amount_to_move,
        version = version + 1
    where id = p_wallet_id and owner_id = auth.uid()
      and (p_expected_version is null or version = p_expected_version);
  end if;

  get diagnostics updated_rows = row_count;
  if updated_rows = 0 then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;

  return query
  select * from public.wallet_transactions where id = wallet_transaction_id;
end;
$$;

-- 2. update_wallet_transaction: add p_expected_version param, gate balance
--    UPDATE on version match, bump version on success.
drop function if exists public.update_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, integer);

create or replace function public.update_wallet_transaction(
  p_wallet_transaction_id uuid,
  p_kind text,
  p_amount numeric,
  p_occurred_on date,
  p_category_id uuid default null,
  p_funding_mode text default null,
  p_bank_account_id uuid default null,
  p_notes text default null,
  p_expected_version integer default null
)
returns setof public.wallet_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  current_transaction public.wallet_transactions%rowtype;
  wallet_row public.wallets%rowtype;
  amount_to_move numeric(14,2);
  calculated_balance numeric(14,2);
  source_balance numeric(14,2);
  updated_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  perform set_config('rupa.wallet_rpc', 'on', true);

  amount_to_move := round(p_amount, 2);
  if amount_to_move is null or amount_to_move <= 0 then
    raise exception 'Wallet transaction amount must be greater than zero.' using errcode = 'P0001';
  end if;
  if p_kind not in ('recharge', 'spend') then
    raise exception 'Wallet transaction type is invalid.' using errcode = 'P0001';
  end if;

  select * into current_transaction
  from public.wallet_transactions
  where id = p_wallet_transaction_id and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet transaction not found.' using errcode = 'P0001';
  end if;

  if current_transaction.kind <> p_kind then
    raise exception 'Wallet transaction type cannot be changed after saving.' using errcode = 'P0001';
  end if;

  select * into wallet_row
  from public.wallets
  where id = current_transaction.wallet_id and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet not found.' using errcode = 'P0001';
  end if;

  -- Optimistic locking: reject if the wallet row version has changed since the
  -- client last read it.
  if p_expected_version is not null and wallet_row.version <> p_expected_version then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;

  -- Lock every bank account involved in the old or edited recharge.
  perform id
  from public.bank_accounts
  where owner_id = auth.uid()
    and id in (
      current_transaction.bank_account_id,
      case when p_funding_mode = 'bank' then p_bank_account_id else null end
    )
  order by id
  for update;

  calculated_balance := wallet_row.balance;
  if current_transaction.kind = 'recharge' then
    calculated_balance := calculated_balance - current_transaction.amount;
    if current_transaction.bank_account_id is not null then
      update public.bank_accounts
      set balance = balance + current_transaction.amount
      where id = current_transaction.bank_account_id and owner_id = auth.uid();
    end if;
  else
    calculated_balance := calculated_balance + current_transaction.amount;
  end if;

  if p_kind = 'spend' then
    if p_funding_mode is not null or p_bank_account_id is not null then
      raise exception 'Wallet spending cannot include a recharge source.' using errcode = 'P0001';
    end if;
    calculated_balance := calculated_balance - amount_to_move;
  else
    if p_category_id is not null then
      raise exception 'Wallet recharges cannot have an expense category.' using errcode = 'P0001';
    end if;
    if p_funding_mode not in ('cash', 'bank') then
      raise exception 'Choose cash or a bank account for the recharge.' using errcode = 'P0001';
    end if;
    if p_funding_mode = 'cash' then
      if p_bank_account_id is not null then
        raise exception 'Cash recharges cannot include a bank account.' using errcode = 'P0001';
      end if;
    else
      if p_bank_account_id is null then
        raise exception 'A bank account is required for this recharge.' using errcode = 'P0001';
      end if;
      select balance into source_balance
      from public.bank_accounts
      where id = p_bank_account_id and owner_id = auth.uid();
      if source_balance is null then
        raise exception 'Bank account not found.' using errcode = 'P0001';
      end if;
      if source_balance < amount_to_move then
        raise exception 'Insufficient balance in the selected bank account.' using errcode = 'P0001';
      end if;
      update public.bank_accounts
      set balance = balance - amount_to_move
      where id = p_bank_account_id and owner_id = auth.uid();
    end if;
    calculated_balance := calculated_balance + amount_to_move;
  end if;

  if calculated_balance < 0 then
    raise exception 'This change would make the wallet balance negative.' using errcode = 'P0001';
  end if;

  update public.transactions
  set occurred_on = coalesce(p_occurred_on, current_date),
      amount = amount_to_move,
      direction = 'out',
      category_id = null,
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      source = case when p_kind = 'spend' then 'wallet_spend' else 'wallet_recharge' end,
      source_ref_id = p_wallet_transaction_id,
      payment_mode = case when p_kind = 'recharge' then p_funding_mode else 'cash' end,
      bank_account_id = case when p_kind = 'recharge' and p_funding_mode = 'bank' then p_bank_account_id else null end,
      wallet_id = current_transaction.wallet_id
  where id = current_transaction.debit_transaction_id
    and owner_id = auth.uid();
  get diagnostics updated_rows = row_count;
  if updated_rows <> 1 then
    raise exception 'Linked wallet debit transaction is missing.' using errcode = 'P0001';
  end if;

  if p_kind = 'recharge' then
    update public.transactions
    set occurred_on = coalesce(p_occurred_on, current_date),
        amount = amount_to_move,
        direction = 'in',
        category_id = null,
        notes = nullif(trim(coalesce(p_notes, '')), ''),
        source = 'wallet_recharge',
        source_ref_id = p_wallet_transaction_id,
        payment_mode = 'cash',
        bank_account_id = null,
        wallet_id = current_transaction.wallet_id
    where id = current_transaction.credit_transaction_id
      and owner_id = auth.uid();
    get diagnostics updated_rows = row_count;
    if updated_rows <> 1 then
      raise exception 'Linked wallet credit transaction is missing.' using errcode = 'P0001';
    end if;
  end if;

  update public.wallet_transactions
  set kind = p_kind,
      amount = amount_to_move,
      occurred_on = coalesce(p_occurred_on, current_date),
      category_id = null,
      funding_mode = case when p_kind = 'recharge' then p_funding_mode else null end,
      bank_account_id = case when p_kind = 'recharge' and p_funding_mode = 'bank' then p_bank_account_id else null end,
      notes = nullif(trim(coalesce(p_notes, '')), '')
  where id = p_wallet_transaction_id and owner_id = auth.uid();

  update public.wallets
  set balance = calculated_balance,
      version = version + 1
  where id = current_transaction.wallet_id and owner_id = auth.uid()
    and (p_expected_version is null or version = p_expected_version);

  get diagnostics updated_rows = row_count;
  if updated_rows = 0 then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;

  return query
  select * from public.wallet_transactions where id = p_wallet_transaction_id;
end;
$$;

-- 3. delete_wallet_transaction: add p_expected_version param, gate balance
--    UPDATE on version match, bump version on success.
create or replace function public.delete_wallet_transaction(
  p_wallet_transaction_id uuid,
  p_expected_version integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_transaction public.wallet_transactions%rowtype;
  wallet_row public.wallets%rowtype;
  calculated_balance numeric(14,2);
  deleted_rows integer;
  updated_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  perform set_config('rupa.wallet_rpc', 'on', true);

  select * into current_transaction
  from public.wallet_transactions
  where id = p_wallet_transaction_id and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet transaction not found.' using errcode = 'P0001';
  end if;

  select * into wallet_row
  from public.wallets
  where id = current_transaction.wallet_id and owner_id = auth.uid()
  for update;

  if not found then
    raise exception 'Wallet not found.' using errcode = 'P0001';
  end if;

  -- Optimistic locking: reject if the wallet row version has changed since the
  -- client last read it.
  if p_expected_version is not null and wallet_row.version <> p_expected_version then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;

  if current_transaction.bank_account_id is not null then
    perform id
    from public.bank_accounts
    where id = current_transaction.bank_account_id and owner_id = auth.uid()
    for update;
  end if;

  if current_transaction.kind = 'recharge' then
    calculated_balance := wallet_row.balance - current_transaction.amount;
    if current_transaction.bank_account_id is not null then
      update public.bank_accounts
      set balance = balance + current_transaction.amount
      where id = current_transaction.bank_account_id and owner_id = auth.uid();
    end if;
  else
    calculated_balance := wallet_row.balance + current_transaction.amount;
  end if;

  if calculated_balance < 0 then
    raise exception 'This recharge cannot be deleted because later spending uses it.'
      using errcode = 'P0001';
  end if;

  delete from public.wallet_transactions
  where id = p_wallet_transaction_id and owner_id = auth.uid();
  get diagnostics deleted_rows = row_count;
  if deleted_rows <> 1 then
    raise exception 'Wallet transaction could not be deleted.' using errcode = 'P0001';
  end if;

  delete from public.transactions
  where id in (
    current_transaction.debit_transaction_id,
    current_transaction.credit_transaction_id
  )
    and owner_id = auth.uid();
  get diagnostics deleted_rows = row_count;
  if (current_transaction.kind = 'recharge' and deleted_rows <> 2)
     or (current_transaction.kind = 'spend' and deleted_rows <> 1) then
    raise exception 'Linked wallet ledger transaction is missing.' using errcode = 'P0001';
  end if;

  update public.wallets
  set balance = calculated_balance,
      version = version + 1
  where id = current_transaction.wallet_id and owner_id = auth.uid()
    and (p_expected_version is null or version = p_expected_version);

  get diagnostics updated_rows = row_count;
  if updated_rows = 0 then
    raise exception 'Wallet was modified by another operation. Please retry.' using errcode = 'P0002';
  end if;
end;
$$;

-- Permissions
grant execute on function public.create_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, uuid, integer) to authenticated;
grant execute on function public.update_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, integer) to authenticated;
grant execute on function public.delete_wallet_transaction(uuid, integer) to authenticated;

revoke execute on function public.create_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, uuid, integer) from public, anon;
revoke execute on function public.update_wallet_transaction(uuid, text, numeric, date, uuid, text, uuid, text, integer) from public, anon;
revoke execute on function public.delete_wallet_transaction(uuid, integer) from public, anon;
