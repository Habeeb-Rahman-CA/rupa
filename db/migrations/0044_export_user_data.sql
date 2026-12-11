-- =============================================================================
-- Migration 0044: User data export before reset
--
-- Creates public.export_user_data() RPC that returns every row owned by the
-- signed-in user as a single JSONB object, organized by table. Users can call
-- this before reset_user_data() to back up their data. Data loss from reset is
-- irreversible — this export is the recovery mechanism.
-- =============================================================================

create or replace function public.export_user_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_export jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'categories',          (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from public.categories c where c.owner_id = v_uid),
    'people',              (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from public.people p where p.owner_id = v_uid),
    'transactions',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.transactions t where t.owner_id = v_uid),
    'debts',               (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.debts d where d.owner_id = v_uid),
    'debt_payments',       (select coalesce(jsonb_agg(to_jsonb(dp)), '[]'::jsonb) from public.debt_payments dp join public.debts d on d.id = dp.debt_id where d.owner_id = v_uid),
    'events',              (select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from public.events e where e.owner_id = v_uid),
    'event_participants',  (select coalesce(jsonb_agg(to_jsonb(ep)), '[]'::jsonb) from public.event_participants ep join public.events e on e.id = ep.event_id where e.owner_id = v_uid),
    'event_expenses',      (select coalesce(jsonb_agg(to_jsonb(ee)), '[]'::jsonb) from public.event_expenses ee join public.events e on e.id = ee.event_id where e.owner_id = v_uid),
    'event_expense_participants',
                           (select coalesce(jsonb_agg(to_jsonb(eep)), '[]'::jsonb)
                            from public.event_expense_participants eep
                            join public.event_expenses ee on ee.id = eep.event_expense_id
                            join public.events e on e.id = ee.event_id where e.owner_id = v_uid),
    'event_settlements',   (select coalesce(jsonb_agg(to_jsonb(es)), '[]'::jsonb) from public.event_settlements es join public.events e on e.id = es.event_id where e.owner_id = v_uid),
    'bank_accounts',       (select coalesce(jsonb_agg(to_jsonb(ba)), '[]'::jsonb) from public.bank_accounts ba where ba.owner_id = v_uid),
    'wallets',             (select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) from public.wallets w where w.owner_id = v_uid),
    'wallet_transactions', (select coalesce(jsonb_agg(to_jsonb(wt)), '[]'::jsonb) from public.wallet_transactions wt where wt.owner_id = v_uid),
    'transfers',           (select coalesce(jsonb_agg(to_jsonb(tr)), '[]'::jsonb) from public.transfers tr where tr.owner_id = v_uid),
    'money_held_people',   (select coalesce(jsonb_agg(to_jsonb(mhp)), '[]'::jsonb) from public.money_held_people mhp where mhp.owner_id = v_uid),
    'money_held_transactions',
                           (select coalesce(jsonb_agg(to_jsonb(mht)), '[]'::jsonb) from public.money_held_transactions mht where mht.owner_id = v_uid),
    'budgets',             (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from public.budgets b where b.owner_id = v_uid),
    'subscriptions',       (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.subscriptions s where s.owner_id = v_uid),
    'subscription_price_changes',
                           (select coalesce(jsonb_agg(to_jsonb(spc)), '[]'::jsonb)
                            from public.subscription_price_changes spc
                            join public.subscriptions s on s.id = spc.subscription_id where s.owner_id = v_uid),
    'subscription_renewals',
                           (select coalesce(jsonb_agg(to_jsonb(sr)), '[]'::jsonb)
                            from public.subscription_renewals sr
                            join public.subscriptions s on s.id = sr.subscription_id where s.owner_id = v_uid),
    'subscription_payments',
                           (select coalesce(jsonb_agg(to_jsonb(sp)), '[]'::jsonb)
                            from public.subscription_payments sp
                            join public.subscriptions s on s.id = sp.subscription_id where s.owner_id = v_uid),
    'push_subscriptions',  (select coalesce(jsonb_agg(to_jsonb(ps)), '[]'::jsonb) from public.push_subscriptions ps where ps.owner_id = v_uid),
    'push_preferences',    (select coalesce(jsonb_agg(to_jsonb(pp)), '[]'::jsonb) from public.push_preferences pp where pp.owner_id = v_uid),
    'push_notification_log',
                           (select coalesce(jsonb_agg(to_jsonb(pnl)), '[]'::jsonb) from public.push_notification_log pnl where pnl.owner_id = v_uid),
    'app_settings',        (select coalesce(jsonb_agg(to_jsonb(as_)), '[]'::jsonb) from public.app_settings as_ where as_.owner_id = v_uid),
    'interest_entries',    (select coalesce(jsonb_agg(to_jsonb(ie)), '[]'::jsonb) from public.interest_entries ie where ie.owner_id = v_uid),
    'interest_disposals',  (select coalesce(jsonb_agg(to_jsonb(id_)), '[]'::jsonb) from public.interest_disposals id_ where id_.owner_id = v_uid),
    'exported_at',         jsonb_build_object('exported_at', now())
  ) into v_export;

  return v_export;
end;
$$;

grant execute on function public.export_user_data() to authenticated;
revoke execute on function public.export_user_data() from public, anon;
