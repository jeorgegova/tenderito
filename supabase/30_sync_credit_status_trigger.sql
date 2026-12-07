-- ==============================================================================
-- 30_sync_credit_status_trigger.sql
-- Mantiene actualizada automáticamente la columna `credits.status`
-- ('pending', 'partially_paid', 'paid', manteniendo intacto 'cancelled')
-- mediante FIFO cada vez que se registra, edita o anula un abono o fiado.
-- ==============================================================================

-- 1. Función reutilizable que recalcula `credits.status` para un (customer_id, store_id)
create or replace function public.recalculate_customer_credit_statuses(
  p_customer_id uuid,
  p_store_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_credits numeric;
  v_total_payments numeric;
  v_real_balance numeric;
  v_effective_paid numeric;
  v_direct_paid numeric;
  v_general_pool numeric;
  v_cred_rec record;
  v_credit_remaining numeric;
  v_applied numeric;
  v_new_status text;
begin
  if p_customer_id is null or p_store_id is null then
    return;
  end if;

  -- Evitar recursión cuando este mismo proceso actualiza credits.status
  if current_setting('tenderito.syncing_credit_statuses', true) = '1' then
    return;
  end if;

  perform set_config('tenderito.syncing_credit_statuses', '1', true);

  -- Total fiado activo en la tienda
  select coalesce(sum(c.amount), 0)
  into v_total_credits
  from public.credits c
  where c.customer_id = p_customer_id
    and c.store_id = p_store_id
    and coalesce(c.status, '') not in ('cancelled', 'anulado');

  -- Total abonado activo en la tienda
  select coalesce(sum(p.amount), 0)
  into v_total_payments
  from public.payments p
  where p.customer_id = p_customer_id
    and p.store_id = p_store_id
    and coalesce(p.status, '') not in ('cancelled', 'anulado');

  -- Saldo real en customer_stores
  select cs.current_balance
  into v_real_balance
  from public.customer_stores cs
  where cs.customer_id = p_customer_id
    and cs.store_id = p_store_id
  limit 1;

  if v_real_balance is not null then
    v_effective_paid := greatest(v_total_payments, greatest(0, v_total_credits - v_real_balance));
  else
    v_effective_paid := v_total_payments;
  end if;

  -- Abonos ligados directamente a un credit_id específico
  select coalesce(sum(p.amount), 0)
  into v_direct_paid
  from public.payments p
  where p.customer_id = p_customer_id
    and p.store_id = p_store_id
    and p.credit_id is not null
    and coalesce(p.status, '') not in ('cancelled', 'anulado');

  v_general_pool := greatest(0, v_effective_paid - v_direct_paid);

  -- Recorrer créditos activos en orden cronológico (FIFO)
  for v_cred_rec in
    select c.id, c.amount, c.status
    from public.credits c
    where c.customer_id = p_customer_id
      and c.store_id = p_store_id
      and coalesce(c.status, '') not in ('cancelled', 'anulado')
    order by c.created_at asc, c.id asc
  loop
    select coalesce(sum(p.amount), 0)
    into v_direct_paid
    from public.payments p
    where p.credit_id = v_cred_rec.id
      and coalesce(p.status, '') not in ('cancelled', 'anulado');

    v_credit_remaining := greatest(0, v_cred_rec.amount - v_direct_paid);
    v_applied := least(v_credit_remaining, v_general_pool);
    v_general_pool := v_general_pool - v_applied;
    v_credit_remaining := v_credit_remaining - v_applied;

    if v_credit_remaining <= 0.01 then
      v_new_status := 'paid';
    elsif (v_direct_paid + v_applied) > 0.01 then
      v_new_status := 'partially_paid';
    else
      v_new_status := 'pending';
    end if;

    if v_cred_rec.status is distinct from v_new_status then
      update public.credits
      set status = v_new_status
      where id = v_cred_rec.id;
    end if;
  end loop;

  perform set_config('tenderito.syncing_credit_statuses', '0', true);
end;
$$;

-- 2. Trigger function para payments y credits
create or replace function public.tg_sync_credit_statuses()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_store_id uuid;
begin
  if current_setting('tenderito.syncing_credit_statuses', true) = '1' then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    v_customer_id := old.customer_id;
    v_store_id := old.store_id;
  else
    v_customer_id := new.customer_id;
    v_store_id := new.store_id;
  end if;

  perform public.recalculate_customer_credit_statuses(v_customer_id, v_store_id);
  return coalesce(new, old);
end;
$$;

-- Trigger en payments (después de insertar, actualizar o eliminar abonos)
drop trigger if exists trg_payments_sync_credit_statuses on public.payments;
create trigger trg_payments_sync_credit_statuses
  after insert or update of amount, status, credit_id or delete on public.payments
  for each row execute function public.tg_sync_credit_statuses();

-- Trigger en credits (después de insertar, cambiar monto o anular un fiado)
drop trigger if exists trg_credits_sync_credit_statuses on public.credits;
create trigger trg_credits_sync_credit_statuses
  after insert or update of amount, status or delete on public.credits
  for each row execute function public.tg_sync_credit_statuses();

-- 3. Backfill inicial: actualizar todos los fiados históricos existentes
do $$
declare
  r record;
begin
  for r in
    select distinct customer_id, store_id
    from public.credits
    where coalesce(status, '') not in ('cancelled', 'anulado')
  loop
    perform public.recalculate_customer_credit_statuses(r.customer_id, r.store_id);
  end loop;
end $$;
