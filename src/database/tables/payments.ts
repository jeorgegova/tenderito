/**
 * Tabla local de abonos / pagos.
 * Permite registrar pagos en modo offline y sincronizarlos cuando vuelva la conexión.
 */
export async function createPaymentsTable(db: any) {
  await db.executeAsync(`
    CREATE TABLE IF NOT EXISTS payments (
      local_id TEXT PRIMARY KEY,
      server_id TEXT UNIQUE,
      customer_id TEXT NOT NULL,
      credit_id TEXT,
      store_id TEXT,
      amount REAL NOT NULL,
      notes TEXT,
      status TEXT DEFAULT 'completed',
      payment_date TEXT,
      estadoServidor TEXT NOT NULL DEFAULT 'sincronizado',
      sync_status TEXT NOT NULL DEFAULT 'sincronizado',
      payload TEXT,
      created_at TEXT,
      updated_at TEXT,
      last_synced_at TEXT
    );
  `);

  const extraColumns = [
    "ALTER TABLE payments ADD COLUMN payment_method TEXT DEFAULT 'cash'",
    'ALTER TABLE payments ADD COLUMN transfer_account TEXT',
    'ALTER TABLE payments ADD COLUMN receipt_url TEXT',
    'ALTER TABLE payments ADD COLUMN receipt_path TEXT',
    'ALTER TABLE payments ADD COLUMN rejection_reason TEXT',
    'ALTER TABLE payments ADD COLUMN confirmed_at TEXT',
    'ALTER TABLE payments ADD COLUMN reminded_at TEXT',
  ];
  for (const sql of extraColumns) {
    try {
      await db.executeAsync(sql);
    } catch (_e) {}
  }

  await db.executeAsync(
    'CREATE INDEX IF NOT EXISTS idx_payments_estado_servidor ON payments(estadoServidor);',
  );
  await db.executeAsync(
    'CREATE INDEX IF NOT EXISTS idx_payments_sync_status ON payments(sync_status);',
  );
  await db.executeAsync(
    'CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON payments(customer_id);',
  );
}
