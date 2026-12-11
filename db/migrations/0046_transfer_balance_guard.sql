-- =============================================================================
-- Migration 0046: Transfer balance guard
--
-- Adds a DB-level trigger on transfers that validates the source account has
-- sufficient balance before allowing INSERT or UPDATE. This prevents direct SQL
-- writes from bypassing the RPC-level balance check and creating inconsistent
-- state (a transfer whose source account cannot cover the amount).
-- =============================================================================

-- Guard: reject direct writes to transfers when the source account balance
-- would go negative. Writes going through the atomic transaction RPC
-- (rupa.tx_bank_rpc = 'on') or wallet RPC (rupa.wallet_rpc = 'on') are allowed,
-- since those RPCs already validate and update balances atomically.
create or replace function public.prevent_transfer_negative_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  source_balance numeric(14,2);
  amount_to_move numeric(14,2);
begin
  -- Allow writes going through the RPCs, which already validate balances.
  if coalesce(current_setting('rupa.tx_bank_rpc', true), '') = 'on'
     or coalesce(current_setting('rupa.wallet_rpc', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  -- Determine the amount being moved.
  amount_to_move := coalesce(new.amount, old.amount);
  if amount_to_move is null or amount_to_move <= 0 then
    return new;
  end if;

  -- Validate the source account has sufficient balance.
  select balance into source_balance
  from public.bank_accounts
  where id = coalesce(new.source_account_id, old.source_account_id)
    and owner_id = auth.uid();

  if not found then
    raise exception 'Source account not found.' using errcode = 'P0001';
  end if;

  if source_balance < amount_to_move then
    raise exception 'Insufficient balance in the source account.' using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists transfers_balance_write_guard on public.transfers;
create trigger transfers_balance_write_guard
before insert or update or delete on public.transfers
for each row execute function public.prevent_transfer_negative_balance();
