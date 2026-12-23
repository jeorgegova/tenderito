import { supabase } from '../lib/supabase';
import { getActiveStoreId } from './storeContext';
import { getBogotaTodayYMD } from '../utils/format';
import type { CashflowEntry, CashflowEntryType, ExpenseCategory } from '../types';

export const DEFAULT_EXPENSE_CATEGORY_NAMES = [
  'Surtido / Proveedores',
  'Arriendo',
  'Servicios públicos',
  'Nómina / Turnos',
  'Domicilios / Transporte',
  'Otros gastos',
];

function bogotaDateToUtcBounds(startYmd: string, endYmd: string) {
  const startUtc = new Date(`${startYmd}T00:00:00-05:00`).toISOString();
  const endDateObj = new Date(`${endYmd}T00:00:00-05:00`);
  endDateObj.setUTCDate(endDateObj.getUTCDate() + 1);
  const endUtc = endDateObj.toISOString();
  return { startUtc, endUtc };
}

export async function fetchExpenseCategories(): Promise<ExpenseCategory[]> {
  const storeId = await getActiveStoreId();
  if (!storeId) return [];

  const { data, error } = await supabase
    .from('store_expense_categories')
    .select('*')
    .eq('store_id', storeId)
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('[finances] Error cargando categorías:', error.message);
    return [];
  }

  if (data && data.length > 0) {
    return data.map((r: any) => ({
      ...r,
      default_amount: r.default_amount != null ? Number(r.default_amount) : null,
    }));
  }

  try {
    const seedRows = DEFAULT_EXPENSE_CATEGORY_NAMES.map(name => ({
      store_id: storeId,
      name,
      default_amount: null,
      is_active: true,
    }));
    const { data: seeded } = await supabase
      .from('store_expense_categories')
      .insert(seedRows)
      .select('*');
    if (seeded?.length) {
      return seeded.map((r: any) => ({
        ...r,
        default_amount: r.default_amount != null ? Number(r.default_amount) : null,
      }));
    }
  } catch (_seedErr) {}

  return [];
}

export async function createExpenseCategory(
  name: string,
  defaultAmount?: number | null,
): Promise<{ success: boolean; category?: ExpenseCategory; error?: string }> {
  const storeId = await getActiveStoreId();
  if (!storeId) return { success: false, error: 'Tienda no seleccionada.' };
  const cleanName = name.trim();
  if (!cleanName) return { success: false, error: 'El nombre de la categoría es requerido.' };

  const { data, error } = await supabase
    .from('store_expense_categories')
    .insert({
      store_id: storeId,
      name: cleanName,
      default_amount: defaultAmount && defaultAmount > 0 ? defaultAmount : null,
      is_active: true,
    })
    .select('*')
    .single();

  if (error) return { success: false, error: error.message };
  return {
    success: true,
    category: {
      ...data,
      default_amount: data.default_amount != null ? Number(data.default_amount) : null,
    },
  };
}

export async function updateExpenseCategory(
  id: string,
  name: string,
  defaultAmount?: number | null,
): Promise<{ success: boolean; error?: string }> {
  const cleanName = name.trim();
  if (!cleanName) return { success: false, error: 'El nombre de la categoría es requerido.' };

  const { error } = await supabase
    .from('store_expense_categories')
    .update({
      name: cleanName,
      default_amount: defaultAmount && defaultAmount > 0 ? defaultAmount : null,
    })
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteExpenseCategory(
  id: string,
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from('store_expense_categories')
    .update({ is_active: false })
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchCashflowEntries(params: {
  startDate: string;
  endDate: string;
}): Promise<CashflowEntry[]> {
  const storeId = await getActiveStoreId();
  if (!storeId) return [];

  const { data, error } = await supabase
    .from('store_cashflow_entries')
    .select('*')
    .eq('store_id', storeId)
    .gte('entry_date', params.startDate)
    .lte('entry_date', params.endDate)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[finances] Error cargando movimientos:', error.message);
    return [];
  }

  return (data || []).map((r: any) => ({
    ...r,
    cash_amount: Number(r.cash_amount || 0),
    transfer_amount: Number(r.transfer_amount || 0),
    amount: Number(r.amount || 0),
  }));
}

export interface SaveCashflowEntryInput {
  entry_type: CashflowEntryType;
  category_id?: string | null;
  category_name?: string | null;
  cash_amount: number;
  transfer_amount: number;
  entry_date?: string;
  notes?: string | null;
}

export async function createCashflowEntry(
  input: SaveCashflowEntryInput,
): Promise<{ success: boolean; entry?: CashflowEntry; error?: string }> {
  const storeId = await getActiveStoreId();
  if (!storeId) return { success: false, error: 'Tienda no seleccionada.' };

  const cash = Math.max(0, Number(input.cash_amount || 0));
  const transfer = Math.max(0, Number(input.transfer_amount || 0));
  const total = cash + transfer;
  if (total <= 0) {
    return { success: false, error: 'El valor total debe ser mayor a cero.' };
  }

  const { data, error } = await supabase
    .from('store_cashflow_entries')
    .insert({
      store_id: storeId,
      entry_type: input.entry_type,
      category_id: input.entry_type === 'expense' ? input.category_id || null : null,
      category_name: input.entry_type === 'expense' ? input.category_name || null : null,
      cash_amount: cash,
      transfer_amount: transfer,
      amount: total,
      entry_date: input.entry_date || getBogotaTodayYMD(),
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single();

  if (error) return { success: false, error: error.message };
  return {
    success: true,
    entry: {
      ...data,
      cash_amount: Number(data.cash_amount || 0),
      transfer_amount: Number(data.transfer_amount || 0),
      amount: Number(data.amount || 0),
    },
  };
}

export async function updateCashflowEntry(
  id: string,
  input: SaveCashflowEntryInput,
): Promise<{ success: boolean; error?: string }> {
  const cash = Math.max(0, Number(input.cash_amount || 0));
  const transfer = Math.max(0, Number(input.transfer_amount || 0));
  const total = cash + transfer;
  if (total <= 0) {
    return { success: false, error: 'El valor total debe ser mayor a cero.' };
  }

  const { error } = await supabase
    .from('store_cashflow_entries')
    .update({
      entry_type: input.entry_type,
      category_id: input.entry_type === 'expense' ? input.category_id || null : null,
      category_name: input.entry_type === 'expense' ? input.category_name || null : null,
      cash_amount: cash,
      transfer_amount: transfer,
      amount: total,
      entry_date: input.entry_date || getBogotaTodayYMD(),
      notes: input.notes?.trim() || null,
    })
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteCashflowEntry(
  id: string,
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from('store_cashflow_entries')
    .delete()
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export interface ConfirmedPaymentsReference {
  total: number;
  cashTotal: number;
  transferTotal: number;
  count: number;
}

/**
 * Consulta los abonos confirmados de fiados en el período [startDate, endDate]
 * únicamente como dato informativo de referencia para el cuadre de caja.
 */
export async function fetchConfirmedPaymentsReference(params: {
  startDate: string;
  endDate: string;
}): Promise<ConfirmedPaymentsReference> {
  const storeId = await getActiveStoreId();
  if (!storeId) return { total: 0, cashTotal: 0, transferTotal: 0, count: 0 };

  try {
    const { startUtc, endUtc } = bogotaDateToUtcBounds(params.startDate, params.endDate);
    const { data, error } = await supabase
      .from('payments')
      .select('amount, status, payment_method, payment_date')
      .eq('store_id', storeId)
      .gte('payment_date', startUtc)
      .lt('payment_date', endUtc);

    if (error || !data) return { total: 0, cashTotal: 0, transferTotal: 0, count: 0 };

    let total = 0;
    let cashTotal = 0;
    let transferTotal = 0;
    let count = 0;

    for (const row of data as any[]) {
      const st = String(row.status || 'completed').toLowerCase();
      if (
        st === 'cancelled' ||
        st === 'anulado' ||
        st === 'pending_confirmation' ||
        st === 'rejected'
      ) {
        continue;
      }
      const amt = Number(row.amount || 0);
      if (amt <= 0) continue;
      total += amt;
      count += 1;
      if (row.payment_method === 'transfer') transferTotal += amt;
      else cashTotal += amt;
    }

    return { total, cashTotal, transferTotal, count };
  } catch (_e) {
    return { total: 0, cashTotal: 0, transferTotal: 0, count: 0 };
  }
}
