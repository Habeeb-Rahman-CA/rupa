-- =============================================================================
-- Migration 0056: export / import of a user's data (xlsx workbook)
--
-- Two directions of the same JSON shape:
--
--   export_user_data()   every row owned by the signed-in user as a single
--                        JSONB object, one key per table plus a `meta` key.
--                        The client turns it into an .xlsx workbook (SheetJS).
--   import_user_data()   the reverse: a workbook is read back into that same
--                        JSONB shape, the signed-in user's rows are wiped and
--                        the payload is inserted in foreign-key order, so a
--                        brand-new account ends up an exact copy of the old
--                        one (ids are preserved, so no FK remapping is needed).
--
-- Not exported / not imported, on purpose:
--   ai_conversations, ai_messages   chat history stays on the old account.
--   app_settings                    the live row is global (owner_id IS NULL);
--                                   importing it would change every user.
--   push_subscriptions,
--   push_notification_log           device-bound (web-push endpoints).
--   reset_audit_log                 audit trail, not user data.
--   events*                         dropped by migration 0019.
--
-- Import is a SECURITY DEFINER RPC so the wipe + insert runs as one atomic
-- transaction: a failed import leaves the account exactly as it was.
-- =============================================================================

-- ----------------------------------------------------------------------------
-- 1. Escape hatch for the import RPC
--
-- Two balance guards have no RPC flag of their own and would corrupt the
-- restored balances if they fired during an import:
--
--   * enforce_debt_payment_balance (0034) decrements debts.outstanding on
--     every INSERT — the payload already carries the final outstanding value,
--     so letting it run would subtract each payment twice;
--   * prevent_over_returned_money (0008/0010) rejects a DELETE/INSERT whenever
--     the remaining returned total would exceed the received total — true for
--     arbitrary wipe/insert orders even though the imported data is valid.
--
-- `rupa.import_rpc` is set for the duration of import_user_data() only.
-- ----------------------------------------------------------------------------

create or replace function public.enforce_debt_payment_balance()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_debt       public.debts%rowtype;
  v_new        numeric(14, 2);
  v_total_paid numeric(14, 2);
begin
  -- Import restores payments together with the balances exported beside them:
  -- the balance must not move again here.
  if coalesce(current_setting('rupa.import_rpc', true), '') = 'on' then
    return NEW;
  end if;

  if TG_OP = 'UPDATE' then
    -- Nothing in the app edits a stored payment, and changing its amount (or
    -- moving it to another debt) would silently break the balance this
    -- trigger maintains. Reject rather than guess the correct adjustment;
    -- notes and paid_on remain editable.
    if NEW.amount is distinct from OLD.amount or NEW.debt_id is distinct from OLD.debt_id then
      raise exception 'Debt payments cannot be edited — delete the payment and record it again.'
        using errcode = 'P0001';
    end if;
    return NEW;
  end if;

  -- Lock the parent debt: a concurrent payment blocks here and then re-reads
  -- the committed balance, so two tabs can no longer both pass the same
  -- check against the same stale number.
  select * into v_debt
  from public.debts
  where id = NEW.debt_id
  for update;

  if not found then
    raise exception 'Debt not found.' using errcode = 'P0001';
  end if;

  if NEW.amount > v_debt.outstanding then
    raise exception 'Payment is larger than the outstanding amount.' using errcode = 'P0001';
  end if;

  -- Second wall: total payments may never exceed the principal. While the
  -- balance is consistent this is the same rule as the check above, but it
  -- also holds when `outstanding` has already drifted upwards (rows written
  -- by the old racy code), so an already-overpaid debt accepts nothing more.
  -- The FOR UPDATE lock above guarantees no sibling payment insert can be
  -- in flight while this sum is read.
  select coalesce(sum(p.amount), 0) into v_total_paid
  from public.debt_payments p
  where p.debt_id = NEW.debt_id;

  if v_total_paid + NEW.amount > v_debt.principal then
    raise exception 'Payment is larger than the outstanding amount.' using errcode = 'P0001';
  end if;

  v_new := round(v_debt.outstanding - NEW.amount, 2);

  update public.debts
  set outstanding = v_new,
      closed_on = case
        when v_new <= 0 then coalesce(NEW.paid_on, current_date)
        else null
      end
  where id = NEW.debt_id;

  return NEW;
end;
$$;

create or replace function public.prevent_over_returned_money()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_held_person_id uuid;
  target_direction text;
  target_amount numeric;
  received_total numeric;
  returned_total numeric;
begin
  -- Import wipes and reinserts money-held rows in bulk; the exported totals
  -- are already consistent, so the per-row rule must not be re-applied to
  -- intermediate states of that bulk operation.
  if coalesce(current_setting('rupa.import_rpc', true), '') = 'on' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    target_held_person_id := old.held_person_id;
    target_direction := old.direction;
    target_amount := old.amount;
  else
    target_held_person_id := new.held_person_id;
    target_direction := new.direction;
    target_amount := new.amount;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(target_held_person_id::text, 0));

  select
    coalesce(sum(case when direction = 'received' then amount else 0 end), 0),
    coalesce(sum(case when direction = 'returned' then amount else 0 end), 0)
  into received_total, returned_total
  from public.money_held_transactions
  where held_person_id = target_held_person_id
    and id <> coalesce(new.id, old.id);

  -- The current row is already excluded above. Only inserts and updates need
  -- the incoming value added to the remaining totals.
  if tg_op <> 'DELETE' then
    if target_direction = 'received' then
      received_total := received_total + target_amount;
    else
      returned_total := returned_total + target_amount;
    end if;
  end if;

  if returned_total > received_total then
    raise exception 'Returned amount cannot exceed money received for this person';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. export_user_data() — rewrite of migration 0044
--
-- The 0044 body still selected from the `events*` tables that migration 0019
-- dropped, so the function could not even be created again; it also pushed
-- app_settings, push_subscriptions and push_notification_log into the backup.
-- owner_id is stripped from every row: it is always the caller, and the
-- importing account must never receive the old account's user id.
-- ----------------------------------------------------------------------------

create or replace function public.export_user_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_export jsonb;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'meta', jsonb_build_object(
      'schema_version', 1,
      'exported_at',     now()
    ),
    'categories', (select coalesce(jsonb_agg(to_jsonb(c) - 'owner_id'), '[]'::jsonb)
                   from public.categories c where c.owner_id = v_uid),
    'people', (select coalesce(jsonb_agg(to_jsonb(p) - 'owner_id'), '[]'::jsonb)
               from public.people p where p.owner_id = v_uid),
    'bank_accounts', (select coalesce(jsonb_agg(to_jsonb(ba) - 'owner_id'), '[]'::jsonb)
                      from public.bank_accounts ba where ba.owner_id = v_uid),
    'wallets', (select coalesce(jsonb_agg(to_jsonb(w) - 'owner_id'), '[]'::jsonb)
                from public.wallets w where w.owner_id = v_uid),
    'transactions', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                     from public.transactions t where t.owner_id = v_uid),
    'transfers', (select coalesce(jsonb_agg(to_jsonb(tr) - 'owner_id'), '[]'::jsonb)
                  from public.transfers tr where tr.owner_id = v_uid),
    'wallet_transactions', (select coalesce(jsonb_agg(to_jsonb(wt) - 'owner_id'), '[]'::jsonb)
                            from public.wallet_transactions wt where wt.owner_id = v_uid),
    'debts', (select coalesce(jsonb_agg(to_jsonb(d) - 'owner_id'), '[]'::jsonb)
              from public.debts d where d.owner_id = v_uid),
    'debt_payments', (select coalesce(jsonb_agg(to_jsonb(dp)), '[]'::jsonb)
                      from public.debt_payments dp
                      join public.debts d on d.id = dp.debt_id
                      where d.owner_id = v_uid),
    'money_held_people', (select coalesce(jsonb_agg(to_jsonb(mhp) - 'owner_id'), '[]'::jsonb)
                          from public.money_held_people mhp where mhp.owner_id = v_uid),
    'money_held_transactions',
                         (select coalesce(jsonb_agg(to_jsonb(mht) - 'owner_id'), '[]'::jsonb)
                          from public.money_held_transactions mht where mht.owner_id = v_uid),
    'subscriptions', (select coalesce(jsonb_agg(to_jsonb(s) - 'owner_id'), '[]'::jsonb)
                      from public.subscriptions s where s.owner_id = v_uid),
    'subscription_price_changes',
                         (select coalesce(jsonb_agg(to_jsonb(spc) - 'owner_id'), '[]'::jsonb)
                          from public.subscription_price_changes spc
                          join public.subscriptions s on s.id = spc.subscription_id
                          where s.owner_id = v_uid),
    'subscription_renewals',
                         (select coalesce(jsonb_agg(to_jsonb(sr) - 'owner_id'), '[]'::jsonb)
                          from public.subscription_renewals sr
                          join public.subscriptions s on s.id = sr.subscription_id
                          where s.owner_id = v_uid),
    'subscription_payments',
                         (select coalesce(jsonb_agg(to_jsonb(sp) - 'owner_id'), '[]'::jsonb)
                          from public.subscription_payments sp
                          join public.subscriptions s on s.id = sp.subscription_id
                          where s.owner_id = v_uid),
    'interest_entries', (select coalesce(jsonb_agg(to_jsonb(ie) - 'owner_id'), '[]'::jsonb)
                         from public.interest_entries ie where ie.owner_id = v_uid),
    'interest_disposals', (select coalesce(jsonb_agg(to_jsonb(id_) - 'owner_id'), '[]'::jsonb)
                           from public.interest_disposals id_ where id_.owner_id = v_uid),
    'budgets', (select coalesce(jsonb_agg(to_jsonb(b) - 'owner_id'), '[]'::jsonb)
                from public.budgets b where b.owner_id = v_uid),
    'push_preferences', (select coalesce(jsonb_agg(to_jsonb(pp) - 'owner_id'), '[]'::jsonb)
                         from public.push_preferences pp where pp.owner_id = v_uid)
  ) into v_export;

  return v_export;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. user_data_counts() — cheap "does this account already have data?" probe
--
-- Used by the import dialog to decide whether the destructive confirmation
-- step is needed, without shipping the whole dataset down first.
-- ----------------------------------------------------------------------------

create or replace function public.user_data_counts()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'categories',        (select count(*) from public.categories c where c.owner_id = v_uid),
    'people',            (select count(*) from public.people p where p.owner_id = v_uid),
    'bank_accounts',     (select count(*) from public.bank_accounts ba where ba.owner_id = v_uid),
    'wallets',           (select count(*) from public.wallets w where w.owner_id = v_uid),
    'transactions',      (select count(*) from public.transactions t where t.owner_id = v_uid),
    'transfers',         (select count(*) from public.transfers tr where tr.owner_id = v_uid),
    'wallet_transactions',
                         (select count(*) from public.wallet_transactions wt where wt.owner_id = v_uid),
    'debts',             (select count(*) from public.debts d where d.owner_id = v_uid),
    'debt_payments',     (select count(*) from public.debt_payments dp
                          join public.debts d on d.id = dp.debt_id where d.owner_id = v_uid),
    'money_held_people', (select count(*) from public.money_held_people mhp where mhp.owner_id = v_uid),
    'money_held_transactions',
                         (select count(*) from public.money_held_transactions mht where mht.owner_id = v_uid),
    'subscriptions',     (select count(*) from public.subscriptions s where s.owner_id = v_uid),
    'subscription_price_changes',
                         (select count(*) from public.subscription_price_changes spc
                          join public.subscriptions s on s.id = spc.subscription_id
                          where s.owner_id = v_uid),
    'subscription_renewals',
                         (select count(*) from public.subscription_renewals sr
                          join public.subscriptions s on s.id = sr.subscription_id
                          where s.owner_id = v_uid),
    'subscription_payments',
                         (select count(*) from public.subscription_payments sp
                          join public.subscriptions s on s.id = sp.subscription_id
                          where s.owner_id = v_uid),
    'interest_entries',  (select count(*) from public.interest_entries ie where ie.owner_id = v_uid),
    'interest_disposals',
                         (select count(*) from public.interest_disposals id_ where id_.owner_id = v_uid),
    'budgets',           (select count(*) from public.budgets b where b.owner_id = v_uid),
    'push_preferences',  (select count(*) from public.push_preferences pp where pp.owner_id = v_uid)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. rupa_import_table() — insert one payload table's rows
--
-- NOT granted to any client role: it is only ever reached from inside the
-- SECURITY DEFINER import_user_data(), and it takes the owner to write as as
-- a parameter. Table names are whitelisted, column names come from the catalog
-- (never from the payload), so no payload value ever reaches dynamic SQL as an
-- identifier.
--
-- Columns absent from the payload keep their table default; owner_id is always
-- forced to the calling user so a file can never write somebody else's rows.
-- ----------------------------------------------------------------------------

create or replace function public.rupa_import_table(
  p_table text,
  p_rows  jsonb,
  p_owner uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keys   text[] := '{}';
  v_cols   text[] := '{}';
  v_exprs  text[] := '{}';
  v_sql    text;
  v_n      integer := 0;
begin
  if p_table not in (
    'categories', 'people', 'bank_accounts', 'wallets', 'transactions', 'transfers',
    'wallet_transactions', 'debts', 'debt_payments', 'money_held_people',
    'money_held_transactions', 'subscriptions', 'subscription_price_changes',
    'subscription_renewals', 'subscription_payments', 'interest_entries',
    'interest_disposals', 'budgets', 'push_preferences'
  ) then
    raise exception 'Unsupported import table: %', p_table using errcode = 'P0001';
  end if;

  if p_rows is null then
    return 0;
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Sheet "%" must be a list of rows.', p_table using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;

  -- Union of the keys the payload actually carries. Unknown keys are ignored;
  -- known keys missing from the payload fall back to the column default.
  select coalesce(array_agg(distinct k), '{}')
  into v_keys
  from jsonb_array_elements(p_rows) as t(row_obj),
       lateral jsonb_object_keys(t.row_obj) as k;

  select
    coalesce(array_agg(format('%I', a.attname) order by a.attnum), '{}'),
    coalesce(array_agg(
      case
        when a.atttypid = 'jsonb'::regtype then
          format('case when r -> %L = ''null''::jsonb then null else r -> %L end',
                 a.attname, a.attname)
        else
          format('case when r -> %L = ''null''::jsonb then null else (r ->> %L)::%s end',
                 a.attname, a.attname, format_type(a.atttypid, a.atttypmod))
      end
      order by a.attnum), '{}')
  into v_cols, v_exprs
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = p_table
    and c.relkind = 'r'
    and a.attnum > 0
    and not a.attisdropped
    and a.attgenerated = ''
    and a.attname <> 'owner_id'
    and a.attname::text = any(v_keys);

  -- The payload's owner_id (if any) is never trusted — always write our own.
  if exists (
    select 1
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = p_table and a.attname = 'owner_id'
  ) then
    v_cols := array['owner_id'] || v_cols;
    v_exprs := array[format('%L::uuid', p_owner)] || v_exprs;
  end if;

  if array_length(v_cols, 1) is null then
    raise exception 'Sheet "%" has no importable columns.', p_table using errcode = 'P0001';
  end if;

  -- Concatenation, not format(): column names may contain "%" and the final
  -- string must not be interpreted a second time.
  v_sql := 'insert into public.' || p_table
        || ' (' || array_to_string(v_cols, ', ') || ')'
        || ' select ' || array_to_string(v_exprs, ', ')
        || ' from jsonb_array_elements($1) as t(r)';

  execute v_sql using p_rows;

  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. import_user_data() — wipe + restore, one transaction
--
-- p_confirm mirrors reset_user_data()'s confirmation token: the dialog only
-- asks for it once the user has seen what is in the file, and the server
-- refuses the call without it.
-- ----------------------------------------------------------------------------

create or replace function public.import_user_data(
  p_payload jsonb,
  p_confirm text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_counts  jsonb := '{}'::jsonb;
  v_savings jsonb;
  v_n       integer;
  v_table   text;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  if p_confirm is distinct from 'yes_i_understand_this_replaces_all_my_data' then
    raise exception 'Import not confirmed. Pass p_confirm = ''yes_i_understand_this_replaces_all_my_data'' to proceed.'
      using errcode = 'P0001';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'This file is not a Rupa export.' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_payload -> 'meta') <> 'object' then
    raise exception 'This file has no Meta sheet, so it was not exported by Rupa.'
      using errcode = 'P0001';
  end if;

  if p_payload #>> '{meta,schema_version}' is distinct from '1' then
    raise exception 'Unsupported export file (schema %). Export again from the latest app version.',
      coalesce(p_payload #>> '{meta,schema_version}', 'missing')
      using errcode = 'P0001';
  end if;

  -- Guard triggers must see the RPC flags for the whole transaction. The
  -- balance guards (0021, 0009, 0011, 0046) already honour these three;
  -- `rupa.import_rpc` covers the two that have no flag of their own.
  perform set_config('rupa.wallet_rpc', 'on', true);
  perform set_config('rupa.transfer_rpc', 'on', true);
  perform set_config('rupa.tx_bank_rpc', 'on', true);
  perform set_config('rupa.import_rpc', 'on', true);

  -- ---------------------------------------------------------- wipe
  -- Children first, in the reverse of the insert order below. Every statement
  -- is scoped to the caller: other users' rows are never touched.
  delete from public.push_preferences          where owner_id = v_uid;
  delete from public.budgets                   where owner_id = v_uid;
  delete from public.interest_disposals        where owner_id = v_uid;
  delete from public.interest_entries          where owner_id = v_uid;
  delete from public.subscription_payments     where owner_id = v_uid;
  delete from public.subscription_renewals     where owner_id = v_uid;
  delete from public.subscription_price_changes where owner_id = v_uid;
  delete from public.subscriptions             where owner_id = v_uid;
  -- Returned rows first: prevent_over_returned_money would otherwise reject
  -- the receipt rows deleted after them if it were not disabled.
  delete from public.money_held_transactions
    where owner_id = v_uid and direction = 'returned';
  delete from public.money_held_transactions  where owner_id = v_uid;
  delete from public.money_held_people        where owner_id = v_uid;
  delete from public.debt_payments
    where debt_id in (select id from public.debts where owner_id = v_uid);
  delete from public.debts                    where owner_id = v_uid;
  delete from public.wallet_transactions      where owner_id = v_uid;
  delete from public.transfers                where owner_id = v_uid;
  -- transactions.wallet_id is ON DELETE RESTRICT, so the ledger dies before
  -- the wallets it points at.
  delete from public.transactions             where owner_id = v_uid;
  delete from public.wallets                  where owner_id = v_uid;
  delete from public.bank_accounts            where owner_id = v_uid;
  delete from public.people                   where owner_id = v_uid;
  delete from public.categories               where owner_id = v_uid;

  -- --------------------------------------------------------- insert
  -- Parents before children; ids are kept, so every foreign key resolves
  -- without remapping.
  foreach v_table in array array[
    'categories', 'people', 'bank_accounts', 'wallets', 'transactions', 'transfers',
    'wallet_transactions', 'debts', 'debt_payments', 'money_held_people',
    'money_held_transactions', 'subscriptions', 'subscription_price_changes',
    'subscription_renewals', 'subscription_payments', 'interest_entries',
    'interest_disposals', 'budgets', 'push_preferences'
  ] loop
    v_n := public.rupa_import_table(v_table, p_payload -> v_table, v_uid);
    v_counts := v_counts || jsonb_build_object(v_table, v_n);
  end loop;

  -- The savings marker lives only on the exporting device (a category can be
  -- flagged without its stored kind saying so). Re-apply it to the restored
  -- rows; skip any name that already exists as a savings category, which is
  -- exactly the row the unique (owner_id, name, kind) constraint would collide
  -- with.
  v_savings := coalesce(p_payload #> '{meta,savings_category_ids}', '[]'::jsonb);
  if jsonb_typeof(v_savings) <> 'array' then
    v_savings := '[]'::jsonb;
  end if;

  update public.categories c
  set kind = 'savings'
  where c.owner_id = v_uid
    and c.kind <> 'savings'
    and c.id in (
      select case
        when x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then x::uuid
      end
      from jsonb_array_elements_text(v_savings) x
    )
    and not exists (
      select 1 from public.categories s
      where s.owner_id = c.owner_id and s.name = c.name and s.kind = 'savings'
    );

  return jsonb_build_object('imported', v_counts);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Privileges
-- ----------------------------------------------------------------------------

grant execute on function public.export_user_data() to authenticated;
revoke execute on function public.export_user_data() from public, anon;

grant execute on function public.user_data_counts() to authenticated;
revoke execute on function public.user_data_counts() from public, anon;

grant execute on function public.import_user_data(jsonb, text) to authenticated;
revoke execute on function public.import_user_data(jsonb, text) from public, anon;

-- Internal helper: owner-only. An authenticated caller must never be able to
-- pick the owner id to write rows as.
revoke execute on function public.rupa_import_table(text, jsonb, uuid) from public, anon, authenticated;
