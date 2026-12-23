import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Colors } from '../../theme';
import { showAlert } from './AlertModal';
import {
  createExpenseCategory,
  updateExpenseCategory,
  deleteExpenseCategory,
} from '../../services/finances';
import type { ExpenseCategory } from '../../types';

export interface ExpenseCategoriesModalProps {
  visible: boolean;
  onClose: () => void;
  categories: ExpenseCategory[];
  onUpdated: () => void;
}

export function ExpenseCategoriesModal({
  visible,
  onClose,
  categories,
  onUpdated,
}: ExpenseCategoriesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setEditingId(null);
      setName('');
      setSaving(false);
    }
  }, [visible]);

  const handleSave = async () => {
    if (!name.trim()) {
      showAlert('Campo requerido', 'Ingresa el nombre de la categoría de gasto.');
      return;
    }
    setSaving(true);
    const res = editingId
      ? await updateExpenseCategory(editingId, name, null)
      : await createExpenseCategory(name, null);
    setSaving(false);

    if (!res.success) {
      showAlert('Error', res.error || 'No se pudo guardar la categoría.');
      return;
    }

    setEditingId(null);
    setName('');
    onUpdated();
  };

  const handleDelete = (cat: ExpenseCategory) => {
    showAlert({
      title: 'Eliminar categoría',
      message: `¿Seguro que deseas quitar "${cat.name}" de tus categorías de gasto? Los gastos ya registrados se conservarán.`,
      type: 'warning',
      buttons: [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            const res = await deleteExpenseCategory(cat.id);
            if (res.success) {
              if (editingId === cat.id) {
                setEditingId(null);
                setName('');
              }
              onUpdated();
            } else {
              showAlert('Error', res.error || 'No se pudo eliminar.');
            }
          },
        },
      ],
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={styles.iconCircle}>
                <Ionicons name="pricetag-outline" size={18} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Categorías de gastos</Text>
                <Text style={styles.subtitle}>Parametriza los conceptos de gasto</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.formBox}>
            <Text style={styles.formLabel}>
              {editingId ? 'Editar categoría de gasto' : 'Nueva categoría de gasto'}
            </Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Ej: Surtido, Arriendo, Luz..."
              placeholderTextColor={Colors.textMuted}
              editable={!saving}
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              {editingId ? (
                <TouchableOpacity
                  onPress={() => {
                    setEditingId(null);
                    setName('');
                  }}
                  style={styles.cancelBtn}>
                  <Text style={styles.cancelBtnText}>Cancelar</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={handleSave} disabled={saving} style={styles.saveBtn}>
                <Ionicons name="add-circle-outline" size={16} color="#FFFFFF" />
                <Text style={styles.saveBtnText}>
                  {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Agregar categoría'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={styles.listBody}>
            {categories.length === 0 ? (
              <Text style={styles.emptyText}>Aún no tienes categorías registradas.</Text>
            ) : (
              categories.map(cat => (
                <View key={cat.id} style={styles.catRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.catName}>{cat.name}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      setEditingId(cat.id);
                      setName(cat.name);
                    }}
                    style={[styles.actionBtn, { backgroundColor: '#E0F2FE' }]}>
                    <Ionicons name="pencil-outline" size={15} color="#0284C7" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDelete(cat)}
                    style={[styles.actionBtn, { backgroundColor: '#FEE2E2' }]}>
                    <Ionicons name="trash-outline" size={15} color={Colors.destructive} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.6)',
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
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15.5, fontWeight: '800', color: Colors.text },
  subtitle: { fontSize: 12, color: Colors.textSecondary },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formBox: {
    padding: 16,
    backgroundColor: '#FFF7ED',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 8,
  },
  formLabel: { fontSize: 12.5, fontWeight: '800', color: Colors.primary },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: Colors.text,
  },
  cancelBtn: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cancelBtnText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primary,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  saveBtnText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  listBody: { padding: 16, gap: 8, paddingBottom: 28 },
  emptyText: { textAlign: 'center', paddingVertical: 20, color: Colors.textSecondary, fontSize: 13 },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#F8FAFC',
  },
  catName: { fontSize: 13.5, fontWeight: '700', color: Colors.text },
  catDefault: { fontSize: 11.5, color: Colors.textSecondary, marginTop: 1 },
  actionBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
