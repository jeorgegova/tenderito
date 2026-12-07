-- ==============================================================================
-- 29_server_credit_payment_statuses.sql
-- Calcula en el servidor (PostgreSQL) el estado real de pago ('paid',
-- 'partially_paid' o null) de TODOS los fiados de un cliente por tienda,
-- reconciliando abonos directos + abonos generales (FIFO) y el saldo real
-- en customer_stores.current_balance.
-- Así las etiquetas siempre son exactas aunque el cliente filtre por un mes.
-- ==============================================================================

create or replace function public.get_customer_credit_payment_statuses(
  p_customer_id uuid,
  p_store_id uuid default null
)
returns table (
  credit_id uuid,
  store_id uuid,
  payment_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_store_rec record;
  v_cred_rec record;
  v_total_credits numeric;
  v_total_payments numeric;
  v_real_balance numeric;
  v_effective_paid numeric;
  v_direct_paid numeric;
  v_general_pool numeric;
  v_credit_remaining numeric;
  v_applied numeric;
begin
  if v_uid is null then
    raise exception 'No autenticado';
  end if;

  -- Validar autorización: o es el mismo cliente o pertenece a la tienda consultada
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.user_id = v_uid
  ) and not exists (
    select 1 from public.stores s
    where (p_store_id is null or s.id = p_store_id)
      and (
        s.owner_id = v_uid
        or exists (
          select 1 from public.store_memberships m
          where m.store_id = s.id and m.user_id = v_uid
        )
      )
  ) then
    raise exception 'No autorizado para consultar los estados de pago de este cliente';
  end if;

  -- Iterar por cada tienda involucrada
  for v_store_rec in
    select distinct c.store_id
    from public.credits c
    where c.customer_id = p_customer_id
      and (p_store_id is null or c.store_id = p_store_id)
      and coalesce(c.status, '') not in ('cancelled', 'anulado')
  loop
    -- Total fiado activo en la tienda
    select coalesce(sum(c.amount), 0)
    into v_total_credits
    from public.credits c
    where c.customer_id = p_customer_id
      and c.store_id = v_store_rec.store_id
      and coalesce(c.status, '') not in ('cancelled', 'anulado');

    -- Total abonado activo en la tienda
    select coalesce(sum(p.amount), 0)
    into v_total_payments
    from public.payments p
    where p.customer_id = p_customer_id
      and p.store_id = v_store_rec.store_id
      and coalesce(p.status, '') not in ('cancelled', 'anulado');

    -- Saldo real registrado en customer_stores
    select cs.current_balance
    into v_real_balance
    from public.customer_stores cs
    where cs.customer_id = p_customer_id
      and cs.store_id = v_store_rec.store_id
    limit 1;

    -- Si el saldo real es 0, todo está pagado; si es menor que (fiados - abonos), usar la diferencia real
    if v_real_balance is not null then
      v_effective_paid := greatest(v_total_payments, greatest(0, v_total_credits - v_real_balance));
    else
      v_effective_paid := v_total_payments;
    end if;

    -- Pool general = pagos totales efectivos menos los pagos ligados directamente a un credit_id
    select coalesce(sum(p.amount), 0)
    into v_direct_paid
    from public.payments p
    where p.customer_id = p_customer_id
      and p.store_id = v_store_rec.store_id
      and p.credit_id is not null
      and coalesce(p.status, '') not in ('cancelled', 'anulado');

    v_general_pool := greatest(0, v_effective_paid - v_direct_paid);

    -- Recorrer los créditos del más antiguo al más reciente (FIFO)
    for v_cred_rec in
      select c.id, c.amount
      from public.credits c
      where c.customer_id = p_customer_id
        and c.store_id = v_store_rec.store_id
        and coalesce(c.status, '') not in ('cancelled', 'anulado')
      order by c.created_at asc, c.id asc
    loop
      -- Abonos específicos a este crédito
      select coalesce(sum(p.amount), 0)
      into v_direct_paid
      from public.payments p
      where p.credit_id = v_cred_rec.id
        and coalesce(p.status, '') not in ('cancelled', 'anulado');

      v_credit_remaining := greatest(0, v_cred_rec.amount - v_direct_paid);
      v_applied := least(v_credit_remaining, v_general_pool);
      v_general_pool := v_general_pool - v_applied;
      v_credit_remaining := v_credit_remaining - v_applied;

      credit_id := v_cred_rec.id;
      store_id := v_store_rec.store_id;

      if v_credit_remaining <= 0.01 then
        payment_status := 'paid';
      elsif (v_direct_paid + v_applied) > 0.01 then
        payment_status := 'partially_paid';
      else
        payment_status := null;
      end if;

      return next;
    end loop;
  end loop;
end;
$$;

revoke all on function public.get_customer_credit_payment_statuses(uuid, uuid) from public;
grant execute on function public.get_customer_credit_payment_statuses(uuid, uuid) to authenticated;
