import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Card } from './Card';
import { MagnetFilterBar } from './MagnetFilterBar';
import { showAlert } from './AlertModal';
import { Colors } from '../../theme';
import {
  FormatMoney,
  getBogotaCurrentMonthKey,
  getBogotaTodayYMD,
} from '../../utils/format';
import {
  fetchExpenseCategories,
  fetchCashflowEntries,
  deleteCashflowEntry,
  fetchConfirmedPaymentsReference,
} from '../../services/finances';
import { CashflowEntryModal } from './CashflowEntryModal';
import { ExpenseCategoriesModal } from './ExpenseCategoriesModal';
import type { CashflowEntry, CashflowEntryType } from '../../types';

type PeriodMode = 'today' | 'day' | 'month' | 'range';

function getMonthBounds(monthKey: string) {
  const parts = monthKey.split('-');
  if (parts.length !== 2) {
    const today = getBogotaTodayYMD();
    return { startDate: today, endDate: today };
  }
  const [yStr, mStr] = parts;
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    startDate: `${yStr}-${mStr}-01`,
    endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function FinancesTab() {
  const queryClient = useQueryClient();
  const today = getBogotaTodayYMD();

  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [selectedDay, setSelectedDay] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(getBogotaCurrentMonthKey());
  const [rangeStart, setRangeStart] = useState(getMonthBounds(getBogotaCurrentMonthKey()).startDate);
  const [rangeEnd, setRangeEnd] = useState(today);

  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [search, setSearch] = useState('');

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryModalType, setEntryModalType] = useState<CashflowEntryType>('income');
  const [editingEntry, setEditingEntry] = useState<CashflowEntry | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);

  const { startDate, endDate } = useMemo(() => {
    if (periodMode === 'today') return { startDate: today, endDate: today };
    if (periodMode === 'day') {
      const d = /^\d{4}-\d{2}-\d{2}$/.test(selectedDay) ? selectedDay : today;
      return { startDate: d, endDate: d };
    }
    if (periodMode === 'range') {
      const s = /^\d{4}-\d{2}-\d{2}$/.test(rangeStart) ? rangeStart : today;
      const e = /^\d{4}-\d{2}-\d{2}$/.test(rangeEnd) && rangeEnd >= s ? rangeEnd : s;
      return { startDate: s, endDate: e };
    }
    const m = /^\d{4}-\d{2}$/.test(selectedMonth)
      ? selectedMonth
      : getBogotaCurrentMonthKey();
    return getMonthBounds(m);
  }, [periodMode, today, selectedDay, selectedMonth, rangeStart, rangeEnd]);

  const { data: categories = [], refetch: refetchCategories } = useQuery({
    queryKey: ['finances-categories'],
    queryFn: fetchExpenseCategories,
  });

  const { data: entries = [], isLoading, refetch: refetchEntries } = useQuery({
    queryKey: ['finances-entries', startDate, endDate],
    queryFn: () => fetchCashflowEntries({ startDate, endDate }),
  });

  const { data: paymentsRef } = useQuery({
    queryKey: ['finances-payments-ref', startDate, endDate],
    queryFn: () => fetchConfirmedPaymentsReference({ startDate, endDate }),
  });

  const summary = useMemo(() => {
    let incomeTotal = 0;
    let incomeCash = 0;
    let incomeTransfer = 0;
    let expenseTotal = 0;
    let expenseCash = 0;
    let expenseTransfer = 0;
    const byCategory: Record<string, number> = {};

    for (const e of entries) {
      if (e.entry_type === 'income') {
        incomeTotal += e.amount;
        incomeCash += e.cash_amount;
        incomeTransfer += e.transfer_amount;
      } else {
        expenseTotal += e.amount;
        expenseCash += e.cash_amount;
        expenseTransfer += e.transfer_amount;
        const catLabel = e.category_name || 'Sin categoría';
        byCategory[catLabel] = (byCategory[catLabel] || 0) + e.amount;
      }
    }

    const categoryBreakdown = Object.entries(byCategory)
      .map(([name, total]) => ({
        name,
        total,
        pct: expenseTotal > 0 ? Math.round((total / expenseTotal) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    return {
      incomeTotal,
      incomeCash,
      incomeTransfer,
      expenseTotal,
      expenseCash,
      expenseTransfer,
      netBalance: incomeTotal - expenseTotal,
      categoryBreakdown,
    };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries.filter(e => {
      if (typeFilter !== 'all' && e.entry_type !== typeFilter) return false;
      if (!term) return true;
      return (
        (e.category_name || '').toLowerCase().includes(term) ||
        (e.notes || '').toLowerCase().includes(term) ||
        e.entry_date.includes(term)
      );
    });
  }, [entries, typeFilter, search]);

  const handleDelete = (entry: CashflowEntry) => {
    showAlert({
      title: 'Eliminar registro',
      message: `¿Deseas eliminar este ${entry.entry_type === 'income' ? 'ingreso' : 'gasto'} por ${FormatMoney(entry.amount)}?`,
      type: 'warning',
      buttons: [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            const res = await deleteCashflowEntry(entry.id);
            if (res.success) {
              refetchEntries();
              queryClient.invalidateQueries({ queryKey: ['finances-entries'] });
            } else {
              showAlert('Error', res.error || 'No se pudo eliminar.');
            }
          },
        },
      ],
    });
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Acciones rápidas */}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <TouchableOpacity
          onPress={() => {
            setEditingEntry(null);
            setEntryModalType('income');
            setEntryModalOpen(true);
          }}
          style={[styles.actionBtnPrimary, { backgroundColor: '#16A34A' }]}>
          <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.actionBtnPrimaryText}>Ingreso del día</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            setEditingEntry(null);
            setEntryModalType('expense');
            setEntryModalOpen(true);
          }}
          style={[styles.actionBtnPrimary, { backgroundColor: Colors.primary }]}>
          <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.actionBtnPrimaryText}>Registrar gasto</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setCategoriesModalOpen(true)}
          style={styles.varsBtn}>
          <Ionicons name="settings-outline" size={16} color={Colors.primary} />
          <Text style={styles.varsBtnText}>Categorías</Text>
        </TouchableOpacity>
      </View>

      {/* Selector de período */}
      <Card style={{ padding: 14, gap: 10 }}>
        <MagnetFilterBar
          options={[
            { key: 'today', label: 'Hoy' },
            { key: 'day', label: 'Fecha' },
            { key: 'month', label: 'Mes' },
            { key: 'range', label: 'Rango' },
          ]}
          selectedKey={periodMode}
          onSelect={k => setPeriodMode(k as PeriodMode)}
        />

        {periodMode === 'day' ? (
          <TextInput
            value={selectedDay}
            onChangeText={setSelectedDay}
            placeholder="AAAA-MM-DD"
            placeholderTextColor={Colors.textMuted}
            maxLength={10}
            style={styles.dateInput}
          />
        ) : null}

        {periodMode === 'month' ? (
          <TextInput
            value={selectedMonth}
            onChangeText={setSelectedMonth}
            placeholder="AAAA-MM"
            placeholderTextColor={Colors.textMuted}
            maxLength={7}
            style={styles.dateInput}
          />
        ) : null}

        {periodMode === 'range' ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              value={rangeStart}
              onChangeText={setRangeStart}
              placeholder="Desde AAAA-MM-DD"
              placeholderTextColor={Colors.textMuted}
              maxLength={10}
              style={[styles.dateInput, { flex: 1 }]}
            />
            <TextInput
              value={rangeEnd}
              onChangeText={setRangeEnd}
              placeholder="Hasta AAAA-MM-DD"
              placeholderTextColor={Colors.textMuted}
              maxLength={10}
              style={[styles.dateInput, { flex: 1 }]}
            />
          </View>
        ) : null}
      </Card>

      {/* Referencia de abonos confirmados de fiados */}
      {paymentsRef ? (
        <View style={styles.refBanner}>
          <Ionicons name="information-circle-outline" size={18} color="#2563EB" />
          <Text style={styles.refBannerText}>
            <Text style={{ fontWeight: '800' }}>Abonos de fiados en el período: </Text>
            {FormatMoney(paymentsRef.total)} ({paymentsRef.count}{' '}
            {paymentsRef.count === 1 ? 'abono' : 'abonos'} · Efec:{' '}
            {FormatMoney(paymentsRef.cashTotal)} · Transf:{' '}
            {FormatMoney(paymentsRef.transferTotal)})
          </Text>
        </View>
      ) : null}

      {/* KPIs principales */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={[styles.kpiCard, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
          <Text style={[styles.kpiLabel, { color: '#15803D' }]}>INGRESOS</Text>
          <Text style={[styles.kpiValue, { color: '#15803D' }]} numberOfLines={1} adjustsFontSizeToFit>
            {FormatMoney(summary.incomeTotal)}
          </Text>
          <Text style={[styles.kpiSub, { color: '#166534' }]}>
            Ef: {FormatMoney(summary.incomeCash)} · Tr: {FormatMoney(summary.incomeTransfer)}
          </Text>
        </Card>

        <Card style={[styles.kpiCard, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
          <Text style={[styles.kpiLabel, { color: Colors.destructive }]}>GASTOS</Text>
          <Text style={[styles.kpiValue, { color: Colors.destructive }]} numberOfLines={1} adjustsFontSizeToFit>
            {FormatMoney(summary.expenseTotal)}
          </Text>
          <Text style={[styles.kpiSub, { color: '#991B1B' }]}>
            Ef: {FormatMoney(summary.expenseCash)} · Tr: {FormatMoney(summary.expenseTransfer)}
          </Text>
        </Card>
      </View>

      <Card
        style={{
          padding: 14,
          backgroundColor: summary.netBalance >= 0 ? '#FFF7ED' : '#FEF2F2',
          borderWidth: 1,
          borderColor: summary.netBalance >= 0 ? '#FED7AA' : '#FECACA',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="wallet-outline" size={20} color={Colors.primary} />
          <Text style={{ fontSize: 13, fontWeight: '800', color: Colors.text }}>
            BALANCE NETO
          </Text>
        </View>
        <Text
          style={{
            fontSize: 19,
            fontWeight: '900',
            color: summary.netBalance >= 0 ? '#15803D' : Colors.destructive,
          }}>
          {FormatMoney(summary.netBalance)}
        </Text>
      </Card>

      {/* Gastos por categoría */}
      {summary.categoryBreakdown.length > 0 ? (
        <Card style={{ padding: 16, gap: 10 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: Colors.text }}>
            Gastos por categoría
          </Text>
          {summary.categoryBreakdown.map(cat => (
            <View key={cat.name} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: Colors.text }}>
                  {cat.name}
                </Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: Colors.destructive }}>
                  {FormatMoney(cat.total)} ({cat.pct}%)
                </Text>
              </View>
              <View style={{ height: 7, borderRadius: 4, backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
                <View
                  style={{
                    width: `${Math.min(100, Math.max(4, cat.pct))}%`,
                    height: '100%',
                    backgroundColor: Colors.primary,
                    borderRadius: 4,
                  }}
                />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {/* Listado de movimientos */}
      <Card style={{ padding: 16, gap: 10 }}>
        <Text style={{ fontSize: 14, fontWeight: '800', color: Colors.text }}>
          Movimientos de caja ({filteredEntries.length})
        </Text>

        <MagnetFilterBar
          options={[
            { key: 'all', label: 'Todos' },
            { key: 'income', label: 'Ingresos' },
            { key: 'expense', label: 'Gastos' },
          ]}
          selectedKey={typeFilter}
          onSelect={k => setTypeFilter(k as any)}
        />

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar por categoría, nota o fecha..."
            placeholderTextColor={Colors.textMuted}
            style={{ flex: 1, fontSize: 13, color: Colors.text, padding: 0 }}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {isLoading ? (
          <View style={{ padding: 24, alignItems: 'center' }}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : filteredEntries.length === 0 ? (
          <Text style={{ textAlign: 'center', paddingVertical: 20, color: Colors.textSecondary, fontSize: 13 }}>
            No hay ingresos o gastos registrados en este período.
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {filteredEntries.map(item => {
              const isInc = item.entry_type === 'income';
              return (
                <View key={item.id} style={styles.entryRow}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View
                        style={[
                          styles.badge,
                          { backgroundColor: isInc ? '#DCFCE7' : '#FEE2E2' },
                        ]}>
                        <Text
                          style={[
                            styles.badgeText,
                            { color: isInc ? '#15803D' : Colors.destructive },
                          ]}>
                          {isInc ? 'INGRESO' : item.category_name || 'GASTO'}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11.5, color: Colors.textSecondary, fontWeight: '600' }}>
                        {item.entry_date}
                      </Text>
                    </View>
                    {item.notes ? (
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: Colors.text, marginTop: 4 }}>
                        {item.notes}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 11, color: Colors.textMuted, marginTop: 2 }}>
                      Efec: {FormatMoney(item.cash_amount)} · Transf: {FormatMoney(item.transfer_amount)}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text
                      style={{
                        fontSize: 14.5,
                        fontWeight: '900',
                        color: isInc ? '#15803D' : Colors.destructive,
                      }}>
                      {isInc ? '+' : '-'}{FormatMoney(item.amount)}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setEditingEntry(item);
                          setEntryModalType(item.entry_type);
                          setEntryModalOpen(true);
                        }}
                        style={[styles.miniBtn, { backgroundColor: '#F1F5F9' }]}>
                        <Ionicons name="pencil-outline" size={14} color={Colors.textSecondary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDelete(item)}
                        style={[styles.miniBtn, { backgroundColor: '#FEE2E2' }]}>
                        <Ionicons name="trash-outline" size={14} color={Colors.destructive} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      <CashflowEntryModal
        visible={entryModalOpen}
        onClose={() => setEntryModalOpen(false)}
        entryType={entryModalType}
        editingEntry={editingEntry}
        categories={categories}
        onOpenCategories={() => setCategoriesModalOpen(true)}
        onSaved={() => {
          refetchEntries();
          queryClient.invalidateQueries({ queryKey: ['finances-entries'] });
        }}
      />

      <ExpenseCategoriesModal
        visible={categoriesModalOpen}
        onClose={() => setCategoriesModalOpen(false)}
        categories={categories}
        onUpdated={() => {
          refetchCategories();
          queryClient.invalidateQueries({ queryKey: ['finances-categories'] });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  actionBtnPrimary: {
    flex: 1,
    minWidth: 130,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  actionBtnPrimaryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  varsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  varsBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.text },
  dateInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: Colors.text,
    backgroundColor: '#F8FAFC',
  },
  refBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  refBannerText: { flex: 1, fontSize: 12, color: '#1E40AF', lineHeight: 17 },
  kpiCard: { flex: 1, padding: 14, borderWidth: 1 },
  kpiLabel: { fontSize: 11.5, fontWeight: '800' },
  kpiValue: { fontSize: 19, fontWeight: '900', marginTop: 4 },
  kpiSub: { fontSize: 10.5, marginTop: 4 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#F8FAFC',
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  miniBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
