-- =============================================================================
-- Migration 0043: Reset audit log
--
-- Creates reset_audit_log to permanently record who reset what data and when.
-- The reset_user_data RPC now inserts one row per reset with the user id,
-- tables selected, deletion counts, and timestamp.
-- =============================================================================

create table if not exists public.reset_audit_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  tables     text[] not null,
  counts     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.reset_audit_log enable row level security;

create policy "users can view own reset audit log"
  on public.reset_audit_log
  for select
  using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- Audit insert added to reset_user_data
-- ----------------------------------------------------------------------------

-- Insert audit record right before the function returns its result.
-- Using CREATE OR REPLACE to append the audit logic to the existing function
-- body (the function is redefined in full here with the audit insert included
-- immediately before the RETURN statement).
create or replace function public.reset_user_data(p_tables text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid          uuid := auth.uid();
  v_sel          text[];
  v_prev         text[];
  v_tx_ids       uuid[];
  v_wt_ids       uuid[];
  v_transfer_ids uuid[];
  v_counts       jsonb := '{}'::jsonb;
  v_n            integer;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  if p_tables is null or cardinality(p_tables) = 0 then
    raise exception 'No data groups selected.' using errcode = 'P0001';
  end if;

  -- Whitelist: no arbitrary table names ever reach a DELETE.
  if exists (
    select 1 from unnest(p_tables) t
      where t not in (
      'transactions', 'debts', 'cards', 'wallets', 'transfers', 'money_held',
      'subscriptions', 'interest', 'budgets', 'categories', 'people',
      'app_settings', 'notification_history'
    )
  ) then
    raise exception 'Unknown data group.' using errcode = 'P0001';
  end if;

  select array_agg(distinct x) into v_sel from unnest(p_tables) x;

  -- Dependency closure (fixpoint).
  loop
    v_prev := v_sel;
    if 'transactions' = any(v_sel) then
      v_sel := v_sel || array['debts', 'transfers'];
    end if;
    if 'people' = any(v_sel) then
      v_sel := v_sel || array['debts', 'money_held'];
    end if;
    if 'cards' = any(v_sel) then
      v_sel := v_sel || array['transfers', 'interest', 'wallets'];
    end if;
    if v_sel = v_prev then exit; end if;
  end loop;

  -- Guard triggers must see the RPC flags for the whole transaction.
  perform set_config('rupa.wallet_rpc', 'on', true);
  perform set_config('rupa.transfer_rpc', 'on', true);
  perform set_config('rupa.tx_bank_rpc', 'on', true);

  -- Compute exactly which rows die, before touching anything.
  if 'transfers' = any(v_sel) then
    select array_agg(id) into v_transfer_ids
    from public.transfers where owner_id = v_uid;
  end if;
  v_transfer_ids := coalesce(v_transfer_ids, array[]::uuid[]);

  if 'wallets' = any(v_sel) or 'transactions' = any(v_sel) then
    select array_agg(id) into v_wt_ids
    from public.wallet_transactions where owner_id = v_uid;
  end if;
  v_wt_ids := coalesce(v_wt_ids, array[]::uuid[]);

  if 'transactions' = any(v_sel) then
    select array_agg(id) into v_tx_ids
    from public.transactions where owner_id = v_uid;
  else
    select array_agg(t.id) into v_tx_ids
    from public.transactions t
    where t.owner_id = v_uid
      and (
        ('wallets' = any(v_sel) and t.wallet_id is not null)
        or ('transfers' = any(v_sel)
            and t.source = 'transfer'
            and t.source_ref_id = any(v_transfer_ids))
      );
  end if;
  v_tx_ids := coalesce(v_tx_ids, array[]::uuid[]);

  -- Revert balance effects on surviving rows before deleting anything.
  update public.bank_accounts ba
  set balance = ba.balance - agg.net
  from (
    select t.bank_account_id,
           sum(case when t.direction = 'in' then t.amount else -t.amount end) as net
    from public.transactions t
    where t.id = any(v_tx_ids)
      and t.payment_mode = 'bank'
      and t.bank_account_id is not null
    group by t.bank_account_id
  ) agg
  where ba.id = agg.bank_account_id
    and ba.owner_id = v_uid;

  update public.wallets w
  set balance = w.balance - agg.net
  from (
    select wt.wallet_id,
           sum(case when wt.kind = 'recharge' then wt.amount else -wt.amount end) as net
    from public.wallet_transactions wt
    where wt.id = any(v_wt_ids)
    group by wt.wallet_id
  ) agg
  where w.id = agg.wallet_id
    and w.owner_id = v_uid;

  -- Delete in dependency order.
  if 'transactions' = any(v_sel) then
    delete from public.transactions where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('transactions', v_n);
  end if;

  if 'debts' = any(v_sel) then
    delete from public.debts where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('debts', v_n);
  end if;

  if 'cards' = any(v_sel) then
    delete from public.bank_accounts where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('cards', v_n);
  end if;

  if 'wallets' = any(v_sel) then
    delete from public.wallets where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('wallets', v_n);
  end if;

  if 'transfers' = any(v_sel) then
    delete from public.transfers where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('transfers', v_n);
  end if;

  if 'money_held' = any(v_sel) then
    delete from public.money_held_transactions where owner_id = v_uid and direction = 'returned';
    delete from public.money_held_transactions where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('money_held_transactions', v_n);
    delete from public.money_held_people where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('money_held_people', v_n);
  end if;

  if 'subscriptions' = any(v_sel) then
    delete from public.subscriptions where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('subscriptions', v_n);
  end if;

  if 'interest' = any(v_sel) then
    delete from public.interest_disposals where owner_id = v_uid;
    delete from public.interest_entries where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('interest_entries', v_n);
  end if;

  if 'budgets' = any(v_sel) then
    delete from public.budgets where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('budgets', v_n);
  end if;

  if 'categories' = any(v_sel) then
    delete from public.categories where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('categories', v_n);
  end if;

  if 'people' = any(v_sel) then
    delete from public.people where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('people', v_n);
  end if;

  if 'notification_history' = any(v_sel) then
    delete from public.push_notification_log where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('push_notification_log', v_n);
  end if;

  if 'app_settings' = any(v_sel) then
    delete from public.app_settings where owner_id = v_uid;
    get diagnostics v_n = row_count;
    v_counts := v_counts || jsonb_build_object('app_settings', v_n);
  end if;

  -- Audit record: permanent log of what was reset.
  insert into public.reset_audit_log (user_id, tables, counts)
  values (v_uid, v_sel, v_counts);

  return jsonb_build_object(
    'tables',  to_jsonb(v_sel),
    'deleted', v_counts
  );
end;
$$;

grant execute on function public.reset_user_data(text[]) to authenticated;
revoke execute on function public.reset_user_data(text[]) from public, anon;
