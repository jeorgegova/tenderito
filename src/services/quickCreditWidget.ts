import { NativeModules, Platform } from 'react-native';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@env';
import type { Customer } from '../types';

const nativeWidget = NativeModules.QuickCreditWidget as
  | {
      syncCustomers?: (customersJson: string) => void;
      syncSession?: (
        supabaseUrl: string,
        supabaseAnonKey: string,
        accessToken: string,
        refreshToken: string,
        userId: string,
        storeId: string,
      ) => void;
      consumePendingCredits?: () => Promise<string>;
      clearCustomers?: () => void;
    }
  | undefined;

/**
 * Envía la lista de clientes locales al widget nativo de Android
 * (SharedPreferences) para el selector rápido de fiados desde el home.
 */
export function syncWidgetCustomers(customers: Customer[]): void {
  if (Platform.OS !== 'android' || !nativeWidget?.syncCustomers) return;
  try {
    const payload = customers
      .map(c => ({
        id: c.id || c.server_id || c.local_id || '',
        name: (c.alias?.trim() ? `${c.name} (${c.alias.trim()})` : c.name || '').trim(),
        balance: Math.round(Number(c.current_balance || 0)),
      }))
      .filter(c => Boolean(c.id) && Boolean(c.name));

    nativeWidget.syncCustomers(JSON.stringify(payload));
  } catch {}
}

/**
 * Sincroniza la sesión del tendero y credenciales públicas de Supabase con el widget
 * para permitir registrar fiados directamente desde la pantalla de inicio sin abrir la app.
 */
export function syncWidgetSession(params: {
  accessToken?: string | null;
  refreshToken?: string | null;
  userId?: string | null;
  storeId?: string | null;
}): void {
  if (Platform.OS !== 'android' || !nativeWidget?.syncSession) return;
  try {
    if (!params.accessToken || !params.userId || !params.storeId) return;
    nativeWidget.syncSession(
      SUPABASE_URL || '',
      SUPABASE_ANON_KEY || '',
      params.accessToken,
      params.refreshToken || '',
      params.userId,
      params.storeId,
    );
  } catch {}
}

export interface PendingWidgetCredit {
  customer_id: string;
  amount: number;
  concept: string;
}

/**
 * Procesa cualquier fiado guardado sin internet desde el widget nativo
 * enviándolo a través del flujo normal Offline-First (`createCredit`).
 */
export async function flushPendingWidgetCredits(
  createCreditFn: (input: {
    customer_id: string;
    concept: string;
    amount: number;
    due_date: null;
  }) => Promise<unknown>,
): Promise<number> {
  if (Platform.OS !== 'android' || !nativeWidget?.consumePendingCredits) return 0;
  try {
    const raw = await nativeWidget.consumePendingCredits();
    if (!raw || raw === '[]') return 0;
    const items = JSON.parse(raw) as PendingWidgetCredit[];
    if (!Array.isArray(items) || items.length === 0) return 0;

    let flushed = 0;
    for (const item of items) {
      if (!item?.customer_id || !Number(item?.amount)) continue;
      try {
        await createCreditFn({
          customer_id: item.customer_id,
          concept: (item.concept || 'Fiado rápido').trim(),
          amount: Number(item.amount),
          due_date: null,
        });
        flushed += 1;
      } catch (err) {
        console.warn('[quickCreditWidget] Error procesando fiado pendiente:', err);
      }
    }
    return flushed;
  } catch {
    return 0;
  }
}

/**
 * Limpia los clientes y sesión guardados en el widget nativo (al cerrar sesión o cambiar a portal cliente).
 */
export function clearWidgetCustomers(): void {
  if (Platform.OS !== 'android' || !nativeWidget?.clearCustomers) return;
  try {
    nativeWidget.clearCustomers();
  } catch {}
}
