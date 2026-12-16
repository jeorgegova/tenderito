import { supabase } from '../lib/supabase';
import { getActiveStoreId } from './storeContext';
import { scheduleSync } from './sync';
import { getDbConnection, executeQuery, executeInTransaction } from '../database/db';
import type { Payment, StorePaymentAccount, TransferPaymentItem } from '../types';

async function invokePushNotification(payload: Record<string, any>) {
  try {
    let res = await supabase.functions.invoke('push-notification', { body: payload });
    if (res.error) {
      res = await supabase.functions.invoke('push-notifications', { body: payload });
    }
    if (res.error) {
      console.warn('[transferPayments] Error invocando Edge Function push:', res.error.message);
    }
  } catch (err) {
    console.warn('[transferPayments] Excepción invocando Edge Function push:', err);
  }
}

export interface MobileReceiptFile {
  uri: string;
  type?: string;
  fileName?: string;
}

export interface SubmitTransferPaymentParams {
  storeId: string;
  customerId: string;
  customerName: string;
  amount: number;
  account: StorePaymentAccount;
  file: MobileReceiptFile;
  notes?: string;
}

/**
 * Sube el comprobante a Storage y registra el abono por transferencia
 * en estado 'pending_confirmation' (no descuenta saldo hasta confirmación del tendero).
 */
export async function submitCustomerTransferPayment(
  params: SubmitTransferPaymentParams,
): Promise<{ success: boolean; payment?: Payment; error?: string }> {
  try {
    const mimeType = params.file.type || 'image/jpeg';
    const ext = mimeType.includes('png')
      ? 'png'
      : mimeType.includes('webp')
      ? 'webp'
      : 'jpg';
    const receiptPath = `${params.storeId}/${params.customerId}/${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}.${ext}`;

    const resp = await fetch(params.file.uri);
    const arrayBuffer: ArrayBuffer =
      typeof resp.arrayBuffer === 'function'
        ? await resp.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            resp
              .blob()
              .then(blob => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as ArrayBuffer);
                reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
                reader.readAsArrayBuffer(blob);
              })
              .catch(reject);
          });

    const { error: uploadError } = await supabase.storage
      .from('payment-receipts')
      .upload(receiptPath, arrayBuffer, {
        contentType: mimeType,
        upsert: false,
      });

    if (uploadError) {
      return {
        success: false,
        error: `No se pudo subir el comprobante: ${uploadError.message}`,
      };
    }

    const { data: urlData } = supabase.storage
      .from('payment-receipts')
      .getPublicUrl(receiptPath);
    const receiptUrl = urlData?.publicUrl || '';

    const { data, error } = await supabase.rpc('submit_customer_transfer_payment', {
      p_store_id: params.storeId,
      p_customer_id: params.customerId,
      p_amount: params.amount,
      p_transfer_account: params.account,
      p_receipt_url: receiptUrl,
      p_receipt_path: receiptPath,
      p_notes: params.notes?.trim() || null,
    });

    if (error) {
      await supabase.storage.from('payment-receipts').remove([receiptPath]).catch(() => {});
      return { success: false, error: error.message || 'No se pudo registrar el abono.' };
    }

    // Notificar al tendero en segundo plano
    invokePushNotification({
      type: 'transfer_pending',
      store_id: params.storeId,
      customer_id: params.customerId,
      customer_name: params.customerName,
      bank_name: params.account.bank_name,
      amount: params.amount,
      payment_id: data?.id,
    });

    return { success: true, payment: data as Payment };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error inesperado enviando el abono.',
    };
  }
}

/**
 * Envía un recordatorio al tendero sobre un abono pendiente (máximo 1 cada 24h).
 */
export async function remindPendingTransferPayment(params: {
  paymentId: string;
  storeId: string;
  customerId: string;
  customerName: string;
  amount: number;
  bankName?: string;
}): Promise<{ success: boolean; payment?: Payment; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('remind_pending_transfer_payment', {
      p_payment_id: params.paymentId,
    });

    if (error) {
      return { success: false, error: error.message || 'No se pudo enviar el recordatorio.' };
    }

    invokePushNotification({
      type: 'transfer_reminder',
      store_id: params.storeId,
      customer_id: params.customerId,
      customer_name: params.customerName,
      bank_name: params.bankName || 'tu cuenta',
      amount: params.amount,
      payment_id: params.paymentId,
    });

    return { success: true, payment: data as Payment };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error enviando el recordatorio.',
    };
  }
}

/**
 * Consulta la bandeja de abonos por transferencia de la tienda activa.
 */
export async function fetchStoreTransferPayments(
  storeId?: string | null,
  statusFilter?: string | null,
  options?: {
    search?: string;
    date?: string; // YYYY-MM-DD
    limit?: number;
    offset?: number;
  },
): Promise<TransferPaymentItem[]> {
  const resolvedStoreId = storeId || (await getActiveStoreId());
  if (!resolvedStoreId) return [];

  const { data, error } = await supabase.rpc('get_store_transfer_payments', {
    p_store_id: resolvedStoreId,
    p_status: statusFilter ?? null,
    p_search: options?.search?.trim() || null,
    p_date: options?.date || null,
    p_limit: options?.limit ?? 25,
    p_offset: options?.offset ?? 0,
  });

  if (error) {
    console.error('[transferPayments] Error cargando abonos:', error);
    return [];
  }

  return (data || []).map((row: any) => ({
    ...row,
    amount: Number(row.amount || 0),
  }));
}

/**
 * Obtiene la cantidad de abonos por transferencia pendientes de confirmación para la tienda activa.
 */
export async function fetchPendingTransferCount(storeId?: string | null): Promise<number> {
  const resolvedStoreId = storeId || (await getActiveStoreId());
  if (!resolvedStoreId) return 0;

  const { count, error } = await supabase
    .from('payments')
    .select('id', { count: 'exact', head: true })
    .eq('store_id', resolvedStoreId)
    .eq('payment_method', 'transfer')
    .eq('status', 'pending_confirmation');

  if (error) return 0;
  return count || 0;
}

/**
 * El tendero confirma o rechaza un abono por transferencia.
 */
export async function reviewTransferPayment(params: {
  paymentId: string;
  action: 'confirm' | 'reject';
  rejectionReason?: string;
  storeId: string;
  customerId: string;
  amount: number;
}): Promise<{ success: boolean; payment?: Payment; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('review_transfer_payment', {
      p_payment_id: params.paymentId,
      p_action: params.action,
      p_rejection_reason: params.rejectionReason?.trim() || null,
    });

    if (error) {
      return { success: false, error: error.message || 'No se pudo procesar el abono.' };
    }

    // Notificar al cliente en segundo plano
    invokePushNotification({
      type: params.action === 'confirm' ? 'transfer_confirmed' : 'transfer_rejected',
      store_id: params.storeId,
      customer_id: params.customerId,
      amount: params.amount,
      payment_id: params.paymentId,
      rejection_reason: params.rejectionReason?.trim() || '',
    });

    // Actualizar SQLite local de inmediato para que la libreta y saldo reflejen el cambio al instante
    try {
      const db = await getDbConnection();
      const nowIso = new Date().toISOString();
      const nextStatus = params.action === 'confirm' ? 'completed' : 'rejected';
      await executeInTransaction(db, async () => {
        await executeQuery(
          db,
          `UPDATE payments
           SET status = ?,
               confirmed_at = ?,
               rejection_reason = ?,
               updated_at = ?
           WHERE server_id = ? OR local_id = ?;`,
          [
            nextStatus,
            (data as any)?.confirmed_at || nowIso,
            params.action === 'reject' ? params.rejectionReason?.trim() || null : null,
            nowIso,
            params.paymentId,
            params.paymentId,
          ],
        );

        if (params.action === 'confirm') {
          await executeQuery(
            db,
            `UPDATE customers
             SET current_balance = MAX(0, current_balance - ?),
                 free_plan_selected = CASE WHEN (current_balance - ?) <= 0 THEN 0 ELSE free_plan_selected END
             WHERE (local_id = ? OR server_id = ?) AND (store_id = ? OR store_id IS NULL OR store_id = "");`,
            [params.amount, params.amount, params.customerId, params.customerId, params.storeId],
          );
        }
      });
    } catch (_localErr) {}

    // Sincronizar SQLite local de la tienda para reflejar el nuevo saldo y estado
    scheduleSync(150);

    return { success: true, payment: data as Payment };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error al procesar la confirmación.',
    };
  }
}
