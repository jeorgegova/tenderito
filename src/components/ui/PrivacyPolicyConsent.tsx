import React, { useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Colors } from '../../theme';

export const PRIVACY_POLICY_URL = 'https://gogireservas.com/politicas';

interface PrivacyPolicyConsentProps {
  accepted: boolean;
  onToggle: (next: boolean) => void;
  error?: string;
}

export function PrivacyPolicyConsent({ accepted, onToggle, error }: PrivacyPolicyConsentProps) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <View style={styles.wrap}>
        <View style={styles.row}>
          <Pressable
            onPress={() => onToggle(!accepted)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: accepted }}
            style={[
              styles.checkbox,
              accepted && styles.checkboxChecked,
              !accepted && error ? styles.checkboxError : null,
            ]}>
            {accepted && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
          </Pressable>

          <Text style={styles.label}>
            Acepto las{' '}
            <Text style={styles.link} onPress={() => setModalOpen(true)}>
              Políticas de privacidad
            </Text>
          </Text>
        </View>
        {!!error && <Text style={styles.errorText}>{error}</Text>}
      </View>

      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setModalOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Ionicons name="shield-checkmark-outline" size={22} color={Colors.primary} />
                <Text style={styles.modalTitle}>Políticas de privacidad</Text>
              </View>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              <Text style={styles.sectionTitle}>¿Para qué usamos tus datos?</Text>
              <Text style={styles.sectionText}>
                Utilizamos tu información (nombre, documento, teléfono o correo) únicamente para
                administrar tus fiados y abonos, calcular tu historial de cumplimiento, enviar
                recordatorios y verificar tu identidad al recuperar tu contraseña.
              </Text>

              <Text style={[styles.sectionTitle, { marginTop: 12 }]}>¿Cómo los protegemos?</Text>
              <Text style={styles.sectionText}>
                Tus datos viajan y se almacenan cifrados bajo estándares de seguridad modernos.
                Nunca vendemos ni compartimos tu información personal con terceros con fines
                comerciales.
              </Text>

              <Pressable
                onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}
                style={styles.externalLinkBtn}>
                <Text style={styles.externalLinkText}>
                  Ver políticas completas en gogireservas.com/politicas
                </Text>
                <Ionicons name="open-outline" size={15} color={Colors.primary} />
              </Pressable>
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setModalOpen(false)}
                style={[styles.actionBtn, styles.closeBtn]}>
                <Text style={styles.closeBtnText}>Cerrar</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  onToggle(true);
                  setModalOpen(false);
                }}
                style={[styles.actionBtn, styles.acceptBtn]}>
                <Text style={styles.acceptBtnText}>Aceptar y continuar</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 4,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
  checkboxError: {
    borderColor: '#DC2626',
  },
  label: {
    flex: 1,
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  link: {
    color: Colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  errorText: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '82%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.text,
  },
  modalBody: {
    flexGrow: 0,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
  },
  sectionText: {
    fontSize: 13.5,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  externalLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 4,
  },
  externalLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  closeBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.text,
  },
  acceptBtn: {
    backgroundColor: Colors.primary,
  },
  acceptBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
