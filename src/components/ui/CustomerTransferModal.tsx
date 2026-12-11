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
  NativeModules,
  Share,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { launchImageLibrary } from 'react-native-image-picker';
import { Colors, formatCOP } from '../../theme';
import { Button } from './Button';
import { showAlert } from './AlertModal';
import {
  submitCustomerTransferPayment,
  type MobileReceiptFile,
} from '../../services/transferPayments';
import type { StorePaymentAccount } from '../../types';

export interface CustomerTransferModalProps {
  visible: boolean;
  onClose: () => void;
  storeId: string;
  storeName: string;
  customerId: string;
  customerName: string;
  currentBalance: number;
  maxTransferAmount?: number;
  paymentAccounts: StorePaymentAccount[];
  onSuccess: () => void;
}

function copyTextSafe(text: string): boolean {
  try {
    const rn = require('react-native');
    if (rn?.Clipboard?.setString) {
      rn.Clipboard.setString(text);
      return true;
    }
    if (NativeModules?.RNCClipboard?.setString) {
      NativeModules.RNCClipboard.setString(text);
      return true;
    }
    if (NativeModules?.Clipboard?.setString) {
      NativeModules.Clipboard.setString(text);
      return true;
    }
  } catch (_e) {}
  return false;
}

export function CustomerTransferModal({
  visible,
  onClose,
  storeId,
  storeName,
  customerId,
  customerName,
  currentBalance,
  maxTransferAmount,
  paymentAccounts,
  onSuccess,
}: CustomerTransferModalProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<MobileReceiptFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setSelectedAccountId(paymentAccounts[0]?.id || '');
      setCopiedId(null);
      setAmountText('');
      setNotes('');
      setReceiptFile(null);
      setLoading(false);
      setError(null);
    }
  }, [visible, paymentAccounts]);

  const selectedAccount =
    paymentAccounts.find(a => a.id === selectedAccountId) || paymentAccounts[0] || null;

  const handleCopyAccount = async (acc: StorePaymentAccount) => {
    const copied = copyTextSafe(acc.account_number);
    if (copied) {
      setCopiedId(acc.id);
      setTimeout(() => setCopiedId(prev => (prev === acc.id ? null : prev)), 2200);
    } else {
      try {
        await Share.share({
          message: `${acc.bank_name}: ${acc.account_number}`,
        });
      } catch (_e) {
        showAlert({
          title: acc.bank_name,
          message: `Número de cuenta: ${acc.account_number}`,
          type: 'info',
        });
      }
    }
  };

  const handlePickReceipt = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        maxWidth: 960,
        maxHeight: 1280,
        quality: 0.7,
        selectionLimit: 1,
      });
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      setReceiptFile({
        uri: asset.uri,
        type: asset.type || 'image/jpeg',
        fileName: asset.fileName || `comprobante_${Date.now()}.jpg`,
      });
      setError(null);
    } catch (_e) {
      setError('No se pudo abrir la galería para seleccionar el comprobante.');
    }
  };

  const effectiveMaxAmount =
    maxTransferAmount !== undefined ? Math.max(0, maxTransferAmount) : currentBalance;

  const handleSubmit = async () => {
    if (!selectedAccount) {
      setError('Esta tienda aún no tiene cuentas configuradas para transferencias.');
      return;
    }
    const cleanDigits = amountText.replace(/[^0-9]/g, '');
    const numericAmount = Number(cleanDigits || 0);
    if (!numericAmount || numericAmount <= 0) {
      setError('Ingresa el valor del abono que transferiste.');
      return;
    }
    if (numericAmount > effectiveMaxAmount) {
      setError(
        effectiveMaxAmount < currentBalance
          ? `El abono no puede superar tu saldo disponible por abonar (${formatCOP(effectiveMaxAmount)}), descontando abonos pendientes por confirmar.`
          : `El abono no puede ser mayor a tu deuda actual (${formatCOP(effectiveMaxAmount)}).`,
      );
      return;
    }
    if (!receiptFile) {
      setError('Debes adjuntar el pantallazo del comprobante de transferencia.');
      return;
    }

    setLoading(true);
    setError(null);

    const res = await submitCustomerTransferPayment({
      storeId,
      customerId,
      customerName,
      amount: numericAmount,
      account: selectedAccount,
      file: receiptFile,
      notes,
    });

    setLoading(false);

    if (res.success) {
      showAlert({
        title: '¡Abono enviado!',
        message: `Tu abono por ${formatCOP(numericAmount)} fue enviado a ${storeName}. La tienda lo validará pronto.`,
        type: 'success',
      });
      onSuccess();
      onClose();
    } else {
      setError(res.error || 'No se pudo enviar el abono.');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !loading && onClose()}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={styles.iconCircle}>
                <Ionicons name="card-outline" size={20} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Abonar por transferencia</Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {storeName} · Saldo: {formatCOP(currentBalance)}
                  {effectiveMaxAmount < currentBalance
                    ? ` · Disp.: ${formatCOP(effectiveMaxAmount)}`
                    : ''}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => !loading && onClose()}
              style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={{ maxHeight: 460 }}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled">
            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Text style={styles.stepTitle}>1. Elige la cuenta y copia el número</Text>
            {paymentAccounts.length === 0 ? (
              <View style={styles.emptyAccountsBox}>
                <Text style={styles.emptyAccountsText}>
                  Esta tienda aún no ha registrado cuentas bancarias o billeteras. Comunícate con la tienda para realizar tu abono.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {paymentAccounts.map(acc => {
                  const isSelected = selectedAccount?.id === acc.id;
                  const isCopied = copiedId === acc.id;
                  return (
                    <TouchableOpacity
                      key={acc.id}
                      activeOpacity={0.8}
                      onPress={() => setSelectedAccountId(acc.id)}
                      style={[
                        styles.accountCard,
                        isSelected && styles.accountCardSelected,
                      ]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.accountBank}>
                          {acc.bank_name}
                          {acc.account_type ? ` · ${acc.account_type}` : ''}
                        </Text>
                        <Text selectable style={styles.accountNumber}>
                          {acc.account_number}
                        </Text>
                        {acc.holder_name ? (
                          <Text style={styles.accountHolder}>Titular: {acc.holder_name}</Text>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        onPress={() => handleCopyAccount(acc)}
                        style={[
                          styles.copyBtn,
                          isCopied && { backgroundColor: '#DCFCE7' },
                        ]}>
                        <Ionicons
                          name={isCopied ? 'checkmark-circle' : 'copy-outline'}
                          size={15}
                          color={isCopied ? '#15803D' : Colors.text}
                        />
                        <Text
                          style={[
                            styles.copyBtnText,
                            isCopied && { color: '#15803D' },
                          ]}>
                          {isCopied ? 'Copiado' : 'Copiar'}
                        </Text>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {paymentAccounts.length > 0 && (
              <>
                <View style={{ marginTop: 14 }}>
                  <View style={styles.amountHeaderRow}>
                    <Text style={styles.stepTitle}>2. Valor transferido *</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setAmountText(Math.round(effectiveMaxAmount).toLocaleString('es-CO'))
                      }>
                      <Text style={styles.payFullText}>
                        Pagar total ({formatCOP(effectiveMaxAmount)})
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.amountInputWrap}>
                    <Text style={styles.currencyPrefix}>$</Text>
                    <TextInput
                      value={amountText}
                      onChangeText={txt => {
                        const raw = txt.replace(/[^0-9]/g, '');
                        setAmountText(
                          raw ? Number(raw).toLocaleString('es-CO') : '',
                        );
                        if (error) setError(null);
                      }}
                      keyboardType="numeric"
                      placeholder="Ej: 20.000"
                      placeholderTextColor={Colors.textMuted}
                      editable={!loading}
                      style={styles.amountInput}
                    />
                  </View>
                </View>

                <View style={{ marginTop: 14 }}>
                  <Text style={styles.stepTitle}>
                    3. Adjuntar comprobante (pantallazo) *
                  </Text>
                  {receiptFile ? (
                    <View style={styles.previewCard}>
                      <Image
                        source={{ uri: receiptFile.uri }}
                        style={styles.previewImg}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.text }}>
                          Comprobante adjuntado
                        </Text>
                        <Text style={{ fontSize: 11.5, color: Colors.textSecondary, marginTop: 2 }}>
                          Se enviará comprimido y legible para validación.
                        </Text>
                        <TouchableOpacity
                          onPress={handlePickReceipt}
                          disabled={loading}
                          style={styles.changeImgBtn}>
                          <Text style={styles.changeImgText}>Cambiar imagen</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      onPress={handlePickReceipt}
                      disabled={loading}
                      style={styles.uploadBox}>
                      <Ionicons
                        name="cloud-upload-outline"
                        size={26}
                        color={Colors.primary}
                      />
                      <Text style={styles.uploadText}>
                        Subir pantallazo de la transferencia
                      </Text>
                      <Text style={styles.uploadSubtext}>
                        Se comprimirá automáticamente
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={{ marginTop: 12 }}>
                  <Text style={styles.optionalLabel}>
                    Nota opcional (ej: referencia o cuenta origen)
                  </Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Ej: Transferencia desde mi Nequi"
                    placeholderTextColor={Colors.textMuted}
                    editable={!loading}
                    style={styles.notesInput}
                  />
                </View>
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Button
              title="Cancelar"
              variant="secondary"
              disabled={loading}
              onPress={onClose}
              style={{ flex: 1 }}
            />
            {paymentAccounts.length > 0 && (
              <Button
                title={loading ? 'Enviando…' : 'Finalizar abono'}
                icon="check"
                disabled={loading}
                onPress={handleSubmit}
                style={{ flex: 1.3 }}
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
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
    maxHeight: '92%',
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
    backgroundColor: Colors.primaryLight,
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
  body: { padding: 18, paddingBottom: 24 },
  errorBox: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    marginBottom: 12,
  },
  errorText: { color: '#991B1B', fontSize: 12.5, fontWeight: '600' },
  stepTitle: { fontSize: 13, fontWeight: '800', color: Colors.text, marginBottom: 8 },
  emptyAccountsBox: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  emptyAccountsText: { color: '#92400E', fontSize: 12.5, fontWeight: '600' },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: '#F8FAFC',
  },
  accountCardSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#FFF7ED',
  },
  accountBank: { fontSize: 13.5, fontWeight: '800', color: Colors.text },
  accountNumber: { fontSize: 14, fontWeight: '700', color: Colors.primary, marginTop: 2 },
  accountHolder: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 1 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  copyBtnText: { fontSize: 12, fontWeight: '700', color: Colors.text },
  amountHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  payFullText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textSecondary,
    marginRight: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    padding: 0,
  },
  uploadBox: {
    paddingVertical: 18,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    gap: 4,
  },
  uploadText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  uploadSubtext: { fontSize: 11.5, color: Colors.textSecondary },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    backgroundColor: '#FFF7ED',
  },
  previewImg: { width: 64, height: 64, borderRadius: 10 },
  changeImgBtn: {
    alignSelf: 'flex-start',
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  changeImgText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  optionalLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 6,
  },
  notesInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: Colors.text,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
});
