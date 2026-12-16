import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { Colors, formatCOP } from '../../theme';
import { showAlert } from './AlertModal';
import { ZoomableImageViewer } from './ZoomableImageViewer';
import {
  fetchStoreTransferPayments,
  fetchPendingTransferCount,
  reviewTransferPayment,
} from '../../services/transferPayments';
import { getActiveStoreId } from '../../services/storeContext';
import type { TransferPaymentItem } from '../../types';

export interface PendingTransfersModalProps {
  visible: boolean;
  onClose: () => void;
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Hace un momento';
  if (mins < 60) return `Hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

const PAGE_SIZE = 25;

export function PendingTransfersModal({ visible, onClose }: PendingTransfersModalProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'pending_confirmation' | 'completed' | 'rejected'>(
    'pending_confirmation',
  );
  const [items, setItems] = useState<TransferPaymentItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectingItem, setRejectingItem] = useState<TransferPaymentItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  const loadItems = async (offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);

    const storeId = await getActiveStoreId();
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateFilter.trim())
      ? dateFilter.trim()
      : undefined;

    const [list, count] = await Promise.all([
      fetchStoreTransferPayments(storeId, tab, {
        search,
        date: validDate,
        limit: PAGE_SIZE,
        offset,
      }),
      offset === 0 ? fetchPendingTransferCount(storeId) : Promise.resolve(pendingCount),
    ]);

    if (offset === 0) setPendingCount(count);
    setHasMore(list.length === PAGE_SIZE);
    setItems(prev => (append ? [...prev, ...list] : list));

    if (append) setLoadingMore(false);
    else setLoading(false);
  };

  useEffect(() => {
    if (visible) {
      setTab('pending_confirmation');
      setSearch('');
      setDateFilter('');
      setRejectingItem(null);
      setRejectionReason('');
      setPreviewReceiptUrl(null);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      loadItems(0, false);
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, tab, search, dateFilter]);

  const filtered = items;

  const handleConfirm = async (item: TransferPaymentItem) => {
    setProcessingId(item.id);
    const res = await reviewTransferPayment({
      paymentId: item.id,
      action: 'confirm',
      storeId: item.store_id,
      customerId: item.customer_id,
      amount: item.amount,
    });
    setProcessingId(null);

    if (res.success) {
      showAlert({
        title: 'Abono confirmado',
        message: `Se confirmó el abono de ${item.customer_alias || item.customer_name} por ${formatCOP(item.amount)}.`,
        type: 'success',
      });
      await loadItems();
      queryClient.invalidateQueries({ queryKey: ['pending-transfers-count'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['credits'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } else {
      showAlert({
        title: 'Error',
        message: res.error || 'No se pudo confirmar el abono.',
        type: 'destructive',
      });
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectingItem) return;
    setProcessingId(rejectingItem.id);
    const res = await reviewTransferPayment({
      paymentId: rejectingItem.id,
      action: 'reject',
      rejectionReason,
      storeId: rejectingItem.store_id,
      customerId: rejectingItem.customer_id,
      amount: rejectingItem.amount,
    });
    setProcessingId(null);

    if (res.success) {
      setRejectingItem(null);
      setRejectionReason('');
      showAlert({
        title: 'Abono rechazado',
        message: 'Se notificó al cliente que el abono no pudo ser confirmado.',
        type: 'info',
      });
      await loadItems();
      queryClient.invalidateQueries({ queryKey: ['pending-transfers-count'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
    } else {
      showAlert({
        title: 'Error',
        message: res.error || 'No se pudo rechazar el abono.',
        type: 'destructive',
      });
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={[styles.iconCircle, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="card-outline" size={20} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Abonos por transferencia</Text>
                <Text style={styles.subtitle}>
                  {pendingCount > 0
                    ? `${pendingCount} ${pendingCount === 1 ? 'pendiente' : 'pendientes'} por validar`
                    : 'No tienes abonos pendientes'}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Tabs */}
          <View style={styles.tabsRow}>
            {[
              { id: 'pending_confirmation' as const, label: `Por confirmar (${pendingCount})` },
              { id: 'completed' as const, label: 'Confirmados' },
              { id: 'rejected' as const, label: 'Rechazados' },
            ].map(t => {
              const active = tab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setTab(t.id)}
                  style={[styles.tabBtn, active && styles.tabBtnActive]}>
                  <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Filtros: búsqueda por usuario y fecha */}
          <View
            style={{
              flexDirection: 'row',
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: Colors.border,
              backgroundColor: '#FFFFFF',
            }}>
            <View
              style={{
                flex: 1.3,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: Colors.border,
                backgroundColor: '#F8FAFC',
              }}>
              <Ionicons name="search-outline" size={15} color={Colors.textMuted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Buscar cliente..."
                placeholderTextColor={Colors.textMuted}
                style={{ flex: 1, fontSize: 12.5, color: Colors.text, padding: 0 }}
              />
              {search ? (
                <TouchableOpacity onPress={() => setSearch('')}>
                  <Ionicons name="close" size={15} color={Colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>

            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 7,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: Colors.border,
                backgroundColor: '#F8FAFC',
              }}>
              <Ionicons name="calendar-outline" size={14} color={Colors.textMuted} />
              <TextInput
                value={dateFilter}
                onChangeText={setDateFilter}
                placeholder="AAAA-MM-DD"
                placeholderTextColor={Colors.textMuted}
                maxLength={10}
                style={{ flex: 1, fontSize: 12, color: Colors.text, padding: 0 }}
              />
              {dateFilter ? (
                <TouchableOpacity onPress={() => setDateFilter('')}>
                  <Ionicons name="close" size={14} color={Colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={styles.listBody}>
            {loading ? (
              <View style={{ padding: 32, alignItems: 'center' }}>
                <ActivityIndicator color={Colors.primary} />
                <Text style={{ marginTop: 8, color: Colors.textSecondary, fontSize: 13 }}>
                  Cargando abonos…
                </Text>
              </View>
            ) : filtered.length === 0 ? (
              <Text style={styles.emptyText}>
                {tab === 'pending_confirmation'
                  ? 'No hay abonos pendientes por confirmar.'
                  : tab === 'completed'
                  ? 'Aún no hay abonos por transferencia confirmados.'
                  : 'No hay abonos rechazados.'}
              </Text>
            ) : (
              filtered.map(item => {
                const isBusy = processingId === item.id;
                const displayName = item.customer_alias
                  ? `${item.customer_alias} (${item.customer_name})`
                  : item.customer_name;
                return (
                  <View key={item.id} style={styles.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.customerName}>{displayName}</Text>
                        <Text style={styles.timeText}>{formatRelativeTime(item.created_at)}</Text>
                        {item.transfer_account ? (
                          <Text style={styles.accountText}>
                            Cuenta: {item.transfer_account.bank_name} ·{' '}
                            {item.transfer_account.account_number}
                          </Text>
                        ) : null}
                        {item.notes ? (
                          <Text style={styles.notesText}>Nota: {item.notes}</Text>
                        ) : null}
                        {item.rejection_reason ? (
                          <Text style={styles.rejectReasonText}>
                            Motivo rechazo: {item.rejection_reason}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.amountText}>{formatCOP(item.amount)}</Text>
                        {item.receipt_url ? (
                          <TouchableOpacity
                            onPress={() => setPreviewReceiptUrl(item.receipt_url)}
                            style={styles.receiptBtn}>
                            <Ionicons name="image-outline" size={14} color={Colors.primary} />
                            <Text style={styles.receiptBtnText}>Comprobante</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>

                    {item.status === 'pending_confirmation' && (
                      <View style={styles.actionsRow}>
                        <TouchableOpacity
                          disabled={isBusy}
                          onPress={() => {
                            setRejectingItem(item);
                            setRejectionReason('');
                          }}
                          style={styles.rejectBtn}>
                          <Ionicons
                            name="close-circle-outline"
                            size={16}
                            color={Colors.destructive}
                          />
                          <Text style={styles.rejectBtnText}>Rechazar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          disabled={isBusy}
                          onPress={() => handleConfirm(item)}
                          style={styles.confirmBtn}>
                          <Ionicons
                            name="checkmark-circle-outline"
                            size={16}
                            color="#FFFFFF"
                          />
                          <Text style={styles.confirmBtnText}>
                            {isBusy ? 'Confirmando…' : 'Confirmar abono'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })
            )}

            {!loading && hasMore ? (
              <TouchableOpacity
                disabled={loadingMore}
                onPress={() => loadItems(items.length, true)}
                style={{
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: Colors.border,
                  backgroundColor: '#F8FAFC',
                  alignItems: 'center',
                }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.primary }}>
                  {loadingMore ? 'Cargando más…' : 'Cargar más abonos'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        </View>
      </View>

      {/* Overlay motivo de rechazo */}
      {Boolean(rejectingItem) && (
        <View style={[styles.centerOverlay, StyleSheet.absoluteFillObject, { zIndex: 50 }]}>
          <View style={styles.rejectCard}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: Colors.text }}>
              Rechazar abono
            </Text>
            <Text style={{ fontSize: 13, color: Colors.textSecondary, marginTop: 6 }}>
              Indica opcionalmente el motivo por el que no se confirma este abono:
            </Text>
            <TextInput
              value={rejectionReason}
              onChangeText={setRejectionReason}
              placeholder="Ej: No llegó a la cuenta / valor diferente"
              placeholderTextColor={Colors.textMuted}
              style={styles.rejectInput}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() => setRejectingItem(null)}
                style={styles.cancelRejectBtn}>
                <Text style={{ fontWeight: '700', color: Colors.textSecondary }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleRejectSubmit} style={styles.confirmRejectBtn}>
                <Text style={{ fontWeight: '700', color: '#FFFFFF' }}>Confirmar rechazo</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Visor de comprobante en pantalla completa con zoom */}
      {Boolean(previewReceiptUrl) && previewReceiptUrl ? (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 60 }]}>
          <ZoomableImageViewer
            uri={previewReceiptUrl}
            onClose={() => setPreviewReceiptUrl(null)}
          />
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    maxHeight: '90%',
  },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', color: Colors.text },
  subtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 1 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: Colors.primary,
  },
  tabText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  tabTextActive: { color: '#FFFFFF' },
  listBody: { padding: 16, gap: 12, paddingBottom: 28 },
  emptyText: {
    textAlign: 'center',
    paddingVertical: 32,
    color: Colors.textSecondary,
    fontSize: 13.5,
  },
  card: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 14,
    backgroundColor: '#FFFFFF',
  },
  customerName: { fontSize: 14.5, fontWeight: '800', color: Colors.text },
  timeText: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  accountText: { fontSize: 12.5, fontWeight: '600', color: Colors.text, marginTop: 6 },
  notesText: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  rejectReasonText: {
    fontSize: 12,
    color: Colors.destructive,
    fontWeight: '600',
    marginTop: 4,
  },
  amountText: { fontSize: 16.5, fontWeight: '900', color: Colors.primary },
  receiptBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#F8FAFC',
  },
  receiptBtnText: { fontSize: 11.5, fontWeight: '700', color: Colors.text },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  rejectBtnText: { fontSize: 12.5, fontWeight: '700', color: Colors.destructive },
  confirmBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#16A34A',
  },
  confirmBtnText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  centerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  rejectCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
  },
  rejectInput: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: Colors.text,
  },
  cancelRejectBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  confirmRejectBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.destructive,
    alignItems: 'center',
  },
  fullImgOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullImgClose: {
    position: 'absolute',
    top: 44,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
});
