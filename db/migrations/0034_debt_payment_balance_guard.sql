-- =============================================================================
-- Migration 0034: atomic debt-payment guard
--
-- Recording a payment used to take three separate requests:
--   1. the client checked `amount <= outstanding` against its LOCAL copy of
--      the debt (a stale snapshot in any second tab),
--   2. INSERTed the debt_payments row,
--   3. wrote `outstanding` back as an ABSOLUTE value computed from that same
--      stale snapshot.
--
-- Two tabs could therefore both pass the check for a payment of ₹100 against
-- a ₹100 debt: both payment rows landed and the balance was written twice
-- from the same stale number. The payment sum then exceeded the principal
-- while `outstanding` still looked legal — the `check (outstanding >= 0)`
-- from 0001 never fires here, because step 3 always writes
-- `stale_outstanding - amount`, which step 1 already guaranteed to be >= 0.
-- The debt shows settled (closed_on set, outstanding 0) while more money
-- than was owed has been recorded against it.
--
-- This trigger makes check-and-decrement atomic:
--   * it locks the parent debt row (FOR UPDATE), so concurrent payments
--     serialize on that lock and each one re-reads the committed balance,
--   * rejects a payment larger than what is actually left — with the exact
--     message the client-side check uses, so the UI text is unchanged,
--   * additionally rejects when the payment sum would exceed the principal,
--     which keeps holding even when `outstanding` has already drifted (rows
--     written by the old racy code), so an already-overpaid debt accepts no
--     further payments,
--   * decrements `outstanding` and sets/clears `closed_on` in the SAME
--     transaction as the insert — the balance can no longer be moved by a
--     later, separate request computed from a stale read.
--
-- Validating WITHOUT moving the balance here would still be racy: the old
-- client-side decrement was a separate request, so a second tab could pass
-- the check against the pre-decrement balance in the gap between the first
-- tab's insert committing and its balance write landing.
--
-- The existing delete trigger (0003) restores
-- `outstanding = outstanding + OLD.amount, closed_on = null`, which is the
-- exact inverse of this trigger, so insert/delete pairs keep
-- `outstanding = principal - sum(debt_payments.amount)` by construction.
--
-- Additive: one function + two triggers — no table, column or data changes.
-- =============================================================================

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

drop trigger if exists trg_debt_payment_inserting on public.debt_payments;
create trigger trg_debt_payment_inserting
  before insert on public.debt_payments
  for each row execute function public.enforce_debt_payment_balance();

drop trigger if exists trg_debt_payment_updating on public.debt_payments;
create trigger trg_debt_payment_updating
  before update on public.debt_payments
  for each row execute function public.enforce_debt_payment_balance();
