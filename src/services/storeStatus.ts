import { Linking } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from '../lib/supabase';
import { showAlert } from '../components/ui/AlertModal';
import { getSupportWhatsApp } from './plans';

export const INACTIVE_STORE_TITLE = 'Tienda inactiva';
export const INACTIVE_STORE_MESSAGE =
  'Tu tienda se encuentra inactiva. Contáctanos por soporte para reactivarla.';

let lastNotifiedAt = 0;
let inFlightCheck: { userId: string; promise: Promise<boolean> } | null = null;
let lastCheckResult: { userId: string; inactive: boolean; at: number } | null = null;

export function resetInactiveStoreNotification(): void {
  lastNotifiedAt = 0;
  lastCheckResult = null;
}

export async function openSupportForInactiveStore(): Promise<void> {
  try {
    const phone = await getSupportWhatsApp();
    const msg = encodeURIComponent(
      'Hola, mi tienda se encuentra inactiva en Tenderito y necesito ayuda para reactivarla.',
    );
    Linking.openURL(`https://wa.me/${phone}?text=${msg}`);
  } catch {}
}

export function showInactiveStoreAlert(): void {
  const now = Date.now();
  if (now - lastNotifiedAt < 3000) return;
  lastNotifiedAt = now;

  showAlert({
    title: INACTIVE_STORE_TITLE,
    message: INACTIVE_STORE_MESSAGE,
    type: 'destructive',
    buttons: [
      {
        text: 'Contactar soporte',
        onPress: () => {
          openSupportForInactiveStore();
        },
      },
      {
        text: 'Entendido',
        style: 'cancel',
      },
    ],
  });
}

/**
 * Verifica si las tiendas asociadas al usuario (por owner_id o store_memberships)
 * y/o su registro en profiles están marcadas como `subscription_status = 'inactive'`.
 * Solo aplica a usuarios de tipo tienda/tendero. Ante error de red u offline retorna false.
 */
export async function isStoreInactive(userId: string): Promise<boolean> {
  if (!userId) return false;

  try {
    const net = await NetInfo.fetch();
    if (!net.isConnected || net.isInternetReachable === false) {
      return false;
    }
  } catch {}

  if (inFlightCheck && inFlightCheck.userId === userId) {
    return inFlightCheck.promise;
  }

  if (
    lastCheckResult &&
    lastCheckResult.userId === userId &&
    Date.now() - lastCheckResult.at < 4000
  ) {
    return lastCheckResult.inactive;
  }

  const checkPromise = (async (): Promise<boolean> => {
    try {
      const [ownedRes, membershipsRes, profileRes] = await Promise.all([
        supabase
          .from('stores')
          .select('id, subscription_status')
          .eq('owner_id', userId),
        supabase
          .from('store_memberships')
          .select('store_id')
          .eq('user_id', userId),
        supabase
          .from('profiles')
          .select('subscription_status')
          .eq('id', userId)
          .maybeSingle(),
      ]);

      const profileStatus = String(profileRes.data?.subscription_status || '')
        .trim()
        .toLowerCase();
      if (profileStatus === 'inactive') {
        lastCheckResult = { userId, inactive: true, at: Date.now() };
        return true;
      }

      const ownedIds = new Set<string>();
      const storeStatuses: string[] = [];

      if (!ownedRes.error && Array.isArray(ownedRes.data)) {
        for (const row of ownedRes.data) {
          if (row?.id) ownedIds.add(row.id);
          if (row?.subscription_status != null) {
            storeStatuses.push(String(row.subscription_status).trim().toLowerCase());
          }
        }
      }

      if (!membershipsRes.error && Array.isArray(membershipsRes.data)) {
        const missingIds = membershipsRes.data
          .map(m => m?.store_id)
          .filter((id): id is string => Boolean(id) && !ownedIds.has(id));

        if (missingIds.length > 0) {
          const memberStoresRes = await supabase
            .from('stores')
            .select('id, subscription_status')
            .in('id', missingIds);

          if (!memberStoresRes.error && Array.isArray(memberStoresRes.data)) {
            for (const row of memberStoresRes.data) {
              if (row?.subscription_status != null) {
                storeStatuses.push(String(row.subscription_status).trim().toLowerCase());
              }
            }
          }
        }
      }

      const result = storeStatuses.length > 0 && storeStatuses.every(s => s === 'inactive');
      lastCheckResult = { userId, inactive: result, at: Date.now() };
      return result;
    } catch {
      return false;
    } finally {
      if (inFlightCheck?.userId === userId) {
        inFlightCheck = null;
      }
    }
  })();

  inFlightCheck = { userId, promise: checkPromise };
  return checkPromise;
}
