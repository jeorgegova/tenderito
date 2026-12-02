import {supabase} from '../lib/supabase';
import type {Customer, NewCustomerInput, Profile} from '../types';
import {PLAN_LIMITS, type SubscriptionPlan} from '../theme';
import {getDbConnection, getData, executeQuery} from '../database/db';
import {ESTADO_SINCRONIZACION} from '../database/synchronizationStatus';
import {generateLocalId} from '../utils/id';
import {formatDateDisplay} from '../utils/format';
import {calculateSubscriptionStatus} from './plans';
import {getLocalSubscriptionPlans} from '../database/tables/plans';
import {
  sincronizar,
  insertOrReplaceCustomer,
  scheduleSync,
} from './sync';
import {getActiveStoreId} from './storeContext';

/**
 * Consulta la lista de clientes con prioridad absoluta Offline-First (SQLite local como fuente de verdad).
 * Retorna inmediatamente los registros locales disponibles sin bloquear la interfaz.
 */
export async function fetchCustomers(search?: string): Promise<Customer[]> {
  const activeStoreId = await getActiveStoreId();

  try {
    const db = await getDbConnection();
    let sql = 'SELECT * FROM customers';
    const params: any[] = [];

    if (activeStoreId) {
      sql +=
        ' WHERE (store_id = ? OR store_id IS NULL OR store_id = "" OR store_id = "null")';
      params.push(activeStoreId);
    } else {
      sql += ' WHERE (1=1)';
    }

    if (search?.trim()) {
      sql += ' AND (name LIKE ? OR alias LIKE ? OR document_number LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }
    sql += ' ORDER BY current_balance DESC;';
    const rows = await getData(db, sql, params);

    return rows.map((r: any) => ({
      id: r.server_id || r.local_id,
      local_id: r.local_id,
      server_id: r.server_id,
      name: r.name,
      document_type: r.document_type,
      document_number: r.document_number,
      phone: r.phone,
      notes: r.notes,
      alias: r.alias,
      credit_limit: Number(r.credit_limit || 0),
      current_balance: Number(r.current_balance || 0),
      free_plan_selected: Number(r.free_plan_selected ?? 1) === 1,
      estadoServidor: (r.sync_status || r.estadoServidor || 'synced') as any,
      created_at: r.created_at,
    }));
  } catch (_dbErr) {
    return [];
  }
}

/**
 * Consulta un cliente por ID (local_id o server_id) directamente desde SQLite local.
 */
export async function fetchCustomerById(id: string): Promise<Customer> {
  const activeStoreId = await getActiveStoreId();
  const db = await getDbConnection();
  let rows: any[] = [];
  if (activeStoreId) {
    rows = await getData(
      db,
      'SELECT * FROM customers WHERE (local_id = ? OR server_id = ?) AND (store_id = ? OR store_id IS NULL OR store_id = "") LIMIT 1;',
      [id, id, activeStoreId],
    );
  }
  if (rows.length === 0) {
    rows = await getData(
      db,
      'SELECT * FROM customers WHERE local_id = ? OR server_id = ? LIMIT 1;',
      [id, id],
    );
  }

  if (rows.length > 0) {
    const r = rows[0];
    return {
      id: r.server_id || r.local_id,
      local_id: r.local_id,
      server_id: r.server_id,
      name: r.name,
      document_type: r.document_type,
      document_number: r.document_number,
      phone: r.phone,
      notes: r.notes,
      alias: r.alias,
      credit_limit: Number(r.credit_limit || 0),
      current_balance: Number(r.current_balance || 0),
      free_plan_selected: Number(r.free_plan_selected ?? 1) === 1,
      estadoServidor: (r.sync_status || r.estadoServidor || 'synced') as any,
      created_at: r.created_at,
    } as Customer;
  }

  // Fallback: Si no está en SQLite local (ej. usuario registrado en otra tienda al consultar historial), buscar en Supabase
  try {
    const {data, error} = await supabase
      .from('customers')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!error && data) {
      return {
        id: data.id,
        local_id: data.id,
        server_id: data.id,
        name: data.name,
        document_type: data.document_type,
        document_number: data.document_number,
        phone: data.phone,
        notes: data.notes,
        alias: data.alias,
        credit_limit: Number(data.credit_limit || 0),
        current_balance: Number(data.current_balance || 0),
        free_plan_selected: Number(data.free_plan_selected ?? 1) === 1,
        estadoServidor: 'synced',
        created_at: data.created_at,
      } as Customer;
    }
  } catch (_e) {}

  throw new Error('Cliente no encontrado localmente');
}

/**
 * La creación y vinculación de clientes es ILIMITADA en todos los planes.
 * El límite de la suscripción aplica exclusivamente a clientes con cartera activa (saldo > 0).
 */
export async function canCreateCustomer(
  _planOrProfile?: SubscriptionPlan | string | Profile | null,
): Promise<{allowed: boolean; count: number; limit: number; effectivePlan: string}> {
  return {
    allowed: true,
    count: 0,
    limit: 999999,
    effectivePlan: 'unlimited',
  };
}

/**
 * Registra un nuevo cliente:
 * 1. Lo guarda primero en la BD local SQLite con estadoServidor = 'pendiente'.
 * 2. Ejecuta inmediatamente el método sincronizar para intentar subirlo a Supabase
 *    y descargar novedades si hay conexión.
 * 3. Retorna de inmediato el cliente para que la UI funcione sin latencia.
 */
export async function createCustomer(
  input: NewCustomerInput,
): Promise<Customer> {
  const activeStoreId = await getActiveStoreId();
  const localId = generateLocalId();
  const now = new Date().toISOString();
  const db = await getDbConnection();

  // 1. Guardar primero en SQLite local con estado pendiente
  await executeQuery(
    db,
    `INSERT INTO customers (
       local_id, server_id, store_id, name, document_type, document_number,
       phone, notes, alias, current_balance, credit_limit,
       estadoServidor, sync_status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      localId,
      null,
      activeStoreId || null,
      input.name,
      input.document_type || 'CC',
      input.document_number,
      input.phone ?? null,
      input.notes ?? null,
      input.alias?.trim() || null,
      0,
      input.credit_limit ?? 0,
      ESTADO_SINCRONIZACION.PENDIENTE,
      ESTADO_SINCRONIZACION.PENDIENTE,
      now,
      now,
    ],
  );

  const localCustomer: Customer = {
    id: localId,
    name: input.name,
    document_type: input.document_type || 'CC',
    document_number: input.document_number,
    phone: input.phone ?? null,
    notes: input.notes ?? null,
    alias: input.alias?.trim() || null,
    current_balance: 0,
    credit_limit: input.credit_limit ?? 0,
    estadoServidor: ESTADO_SINCRONIZACION.PENDIENTE,
    created_at: now,
  };

  // 2. Disparar sincronización agrupada con debounce (optimiza cuota Supabase)
  scheduleSync();

  return localCustomer;
}

/**
 * Busca cliente por cédula/documento con prioridad offline.
 */
export async function findCustomerByDocument(
  documentNumber: string,
): Promise<Customer | null> {
  const activeStoreId = await getActiveStoreId();
  const cleanDoc = (documentNumber || '').trim();
  const digitsOnly = cleanDoc.replace(/[^0-9A-Za-z]/g, '');

  // 1. Buscar en SQLite local
  try {
    const db = await getDbConnection();
    let query =
      'SELECT * FROM customers WHERE (document_number = ? OR replace(replace(replace(document_number, ".", ""), "-", ""), " ", "") = ?)';
    const params: any[] = [cleanDoc, digitsOnly];
    if (activeStoreId) {
      query +=
        ' AND (store_id = ? OR store_id IS NULL OR store_id = "" OR store_id = "null")';
      params.push(activeStoreId);
    }
    query += ' LIMIT 1;';
    const rows = await getData(db, query, params);
    if (rows.length > 0) {
      const r = rows[0];
      return {
        id: r.server_id || r.local_id,
        server_id: r.server_id,
        local_id: r.local_id,
        name: r.name,
        document_type: r.document_type,
        document_number: r.document_number,
        phone: r.phone,
        notes: r.notes,
        alias: r.alias,
        credit_limit: Number(r.credit_limit || 0),
        current_balance: Number(r.current_balance || 0),
        estadoServidor: (r.estadoServidor || 'sincronizado') as any,
        created_at: r.created_at,
        isLinkedToMyStore: true,
      } as Customer;
    }
  } catch (_e) {}

  // 2. Buscar en Supabase si hay red
  try {
    const {data, error} = await supabase.rpc('find_customer_by_document', {
      p_document_number: cleanDoc,
    });
    if (!error && data && data.length > 0) {
      const found = data[0] as any;
      let isLinked = false;
      let extraData: any = {};
      try {
        let storeLinkQuery = supabase
          .from('customer_stores')
          .select('alias, credit_limit, current_balance, store_id')
          .eq('customer_id', found.id);

        if (activeStoreId) {
          storeLinkQuery = storeLinkQuery.eq('store_id', activeStoreId);
        }

        const {data: storeLinks} = await storeLinkQuery.limit(5);
        if (storeLinks && storeLinks.length > 0) {
          isLinked = true;
          extraData = storeLinks[0];
        }
      } catch (_linkErr) {}

      // Verificación cruzada con SQLite local
      if (!isLinked) {
        try {
          const db = await getDbConnection();
          const localCheck = await getData(
            db,
            'SELECT local_id, alias, credit_limit, current_balance FROM customers WHERE (server_id = ? OR local_id = ?) LIMIT 1;',
            [found.id, found.id],
          );
          if (localCheck.length > 0) {
            isLinked = true;
            extraData = { ...extraData, ...localCheck[0] };
          }
        } catch (_localErr) {}
      }

      return {
        id: found.id,
        server_id: found.id,
        name: found.name,
        document_type: found.document_type,
        document_number: found.document_number,
        phone: found.phone,
        email: found.email,
        notes: found.notes,
        alias: extraData.alias || null,
        credit_limit: Number(extraData.credit_limit || 0),
        current_balance: Number(extraData.current_balance || 0),
        created_at: found.created_at,
        isLinkedToMyStore: isLinked,
      } as Customer;
    }
  } catch (_e) {}

  return null;
}

/**
 * Vincula o actualiza el límite/alias de un cliente con la tienda.
 * Guarda inmediatamente en SQLite local con estado 'pending' para que la UI funcione
 * al instante, y programa la sincronización en segundo plano con Supabase.
 */
export async function linkCustomerToStore(
  customerOrId: Customer | string,
  creditLimit: number,
  alias?: string,
): Promise<void> {
  const customerId = typeof customerOrId === 'string' ? customerOrId : customerOrId.id;
  const db = await getDbConnection();
  const now = new Date().toISOString();
  const activeStoreId = await getActiveStoreId();

  // 1. Guardar o actualizar en SQLite local primero (reflejo inmediato)
  let selectQuery =
    'SELECT local_id FROM customers WHERE (server_id = ? OR local_id = ?)';
  const selectParams: any[] = [customerId, customerId];
  if (activeStoreId) {
    selectQuery +=
      ' AND (store_id = ? OR store_id IS NULL OR store_id = "" OR store_id = "null")';
    selectParams.push(activeStoreId);
  }
  selectQuery += ' LIMIT 1;';
  const existing = await getData(db, selectQuery, selectParams);

  if (existing.length > 0) {
    let updateQuery = `UPDATE customers
       SET credit_limit = ?, alias = ?, sync_status = ?, estadoServidor = ?, updated_at = ?
       WHERE (local_id = ? OR server_id = ?)`;
    const updateParams: any[] = [
      creditLimit,
      alias?.trim() || null,
      ESTADO_SINCRONIZACION.PENDING,
      ESTADO_SINCRONIZACION.PENDING,
      now,
      customerId,
      customerId,
    ];
    if (activeStoreId) {
      updateQuery +=
        ' AND (store_id = ? OR store_id IS NULL OR store_id = "" OR store_id = "null")';
      updateParams.push(activeStoreId);
    }
    await executeQuery(db, updateQuery, updateParams);
  } else {
    const custObj = typeof customerOrId === 'object' ? customerOrId : null;
    await executeQuery(
      db,
      `INSERT OR REPLACE INTO customers (
         local_id, server_id, store_id, name, document_type, document_number,
         phone, notes, alias, current_balance, credit_limit, free_plan_selected,
         estadoServidor, sync_status, last_synced_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        customerId,
        customerId,
        activeStoreId || '',
        custObj?.name || 'Cliente',
        custObj?.document_type || 'CC',
        custObj?.document_number || '',
        custObj?.phone || '',
        custObj?.notes || '',
        alias?.trim() || custObj?.alias || '',
        0,
        creditLimit,
        1,
        ESTADO_SINCRONIZACION.PENDING,
        ESTADO_SINCRONIZACION.PENDING,
        now,
        custObj?.created_at || now,
        now,
      ],
    );
  }

  // 2. Programar sincronización diferida hacia Supabase
  scheduleSync();

  // 3. Intentar actualización inmediata en Supabase si hay red
  try {
    let targetServerId = customerId;
    if (existing.length > 0 && (existing[0] as any).server_id) {
      targetServerId = (existing[0] as any).server_id;
    }
    if (activeStoreId && targetServerId) {
      await supabase
        .from('customer_stores')
        .update({
          credit_limit: creditLimit,
          alias: alias?.trim() || null,
        })
        .eq('customer_id', targetServerId)
        .eq('store_id', activeStoreId);
    }
  } catch (_netErr) {}
}

/**
 * Permite al tendero actualizar el alias y el cupo máximo (tope) de un cliente para su tienda.
 */
export async function updateCustomerAliasAndLimit(
  customerId: string,
  alias: string | null,
  creditLimit: number,
): Promise<{ success: boolean; error?: string }> {
  try {
    await linkCustomerToStore(
      customerId,
      Math.max(0, Number(creditLimit) || 0),
      alias ? alias.trim() : '',
    );
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Error actualizando alias y tope' };
  }
}

export async function fetchGlobalCustomerHistory(customerId: string) {
  // 1. Intentar obtener historial multi-tienda remoto si hay red
  try {
    const {data, error} = await supabase.rpc('get_customer_history', {
      p_customer_id: customerId,
    });
    if (!error && data) {
      const sanitizedStores = (data.stores || []).map((s: any) => ({
        ...s,
        last_movement:
          s.last_movement && !String(s.last_movement).includes('infinity')
            ? s.last_movement
            : null,
      }));
      return {
        ...data,
        stores: sanitizedStores,
      } as {stores: any[]; credits: any[]; payments: any[]};
    }
  } catch (_e) {}

  // 2. Fallback Offline: Construir historial a partir de la base de datos local SQLite
  try {
    const db = await getDbConnection();
    const activeStoreId = await getActiveStoreId();
    const customerRows = await getData(
      db,
      'SELECT * FROM customers WHERE (local_id = ? OR server_id = ?) LIMIT 1;',
      [customerId, customerId],
    );

    const creditsRows = await getData(
      db,
      'SELECT * FROM credits WHERE (customer_id = ? OR customer_id IN (SELECT local_id FROM customers WHERE server_id = ?)) ORDER BY created_at DESC;',
      [customerId, customerId],
    );

    const paymentsRows = await getData(
      db,
      'SELECT * FROM payments WHERE (customer_id = ? OR customer_id IN (SELECT local_id FROM customers WHERE server_id = ?)) ORDER BY payment_date DESC;',
      [customerId, customerId],
    );

    const cust = customerRows[0];
    const storeObj = {
      store_id: activeStoreId || 'local',
      store_name: 'Mi Tienda',
      current_balance: Number(cust?.current_balance || 0),
      credit_limit: Number(cust?.credit_limit || 0),
      alias: cust?.alias || null,
      last_movement: creditsRows[0]?.created_at || paymentsRows[0]?.payment_date || null,
    };

    return {
      stores: [storeObj],
      credits: creditsRows,
      payments: paymentsRows,
    };
  } catch (_localErr) {
    return {stores: [], credits: [], payments: []};
  }
}

/**
 * Calcula de manera robusta el saldo de una tienda para un cliente,
 * verificando `store.current_balance` o calculando la diferencia neta de fiados y abonos.
 */
export function getStoreBalance(
  store: any,
  allCredits: any[] = [],
  allPayments: any[] = [],
): number {
  const storeId = store?.store_id;
  const rawBal = Number(store?.current_balance ?? 0);

  const storeCredits = (allCredits || []).filter((c: any) =>
    (c.store_id === storeId || (!c.store_id && !storeId)) &&
    c.status !== 'cancelled' &&
    c.status !== 'anulado'
  );
  const storePayments = (allPayments || []).filter((p: any) =>
    (p.store_id === storeId || (!p.store_id && !storeId)) &&
    p.status !== 'cancelled' &&
    p.status !== 'anulado'
  );

  const totalCredits = storeCredits.reduce(
    (sum: number, c: any) => sum + Number(c.amount || 0),
    0,
  );
  const totalPayments = storePayments.reduce(
    (sum: number, p: any) => sum + Number(p.amount || 0),
    0,
  );
  const computedBal = Math.max(0, totalCredits - totalPayments);

  if (rawBal > 0) return rawBal;
  return computedBal;
}

/**
 * Formatea la fecha del último movimiento registrado con sanitización de valores infinitos.
 */
export function formatLastMovement(lastMovement?: string | null): string {
  if (!lastMovement) return 'Sin movimientos';
  const str = String(lastMovement).trim().toLowerCase();
  if (str.includes('infinity') || str === 'null' || str === '' || str === 'undefined') {
    return 'Sin movimientos';
  }
  const formatted = formatDateDisplay(lastMovement);
  return formatted && formatted !== 'Sin fecha' ? formatted : 'Sin movimientos';
}

/**
 * Obtiene la fecha legible del último movimiento de una tienda,
 * consultando `store.last_movement` o infiriéndola de los créditos y pagos.
 */
export function getStoreLastMovement(
  store: any,
  allCredits: any[] = [],
  allPayments: any[] = [],
): string {
  if (
    store?.last_movement &&
    !String(store.last_movement).includes('infinity') &&
    store.last_movement !== 'null'
  ) {
    return formatLastMovement(store.last_movement);
  }

  const storeId = store?.store_id;
  const dates: string[] = [];

  (allCredits || []).forEach((c: any) => {
    if (
      (c.store_id === storeId || (!c.store_id && !storeId)) &&
      c.created_at &&
      !String(c.created_at).includes('infinity')
    ) {
      dates.push(c.created_at);
    }
  });

  (allPayments || []).forEach((p: any) => {
    const d = p.payment_date || p.created_at;
    if (
      (p.store_id === storeId || (!p.store_id && !storeId)) &&
      d &&
      !String(d).includes('infinity')
    ) {
      dates.push(d);
    }
  });

  if (dates.length > 0) {
    dates.sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    return formatLastMovement(dates[0]);
  }

  return 'Sin movimientos';
}

export async function deleteCustomer(id: string): Promise<void> {
  const activeStoreId = await getActiveStoreId();
  const db = await getDbConnection();
  await executeQuery(
    db,
    'DELETE FROM customers WHERE (local_id = ? OR server_id = ?) AND (store_id = ? OR store_id IS NULL);',
    [id, id, activeStoreId || ''],
  );

  try {
    let query = supabase.from('customer_stores').delete().eq('customer_id', id);
    if (activeStoreId) {
      query = query.eq('store_id', activeStoreId);
    }
    await query;
  } catch (_e) {}
}

export type PaymentRatingTier = 'excellent' | 'good' | 'fair' | 'risk' | 'none';

export interface CustomerPaymentRating {
  tier: PaymentRatingTier;
  score: number | null;
  label: string;
  description: string;
  color: string;
  bgColor: string;
  borderColor: string;
  totalCreditsAmount: number;
  totalPaymentsAmount: number;
  paymentPercentage: number;
  creditsCount: number;
  paymentsCount: number;
  overdueCount: number;
  maxOverdueDays: number;
  storesCount: number;
  storesPaidCount: number;
}

const RATING_DAY_MS = 86_400_000;

function parseDayStartMs(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const raw = String(dateStr).trim();
  if (!raw || raw.toLowerCase().includes('infinity')) return null;

  // Si viene como YYYY-MM-DD, interpretarlo en fecha local para evitar desfases UTC
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (ymdMatch) {
    const d = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]));
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed.getTime();
}

function getSettledPunctualityWeight(daysLate: number): number {
  if (daysLate <= 2) return 1.0;
  if (daysLate <= 7) return 0.7;
  if (daysLate <= 15) return 0.4;
  if (daysLate <= 30) return 0.15;
  return 0;
}

function buildRatingResult(
  tier: PaymentRatingTier,
  score: number | null,
  label: string,
  description: string,
  metrics: {
    totalCreditsAmount: number;
    totalPaymentsAmount: number;
    paymentPercentage: number;
    creditsCount: number;
    paymentsCount: number;
    overdueCount: number;
    maxOverdueDays: number;
    storesCount: number;
    storesPaidCount: number;
  },
): CustomerPaymentRating {
  const palette: Record<PaymentRatingTier, { color: string; bgColor: string; borderColor: string }> = {
    excellent: { color: '#15803D', bgColor: '#DCFCE7', borderColor: '#86EFAC' },
    good: { color: '#0369A1', bgColor: '#E0F2FE', borderColor: '#7DD3FC' },
    fair: { color: '#B45309', bgColor: '#FEF3C7', borderColor: '#FCD34D' },
    risk: { color: '#B91C1C', bgColor: '#FEE2E2', borderColor: '#FCA5A5' },
    none: { color: '#475569', bgColor: '#F1F5F9', borderColor: '#CBD5E1' },
  };
  const colors = palette[tier];

  return {
    tier,
    score,
    label,
    description,
    ...colors,
    ...metrics,
  };
}

/**
 * Evalúa los hábitos de pago de un cliente mediante conciliación FIFO por tienda,
 * analizando fechas de creación de deuda, vencimientos, atrasos históricos/activos
 * y frecuencia/recencia de abonos.
 */
export function evaluateCustomerPaymentHabit(
  stores: any[] = [],
  credits: any[] = [],
  payments: any[] = [],
): CustomerPaymentRating {
  const activeCredits = (credits || []).filter(
    (c: any) => c.status !== 'cancelled' && c.status !== 'anulado',
  );
  const activePayments = (payments || []).filter(
    (p: any) => p.status !== 'cancelled' && p.status !== 'anulado',
  );

  const totalCreditsAmount = activeCredits.reduce(
    (sum: number, c: any) => sum + Number(c.amount || 0),
    0,
  );
  const totalPaymentsAmount = activePayments.reduce(
    (sum: number, p: any) => sum + Number(p.amount || 0),
    0,
  );

  const storeBalances = new Map<string, number>();
  let totalBalance = 0;
  let storesPaidCount = 0;

  (stores || []).forEach((s: any) => {
    const bal = getStoreBalance(s, activeCredits, activePayments);
    if (s?.store_id) {
      storeBalances.set(String(s.store_id), bal);
    }
    totalBalance += bal;
    if (bal === 0) {
      storesPaidCount += 1;
    }
  });

  const creditsCount = activeCredits.length;
  const paymentsCount = activePayments.length;
  const storesCount = (stores || []).length;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const hasHistory = creditsCount > 0 || paymentsCount > 0 || totalBalance > 0;
  if (!hasHistory) {
    return buildRatingResult(
      'none',
      null,
      'Sin historial',
      'Aún no registra fiados ni abonos en tiendas de Tenderito.',
      {
        totalCreditsAmount: 0,
        totalPaymentsAmount: 0,
        paymentPercentage: 0,
        creditsCount: 0,
        paymentsCount: 0,
        overdueCount: 0,
        maxOverdueDays: 0,
        storesCount,
        storesPaidCount,
      },
    );
  }

  let paymentRatio = 0;
  if (totalCreditsAmount > 0) {
    paymentRatio = Math.min(1, totalPaymentsAmount / totalCreditsAmount);
  } else if (totalBalance > 0) {
    const inferredTotal = totalBalance + totalPaymentsAmount;
    paymentRatio = inferredTotal > 0 ? Math.min(1, totalPaymentsAmount / inferredTotal) : 0;
  } else if (totalPaymentsAmount > 0) {
    paymentRatio = 1;
  }
  const paymentPercentage = Math.round(paymentRatio * 100);

  // Agrupar fiados y abonos por tienda para simular conciliación FIFO real
  const creditsByStore = new Map<string, any[]>();
  const paymentsByStore = new Map<string, any[]>();

  activeCredits.forEach((c: any) => {
    const key = c.store_id ? String(c.store_id) : '__default__';
    if (!creditsByStore.has(key)) creditsByStore.set(key, []);
    creditsByStore.get(key)!.push(c);
  });

  let lastPaymentMs: number | null = null;
  activePayments.forEach((p: any) => {
    const key = p.store_id ? String(p.store_id) : '__default__';
    if (!paymentsByStore.has(key)) paymentsByStore.set(key, []);
    paymentsByStore.get(key)!.push(p);

    const pMs = parseDayStartMs(p.payment_date) ?? parseDayStartMs(p.created_at);
    if (pMs !== null && (lastPaymentMs === null || pMs > lastPaymentMs)) {
      lastPaymentMs = pMs;
    }
  });

  const allStoreKeys = new Set<string>([
    ...creditsByStore.keys(),
    ...paymentsByStore.keys(),
  ]);

  let overdueCount = 0;
  let maxOverdueDays = 0;
  let maxOpenDaysNoDue = 0;
  let openBalance = 0;
  let overdueBalance = 0;
  let staleNoDueBalance = 0;
  let maturedCreditsAmount = 0;
  let settledWeightedScoreSum = 0;
  let settledWeightSum = 0;

  allStoreKeys.forEach(storeKey => {
    const storeCredits = [...(creditsByStore.get(storeKey) || [])].sort((a, b) => {
      const aMs = parseDayStartMs(a.created_at) ?? 0;
      const bMs = parseDayStartMs(b.created_at) ?? 0;
      return aMs - bMs;
    });

    const storePayments = [...(paymentsByStore.get(storeKey) || [])].sort((a, b) => {
      const aMs = parseDayStartMs(a.payment_date) ?? parseDayStartMs(a.created_at) ?? 0;
      const bMs = parseDayStartMs(b.payment_date) ?? parseDayStartMs(b.created_at) ?? 0;
      return aMs - bMs;
    });

    const ledger = storeCredits.map((c: any) => {
      const amount = Number(c.amount || 0);
      const createdMs = parseDayStartMs(c.created_at);
      const explicitDueMs = parseDayStartMs(c.due_date);

      return {
        amount,
        remaining: amount,
        status: c.status,
        createdMs,
        explicitDueMs,
        settledMs: null as number | null,
      };
    });

    // Aplicar abonos cronológicamente en orden FIFO
    storePayments.forEach((p: any) => {
      let payRemaining = Number(p.amount || 0);
      const pMs = parseDayStartMs(p.payment_date) ?? parseDayStartMs(p.created_at) ?? todayMs;

      for (const item of ledger) {
        if (payRemaining <= 0) break;
        if (item.remaining <= 0) continue;

        const applied = Math.min(item.remaining, payRemaining);
        item.remaining -= applied;
        payRemaining -= applied;

        if (item.remaining <= 0.01) {
          item.remaining = 0;
          item.settledMs = pMs;
        }
      }
    });

    // Si la tienda ya reporta saldo 0 (ej. datos históricos conciliados), marcar restantes como saldados
    const reportedStoreBal = storeBalances.get(storeKey);
    if (reportedStoreBal !== undefined && reportedStoreBal <= 0) {
      ledger.forEach(item => {
        if (item.remaining > 0) {
          item.remaining = 0;
          if (item.settledMs === null) {
            item.settledMs = lastPaymentMs ?? item.explicitDueMs ?? item.createdMs;
          }
        }
      });
    }

    ledger.forEach(item => {
      const isPaid = item.remaining <= 0 || item.status === 'paid';
      const isMatured =
        isPaid ||
        (item.explicitDueMs !== null && item.explicitDueMs <= todayMs) ||
        (item.createdMs !== null && todayMs - item.createdMs >= 15 * RATING_DAY_MS);

      if (isMatured) {
        maturedCreditsAmount += item.amount;
      }

      if (!isPaid) {
        openBalance += item.remaining;
        const isExplicitOverdue =
          (item.explicitDueMs !== null && item.explicitDueMs < todayMs) ||
          item.status === 'overdue';

        if (isExplicitOverdue) {
          overdueCount += 1;
          overdueBalance += item.remaining;
          if (item.explicitDueMs !== null && item.explicitDueMs < todayMs) {
            const days = Math.max(1, Math.floor((todayMs - item.explicitDueMs) / RATING_DAY_MS));
            if (days > maxOverdueDays) {
              maxOverdueDays = days;
            }
          }
        } else if (item.explicitDueMs === null && item.createdMs !== null) {
          // Deuda abierta sin fecha límite: evaluar antigüedad real en días
          const openDays = Math.max(0, Math.floor((todayMs - item.createdMs) / RATING_DAY_MS));
          if (openDays > maxOpenDaysNoDue) {
            maxOpenDaysNoDue = openDays;
          }
          if (openDays >= 16) {
            staleNoDueBalance += item.remaining;
          }
        }
      } else if (item.explicitDueMs !== null && item.settledMs !== null) {
        const daysLate = Math.max(0, Math.floor((item.settledMs - item.explicitDueMs) / RATING_DAY_MS));
        const punctualityScore = getSettledPunctualityWeight(daysLate);
        const isRecent = todayMs - item.settledMs <= 180 * RATING_DAY_MS;
        const recencyWeight = isRecent ? 1.5 : 1.0;

        settledWeightedScoreSum += punctualityScore * recencyWeight;
        settledWeightSum += recencyWeight;
      }
    });
  });

  const daysSinceLastPayment =
    lastPaymentMs !== null ? Math.max(0, Math.floor((todayMs - lastPaymentMs) / RATING_DAY_MS)) : null;
  const hasRecentPayment = daysSinceLastPayment !== null && daysSinceLastPayment <= 15;

  const baseMetrics = {
    totalCreditsAmount,
    totalPaymentsAmount,
    paymentPercentage,
    creditsCount,
    paymentsCount,
    overdueCount,
    maxOverdueDays,
    storesCount,
    storesPaidCount,
  };

  // Caso especial: historial muy reciente sin abonos pero aún sin atrasos ni deudas antiguas
  if (
    paymentsCount === 0 &&
    overdueCount === 0 &&
    totalBalance > 0 &&
    creditsCount <= 2 &&
    maxOpenDaysNoDue <= 15
  ) {
    return buildRatingResult(
      'good',
      70,
      'Historial reciente',
      'Tiene fiados recientes vigentes y aún no presenta atrasos en sus fechas de pago.',
      baseMetrics,
    );
  }

  // 1. Salud de Deuda Actual (40 pts): mora pactada + antigüedad de deuda sin fecha límite
  let explicitMoraPenalty = 0;
  if (overdueCount > 0) {
    const overdueRatio = openBalance > 0 ? Math.min(1, overdueBalance / openBalance) : 1;
    let rawPenalty = 0;
    if (maxOverdueDays <= 3) {
      rawPenalty = overdueCount * 4 + maxOverdueDays * 2;
    } else if (maxOverdueDays <= 15) {
      rawPenalty = overdueCount * 6 + 6 + (maxOverdueDays - 3) * 1.5;
    } else if (maxOverdueDays <= 30) {
      rawPenalty = overdueCount * 7 + 24 + (maxOverdueDays - 15) * 0.8;
    } else {
      rawPenalty = overdueCount * 8 + 36 + Math.min(10, (maxOverdueDays - 30) * 0.3);
    }
    explicitMoraPenalty = rawPenalty * (0.5 + 0.5 * overdueRatio);
  }

  let staleNoDuePenalty = 0;
  if (maxOpenDaysNoDue > 15) {
    if (maxOpenDaysNoDue <= 30) staleNoDuePenalty = 4;
    else if (maxOpenDaysNoDue <= 60) staleNoDuePenalty = 12;
    else if (maxOpenDaysNoDue <= 90) staleNoDuePenalty = 22;
    else staleNoDuePenalty = 30;

    // Si el cliente abona seguido (últimos 15 días), la penalización por antigüedad se reduce a la mitad
    if (hasRecentPayment) {
      staleNoDuePenalty = Math.round(staleNoDuePenalty * 0.5);
    }
    const staleRatio = openBalance > 0 ? Math.min(1, staleNoDueBalance / openBalance) : 1;
    staleNoDuePenalty = staleNoDuePenalty * (0.6 + 0.4 * staleRatio);
  }

  const currentMoraPts = Math.max(0, Math.round(40 - explicitMoraPenalty - staleNoDuePenalty));

  // 2. Puntualidad Histórica en fiados saldados (25 pts)
  let historicalPunctualityPts = 20;
  if (settledWeightSum > 0) {
    historicalPunctualityPts = Math.round((settledWeightedScoreSum / settledWeightSum) * 25);
  } else if (overdueCount > 0) {
    historicalPunctualityPts = Math.max(0, 15 - overdueCount * 5);
  }

  // 3. Ritmo y Recencia de Abonos (20 pts)
  let rhythmPts = 0;
  if (totalBalance === 0 && paymentsCount > 0) {
    rhythmPts = 20;
  } else if (paymentsCount === 0) {
    rhythmPts = overdueCount === 0 && maxOpenDaysNoDue <= 15 ? 10 : 0;
  } else {
    const recencyDays = daysSinceLastPayment ?? 999;
    let recencyPts = 1;
    if (recencyDays <= 7) recencyPts = 12;
    else if (recencyDays <= 15) recencyPts = 10;
    else if (recencyDays <= 30) recencyPts = 7;
    else if (recencyDays <= 45) recencyPts = 4;

    const frequencyPts = Math.min(8, Math.round((paymentsCount / Math.max(1, creditsCount)) * 8));
    rhythmPts = recencyPts + frequencyPts;
  }

  // 4. Cobertura sobre Deuda Exigible / Madura (15 pts)
  const exigibleRatio =
    maturedCreditsAmount > 0 ? Math.min(1, totalPaymentsAmount / maturedCreditsAmount) : 1;
  const coveragePts = Math.round(exigibleRatio * 15);

  let score = Math.max(
    5,
    Math.min(100, currentMoraPts + historicalPunctualityPts + rhythmPts + coveragePts),
  );

  // Candado de seguridad: mora grave (>30d, >=3 vencidos o >90d abierta sin abonos recientes)
  const isStaleCritical = maxOpenDaysNoDue > 90 && (daysSinceLastPayment === null || daysSinceLastPayment > 30);
  if (maxOverdueDays > 30 || overdueCount >= 3 || isStaleCritical) {
    score = Math.min(score, 34);
  }

  const blockedFromExcellentByAging = maxOpenDaysNoDue > 30 && !hasRecentPayment;
  if (score >= 80 && overdueCount === 0 && !blockedFromExcellentByAging) {
    return buildRatingResult(
      'excellent',
      score,
      'Excelente pagador',
      'Cumple puntualmente con sus fechas de pago y mantiene un ritmo sólido de abonos.',
      baseMetrics,
    );
  }

  if (score >= 60 && overdueCount <= 1 && maxOverdueDays <= 7) {
    return buildRatingResult(
      'good',
      score,
      'Buen pagador',
      'Mantiene un buen ritmo de abonos frente a sus fechas de vencimiento.',
      baseMetrics,
    );
  }

  if (score >= 35 && maxOverdueDays <= 30) {
    return buildRatingResult(
      'fair',
      score,
      'Pago irregular',
      'Presenta atrasos frente a sus fechas de pago o baja frecuencia de abonos.',
      baseMetrics,
    );
  }

  return buildRatingResult(
    'risk',
    score,
    'Riesgo de mora',
    'Acumula fiados vencidos o retrasos prolongados en sus abonos.',
    baseMetrics,
  );
}
