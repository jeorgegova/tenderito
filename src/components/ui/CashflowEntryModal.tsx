import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Colors } from '../../theme';
import { FormatMoney, getBogotaTodayYMD } from '../../utils/format';
import { CalculatorKeypadModal } from './CalculatorKeypadModal';
import { showAlert } from './AlertModal';
import {
  createCashflowEntry,
  updateCashflowEntry,
  fetchConfirmedPaymentsReference,
  type ConfirmedPaymentsReference,
} from '../../services/finances';
import type { CashflowEntry, CashflowEntryType, ExpenseCategory } from '../../types';

export interface CashflowEntryModalProps {
  visible: boolean;
  onClose: () => void;
  entryType: CashflowEntryType;
  editingEntry?: CashflowEntry | null;
  categories: ExpenseCategory[];
  onOpenCategories: () => void;
  onSaved: () => void;
}

export function CashflowEntryModal({
  visible,
  onClose,
  entryType,
  editingEntry,
  categories,
  onOpenCategories,
  onSaved,
}: CashflowEntryModalProps) {
  const [entryDate, setEntryDate] = useState(getBogotaTodayYMD());
  const [categoryId, setCategoryId] = useState<string>('');
  const [cashAmount, setCashAmount] = useState(0);
  const [transferAmount, setTransferAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [calcTarget, setCalcTarget] = useState<'cash' | 'transfer' | null>(null);
  const [paymentsRef, setPaymentsRef] = useState<ConfirmedPaymentsReference | null>(null);

  useEffect(() => {
    if (!visible) return;
    if (editingEntry) {
      setEntryDate(editingEntry.entry_date);
      setCategoryId(editingEntry.category_id || '');
      setCashAmount(Number(editingEntry.cash_amount || 0));
      setTransferAmount(Number(editingEntry.transfer_amount || 0));
      setNotes(editingEntry.notes || '');
    } else {
      setEntryDate(getBogotaTodayYMD());
      const firstCat = categories[0];
      setCategoryId(entryType === 'expense' ? firstCat?.id || '' : '');
      setCashAmount(0);
      setTransferAmount(0);
      setNotes('');
    }
    setSaving(false);
    setCalcTarget(null);
  }, [visible, editingEntry, entryType, categories]);

  useEffect(() => {
    if (!visible || entryType !== 'income' || !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      setPaymentsRef(null);
      return;
    }
    let cancelled = false;
    fetchConfirmedPaymentsReference({ startDate: entryDate, endDate: entryDate }).then(ref => {
      if (!cancelled) setPaymentsRef(ref);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, entryType, entryDate]);

  const total = cashAmount + transferAmount;
  const isIncome = entryType === 'income';
  const selectedCategory = categories.find(c => c.id === categoryId) || null;

  const handleSelectCategory = (cat: ExpenseCategory) => {
    setCategoryId(cat.id);
  };

  const handleSubmit = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate.trim())) {
      showAlert('Fecha inválida', 'Usa el formato AAAA-MM-DD (ej: 2026-12-21).');
      return;
    }
    if (total <= 0) {
      showAlert('Valor requerido', 'Ingresa un valor en efectivo o transferencia mayor a cero.');
      return;
    }
    if (!isIncome && !selectedCategory) {
      showAlert('Categoría requerida', 'Selecciona o crea una categoría para este gasto.');
      return;
    }

    setSaving(true);
    const payload = {
      entry_type: entryType,
      category_id: !isIncome ? selectedCategory?.id || null : null,
      category_name: !isIncome ? selectedCategory?.name || null : null,
      cash_amount: cashAmount,
      transfer_amount: transferAmount,
      entry_date: entryDate.trim(),
      notes,
    };

    const res = editingEntry
      ? await updateCashflowEntry(editingEntry.id, payload)
      : await createCashflowEntry(payload);

    setSaving(false);

    if (!res.success) {
      showAlert('Error', res.error || 'No se pudo guardar el registro.');
      return;
    }

    onSaved();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => !saving && onClose()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {editingEntry
                  ? isIncome
                    ? 'Editar ingreso del día'
                    : 'Editar gasto'
                  : isIncome
                  ? 'Cuadre de caja (Ingreso del día)'
                  : 'Registrar gasto'}
              </Text>
              <Text style={styles.subtitle}>
                {isIncome
                  ? 'Registra efectivo y transferencias'
                  : 'Elige una categoría de gasto'}
              </Text>
            </View>
            <TouchableOpacity onPress={() => !saving && onClose()} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ maxHeight: 470 }}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled">
            {/* Fecha */}
            <View>
              <Text style={styles.label}>Fecha (AAAA-MM-DD) *</Text>
              <TextInput
                value={entryDate}
                onChangeText={setEntryDate}
                placeholder="2026-12-21"
                placeholderTextColor={Colors.textMuted}
                maxLength={10}
                style={styles.textInput}
              />
            </View>

            {/* Referencia informativa de abonos de fiados */}
            {isIncome && paymentsRef ? (
              <View style={styles.refBox}>
                <Ionicons name="information-circle-outline" size={18} color="#2563EB" />
                <Text style={styles.refText}>
                  <Text style={{ fontWeight: '800' }}>Abonos de fiados ({entryDate}): </Text>
                  {paymentsRef.total > 0
                    ? `${FormatMoney(paymentsRef.total)} en ${paymentsRef.count} ${
                        paymentsRef.count === 1 ? 'abono' : 'abonos'
                      } (Efec: ${FormatMoney(paymentsRef.cashTotal)} · Transf: ${FormatMoney(
                        paymentsRef.transferTotal,
                      )})`
                    : 'Sin abonos confirmados en esta fecha.'}
                </Text>
              </View>
            ) : null}

            {/* Categoría parametrizable */}
            {!isIncome ? (
              <View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.label}>Categoría *</Text>
                  <TouchableOpacity
                    onPress={onOpenCategories}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons name="settings-outline" size={14} color={Colors.primary} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: Colors.primary }}>
                      Parametrizar
                    </Text>
                  </TouchableOpacity>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {categories.map(cat => {
                    const active = cat.id === categoryId;
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        onPress={() => handleSelectCategory(cat)}
                        style={[
                          styles.catChip,
                          active && styles.catChipActive,
                        ]}>
                        <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                          {cat.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* Efectivo con calculadora */}
            <View>
              <Text style={styles.label}>Efectivo</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  Keyboard.dismiss();
                  setCalcTarget('cash');
                }}
                style={styles.calcField}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="cash-outline" size={18} color="#16A34A" />
                  <Text style={styles.calcValueText}>{FormatMoney(cashAmount)}</Text>
                </View>
                <View style={styles.calcBadge}>
                  <Ionicons name="calculator-outline" size={16} color={Colors.primary} />
                  <Text style={styles.calcBadgeText}>Calc.</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Transferencia con calculadora */}
            <View>
              <Text style={styles.label}>Transferencia</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => {
                  Keyboard.dismiss();
                  setCalcTarget('transfer');
                }}
                style={styles.calcField}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="card-outline" size={18} color={Colors.primary} />
                  <Text style={styles.calcValueText}>{FormatMoney(transferAmount)}</Text>
                </View>
                <View style={styles.calcBadge}>
                  <Ionicons name="calculator-outline" size={16} color={Colors.primary} />
                  <Text style={styles.calcBadgeText}>Calc.</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Total automático */}
            <View
              style={[
                styles.totalBox,
                {
                  backgroundColor: isIncome ? '#F0FDF4' : '#FEF2F2',
                  borderColor: isIncome ? '#BBF7D0' : '#FECACA',
                },
              ]}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: isIncome ? '#166534' : '#991B1B' }}>
                Total {isIncome ? 'ingreso' : 'gasto'}:
              </Text>
              <Text style={{ fontSize: 18, fontWeight: '900', color: isIncome ? '#15803D' : Colors.destructive }}>
                {FormatMoney(total)}
              </Text>
            </View>

            {/* Nota */}
            <View>
              <Text style={styles.label}>Nota o detalle (opcional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder={isIncome ? 'Ej: Cuadre cierre del día' : 'Ej: Compra de pan y leche'}
                placeholderTextColor={Colors.textMuted}
                style={styles.textInput}
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              disabled={saving}
              onPress={onClose}
              style={styles.cancelBtn}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={saving}
              onPress={handleSubmit}
              style={[
                styles.submitBtn,
                { backgroundColor: isIncome ? '#16A34A' : Colors.primary },
              ]}>
              <Text style={styles.submitBtnText}>
                {saving ? 'Guardando…' : editingEntry ? 'Guardar cambios' : isIncome ? 'Guardar ingreso' : 'Guardar gasto'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {calcTarget !== null && (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 80 }]}>
          <CalculatorKeypadModal
            visible={true}
            initialAmount={calcTarget === 'cash' ? cashAmount : transferAmount}
            onClose={() => setCalcTarget(null)}
            onApply={val => {
              if (calcTarget === 'cash') setCashAmount(val);
              else setTransferAmount(val);
              setCalcTarget(null);
            }}
          />
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    maxHeight: '92%',
  },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', color: Colors.text },
  subtitle: { fontSize: 12, color: Colors.textSecondary },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  label: { fontSize: 12.5, fontWeight: '700', color: Colors.text, marginBottom: 6 },
  textInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.text,
    backgroundColor: '#F8FAFC',
  },
  refBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  refText: { flex: 1, fontSize: 12, color: '#1E40AF', lineHeight: 17 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#F8FAFC',
  },
  catChipActive: {
    borderColor: Colors.primary,
    backgroundColor: '#FFF7ED',
  },
  catChipText: { fontSize: 12.5, fontWeight: '700', color: Colors.textSecondary },
  catChipTextActive: { color: Colors.primary },
  calcField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
  },
  calcValueText: { fontSize: 16, fontWeight: '800', color: Colors.text },
  calcBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: Colors.primaryLight,
  },
  calcBadgeText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  totalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 13.5, fontWeight: '700', color: Colors.textSecondary },
  submitBtn: {
    flex: 1.4,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitBtnText: { fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
});
