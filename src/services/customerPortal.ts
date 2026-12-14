import {supabase} from '../lib/supabase';
import {getBogotaMonthRangeUtc} from '../utils/format';

function toBogotaMonthKey(dateInput?: string | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const year = parts.find(p => p.type === 'year')?.value;
  const month = parts.find(p => p.type === 'month')?.value;
  return year && month ? `${year}-${month}` : '';
}

export async function findCustomerForActivation(documentNumber: string) {
  const {data, error} = await supabase.rpc('find_customer_for_activation', {
    p_document_number: documentNumber,
  });
  if (error) throw error;
  return data?.[0] ?? null;
}

export interface CustomerPortalFilters {
  month?: string; // 'YYYY-MM' o 'all'
  storeId?: string | null;
}

export async function fetchCustomerPortal(filters: CustomerPortalFilters = {}) {
  const {month, storeId} = filters;
  
  // Obtener usuario actual: primero de la sesión local activa (rápido sin red) o getUser como respaldo
  const {data: {session}} = await supabase.auth.getSession();
  let currentUser = session?.user ?? null;
  if (!currentUser) {
    const {data: {session: refreshed}} = await supabase.auth.refreshSession().catch(() => ({data: {session: null}} as any));
    currentUser = refreshed?.user ?? null;
  }
  if (!currentUser) {
    const {data: {user: fetchedUser}} = await supabase.auth.getUser();
    currentUser = fetchedUser;
  }
  if (!currentUser) throw new Error('No autenticado');

  // 1. Obtener los datos del cliente directamente por su user_id (o fallback a customer_id de metadata)
  let {data: customer, error: customerError} = await supabase
    .from('customers')
    .select('*')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  if (!customer && currentUser.user_metadata?.customer_id) {
    const {data: fallbackCust} = await supabase
      .from('customers')
      .select('*')
      .eq('id', currentUser.user_metadata.customer_id)
      .maybeSingle();
    customer = fallbackCust;
  }

  if (customerError && !customer) throw customerError;
  if (!customer) throw new Error('Cliente no registrado o vinculado');

  // 2. Tiendas vinculadas (saldo acumulado por tienda)
  let {data: stores, error: storesError} = await supabase
    .from('customer_stores')
    .select(
      'customer_id, store_id, current_balance, credit_limit, active, stores(store_name, phone, address, payment_accounts)',
    )
    .eq('customer_id', customer.id)
    .eq('active', true);

  if (storesError && String(storesError.message || '').includes('payment_accounts')) {
    const fallbackRes = await supabase
      .from('customer_stores')
      .select(
        'customer_id, store_id, current_balance, credit_limit, active, stores(store_name, phone, address)',
      )
      .eq('customer_id', customer.id)
      .eq('active', true);
    stores = fallbackRes.data as any;
    storesError = fallbackRes.error;
  }
  if (storesError) throw storesError;

  // 3. Consultas de créditos y abonos filtradas directamente en Supabase por mes y tienda
  let creditsQuery = supabase
    .from('credits')
    .select('*, stores(store_name, address)')
    .eq('customer_id', customer.id)
    .order('created_at', {ascending: false});

  let paymentsQuery = supabase
    .from('payments')
    .select('*, stores(store_name, address)')
    .eq('customer_id', customer.id)
    .order('payment_date', {ascending: false});

  if (storeId) {
    creditsQuery = creditsQuery.eq('store_id', storeId);
    paymentsQuery = paymentsQuery.eq('store_id', storeId);
  }

  if (month && month !== 'all') {
    try {
      const {startUtc, endUtc} = getBogotaMonthRangeUtc(month);
      creditsQuery = creditsQuery
        .gte('created_at', startUtc)
        .lt('created_at', endUtc);

      paymentsQuery = paymentsQuery
        .gte('payment_date', startUtc)
        .lt('payment_date', endUtc);
    } catch (_e) {}
  }

  const [
    {data: credits, error: creditsError},
    {data: payments, error: paymentsError},
  ] = await Promise.all([creditsQuery, paymentsQuery]);

  if (creditsError) throw creditsError;
  if (paymentsError) throw paymentsError;

  return {
    customer,
    stores: stores ?? [],
    credits: credits ?? [],
    payments: payments ?? [],
  };
}

/**
 * Obtiene el conteo ligero de movimientos (fiados + abonos) por mes ('YYYY-MM')
 * para mostrar cuántos movimientos hay en cada mes dentro del selector de mes.
 */
export async function fetchCustomerMonthlyCounts(
  customerId: string,
  storeId: string,
): Promise<{ counts: Record<string, number>; total: number }> {
  if (!customerId || !storeId) return { counts: {}, total: 0 };

  const [credRes, payRes] = await Promise.all([
    supabase
      .from('credits')
      .select('created_at')
      .eq('customer_id', customerId)
      .eq('store_id', storeId),
    supabase
      .from('payments')
      .select('payment_date, created_at')
      .eq('customer_id', customerId)
      .eq('store_id', storeId),
  ]);

  const counts: Record<string, number> = {};
  let total = 0;

  for (const c of credRes.data ?? []) {
    const key = toBogotaMonthKey(c.created_at);
    if (/^\d{4}-\d{2}$/.test(key)) {
      counts[key] = (counts[key] || 0) + 1;
      total += 1;
    }
  }

  for (const p of payRes.data ?? []) {
    const key = toBogotaMonthKey(p.payment_date || p.created_at);
    if (/^\d{4}-\d{2}$/.test(key)) {
      counts[key] = (counts[key] || 0) + 1;
      total += 1;
    }
  }

  return { counts, total };
}

export interface UpdateCustomerProfileInput {
  name: string;
  phone?: string | null;
}

/**
 * Permite al cliente autenticado actualizar su propio nombre y teléfono.
 */
export async function updateCustomerProfile(
  input: UpdateCustomerProfileInput,
): Promise<{ success: boolean; error?: string }> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const currentUser = session?.user;
    if (!currentUser) throw new Error('Usuario no autenticado');

    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('El nombre no puede estar vacío');
    const cleanPhone = input.phone ? input.phone.replace(/[^0-9+]/g, '') : null;

    // 1. Intentar vía función segura RPC
    const { error: rpcErr } = await supabase.rpc('update_customer_self', {
      p_name: cleanName,
      p_phone: cleanPhone,
    });

    if (rpcErr) {
      // 2. Fallback a update directo sobre la tabla customers
      const { error: directErr } = await supabase
        .from('customers')
        .update({
          name: cleanName,
          phone: cleanPhone,
        })
        .eq('user_id', currentUser.id);

      if (directErr) throw directErr;
    }

    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Error actualizando datos de cliente' };
  }
}
