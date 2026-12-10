import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Colors } from '../../theme';
import { FormatMoney, parseMoney } from '../../utils/format';
import {
  createCustomConcept,
  deleteCustomConcept,
  fetchCustomConcepts,
  getProductEmoji,
  updateCustomConcept,
  type CustomConceptItem,
} from '../../services/customConcepts';

export type { CustomConceptItem };

interface CustomConceptListModalProps {
  visible: boolean;
  storeId?: string | null;
  initialConcept?: string;
  onClose: () => void;
  onApply: (description: string, totalAmount: number) => void;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CustomConceptListModal({
  visible,
  storeId,
  initialConcept,
  onClose,
  onApply,
}: CustomConceptListModalProps) {
  const [items, setItems] = useState<CustomConceptItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setSearchQuery('');
    fetchCustomConcepts(storeId || undefined)
      .then(list => {
        if (!active) return;
        setItems(list);
        const tokens = new Set(
          (initialConcept || '')
            .split(',')
            .map(s => normalizeText(s))
            .filter(Boolean),
        );
        const preselected: Record<string, boolean> = {};
        for (const item of list) {
          if (tokens.has(normalizeText(item.name))) {
            preselected[item.id] = true;
          }
        }
        setSelectedIds(preselected);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    setFormOpen(false);
    setEditingId(null);
    setItemName('');
    setItemPrice('');
    return () => {
      active = false;
    };
  }, [visible, storeId, initialConcept]);

  const openAddForm = (prefillName = '') => {
    setEditingId(null);
    setItemName(prefillName);
    setItemPrice('');
    setErrorMsg(null);
    setFormOpen(true);
  };

  const openEditForm = (item: CustomConceptItem) => {
    setEditingId(item.id);
    setItemName(item.name);
    setItemPrice(item.price && item.price > 0 ? FormatMoney(String(item.price)) : '');
    setErrorMsg(null);
    setFormOpen(true);
  };

  const handleSaveItem = async () => {
    const cleanName = itemName.trim();
    if (!cleanName || saving) return;
    const numericPrice = parseMoney(itemPrice);
    const priceVal = numericPrice > 0 ? numericPrice : undefined;

    setSaving(true);
    setErrorMsg(null);
    try {
      if (editingId) {
        const updated = await updateCustomConcept(
          editingId,
          cleanName,
          priceVal,
          storeId || undefined,
        );
        setItems(prev => prev.map(it => (it.id === editingId ? updated : it)));
      } else {
        const created = await createCustomConcept(
          cleanName,
          priceVal,
          storeId || undefined,
        );
        setItems(prev => [...prev, created]);
        setSelectedIds(prev => ({ ...prev, [created.id]: true }));
      }
      setFormOpen(false);
      setEditingId(null);
      setItemName('');
      setItemPrice('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo guardar en tu cuenta de tienda.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteCustomConcept(id, storeId || undefined);
      setItems(prev => prev.filter(it => it.id !== id));
      setSelectedIds(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo eliminar el ítem.');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredItems = useMemo(() => {
    const q = normalizeText(searchQuery);
    if (!q) return items;
    return items.filter(it => normalizeText(it.name).includes(q));
  }, [items, searchQuery]);

  const similarMatches = useMemo(() => {
    if (!formOpen || editingId) return [];
    const q = normalizeText(itemName);
    if (!q) return [];
    return items
      .filter(it => {
        const n = normalizeText(it.name);
        return n.includes(q) || q.includes(n);
      })
      .slice(0, 4);
  }, [formOpen, editingId, itemName, items]);

  const exactDuplicate = useMemo(() => {
    if (!formOpen || editingId) return null;
    const q = normalizeText(itemName);
    if (!q) return null;
    return items.find(it => normalizeText(it.name) === q) || null;
  }, [formOpen, editingId, itemName, items]);

  const selectedItems = useMemo(
    () => items.filter(it => selectedIds[it.id]),
    [items, selectedIds],
  );

  const selectedSum = useMemo(
    () => selectedItems.reduce((sum, it) => sum + (Number(it.price) || 0), 0),
    [selectedItems],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="list-outline" size={20} color={Colors.primary} />
              <Text style={styles.title}>Lista personalizada</Text>
            </View>
            <View style={styles.headerRight}>
              {!formOpen && (
                <TouchableOpacity onPress={() => openAddForm()} style={styles.addBtn}>
                  <Ionicons name="add" size={16} color={Colors.primaryDark} />
                  <Text style={styles.addBtnText}>Agregar nuevo</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} hitSlop={8}>
                <Ionicons name="close" size={22} color={Colors.textMuted} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Form */}
          {formOpen && (
            <View style={styles.formBox}>
              <Text style={styles.formTitle}>
                {editingId ? 'Editar ítem' : 'Nuevo ítem personalizado'}
              </Text>
              <TextInput
                value={itemName}
                onChangeText={setItemName}
                placeholder="Nombre del producto o ítem *"
                placeholderTextColor={Colors.textMuted}
                style={[styles.formInput, exactDuplicate ? { borderColor: '#EF4444' } : null]}
              />
              {similarMatches.length > 0 && (
                <View
                  style={{
                    backgroundColor: exactDuplicate ? '#FEF2F2' : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: exactDuplicate ? '#FECACA' : Colors.primaryMid,
                    borderRadius: 10,
                    padding: 8,
                    gap: 6,
                  }}>
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: exactDuplicate ? '#B91C1C' : Colors.primaryDark,
                    }}>
                    {exactDuplicate
                      ? 'Ya existe un ítem con este nombre (edítalo para evitar duplicados):'
                      : 'Coincidencias ya registradas:'}
                  </Text>
                  {similarMatches.map(match => (
                    <View
                      key={match.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: '#F8FAFC',
                      }}>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{ fontSize: 12.5, fontWeight: '700', color: Colors.text }}
                          numberOfLines={1}>
                          {match.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                          {match.price && match.price > 0
                            ? FormatMoney(Math.round(match.price))
                            : 'Sin valor fijo'}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => {
                            setSelectedIds(prev => ({ ...prev, [match.id]: true }));
                            setFormOpen(false);
                            setEditingId(null);
                            setItemName('');
                            setItemPrice('');
                            setSearchQuery('');
                          }}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 3,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                            borderRadius: 8,
                            backgroundColor: Colors.primary,
                          }}>
                          <Ionicons name="add" size={13} color="#FFFFFF" />
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                            Agregar
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => openEditForm(match)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: Colors.primaryMid,
                            backgroundColor: Colors.primaryLight,
                          }}>
                          <Ionicons name="create-outline" size={13} color={Colors.primaryDark} />
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: Colors.primaryDark }}>
                            Editar
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
              <TextInput
                value={itemPrice}
                onChangeText={t => setItemPrice(FormatMoney(t))}
                keyboardType="numeric"
                placeholder="Valor opcional (ej. 5.000)"
                placeholderTextColor={Colors.textMuted}
                style={styles.formInput}
              />
              <View style={styles.formActions}>
                <TouchableOpacity onPress={() => setFormOpen(false)} style={styles.cancelBtn}>
                  <Text style={styles.cancelBtnText}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleSaveItem}
                  disabled={!itemName.trim() || saving || Boolean(exactDuplicate)}
                  style={[styles.saveBtn, (!itemName.trim() || saving || Boolean(exactDuplicate)) && { opacity: 0.5 }]}>
                  <Text style={styles.saveBtnText}>{saving ? 'Guardando...' : 'Guardar'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {errorMsg ? (
            <View style={{ marginHorizontal: 14, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' }}>
              <Text style={{ fontSize: 12, color: '#B91C1C', fontWeight: '600' }}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* Buscador de ítems (oculto mientras se crea/edita) */}
          {!formOpen && items.length > 0 && (
            <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  height: 40,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  borderWidth: 1.5,
                  borderColor: Colors.border,
                  backgroundColor: '#F8FAFC',
                }}>
                <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Buscar ítem en tu lista..."
                  placeholderTextColor={Colors.textMuted}
                  style={{ flex: 1, fontSize: 13.5, color: Colors.text, paddingVertical: 0 }}
                />
                {searchQuery ? (
                  <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          )}

          {/* Lista y footer (ocultos mientras se crea/edita) */}
          {!formOpen && (
            <>
              <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
            {loading ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptySubtitle}>Cargando lista de tu tienda...</Text>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Aún no tienes ítems guardados</Text>
                <Text style={styles.emptySubtitle}>
                  Toca "Agregar nuevo" para guardar tus productos frecuentes (con valor opcional).
                </Text>
              </View>
            ) : filteredItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>
                  No hay coincidencias para "{searchQuery.trim()}"
                </Text>
                <TouchableOpacity
                  onPress={() => openAddForm(searchQuery.trim())}
                  style={[styles.addBtn, { marginTop: 10 }]}>
                  <Ionicons name="add" size={16} color={Colors.primaryDark} />
                  <Text style={styles.addBtnText}>Crear "{searchQuery.trim()}"</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {filteredItems.map(item => {
                  const checked = Boolean(selectedIds[item.id]);
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => toggleSelect(item.id)}
                      style={[
                        {
                          width: '31.5%',
                          borderRadius: 12,
                          borderWidth: 1.5,
                          borderColor: checked ? Colors.primary : Colors.border,
                          backgroundColor: checked ? '#FFF7ED' : '#FFFFFF',
                          paddingHorizontal: 6,
                          paddingTop: 8,
                          paddingBottom: 10,
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        },
                      ]}>
                      {/* Fila superior: check + editar/eliminar */}
                      <View
                        style={{
                          width: '100%',
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: 6,
                        }}>
                        <View
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 9,
                            borderWidth: 1.5,
                            borderColor: checked ? Colors.primary : Colors.border,
                            backgroundColor: checked ? Colors.primary : '#FFFFFF',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                          {checked && <Ionicons name="checkmark" size={11} color="#FFFFFF" />}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <TouchableOpacity
                            onPress={() => openEditForm(item)}
                            hitSlop={6}
                            style={{ padding: 2 }}>
                            <Ionicons name="create-outline" size={14} color={Colors.textSecondary} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => handleDeleteItem(item.id)}
                            hitSlop={6}
                            style={{ padding: 2 }}>
                            <Ionicons name="trash-outline" size={14} color="#EF4444" />
                          </TouchableOpacity>
                        </View>
                      </View>

                      {/* Icono central por similitud de producto */}
                      <View
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 12,
                          backgroundColor: checked ? '#FFE4CC' : Colors.primaryLight,
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: 6,
                        }}>
                        <Text style={{ fontSize: 20 }}>{getProductEmoji(item.name)}</Text>
                      </View>

                      {/* Nombre y valor */}
                      <View style={{ width: '100%', alignItems: 'center' }}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: Colors.text,
                            textAlign: 'center',
                            lineHeight: 15,
                          }}
                          numberOfLines={2}>
                          {item.name}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: item.price && item.price > 0 ? '800' : '500',
                            color: item.price && item.price > 0 ? Colors.primaryDark : Colors.textMuted,
                            marginTop: 3,
                            textAlign: 'center',
                          }}
                          numberOfLines={1}>
                          {item.price && item.price > 0 ? FormatMoney(Math.round(item.price)) : 'Sin valor'}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <View>
              <Text style={styles.selectedCount}>
                {selectedItems.length} seleccionado{selectedItems.length === 1 ? '' : 's'}
              </Text>
              {selectedSum > 0 && (
                <Text style={styles.selectedSum}>Suma: {FormatMoney(Math.round(selectedSum))}</Text>
              )}
            </View>
            <TouchableOpacity
              disabled={selectedItems.length === 0}
              onPress={() => {
                const desc = selectedItems.map(i => i.name).join(', ');
                onApply(desc, selectedSum);
                onClose();
              }}
              style={[styles.applyBtn, selectedItems.length === 0 && { opacity: 0.45 }]}>
              <Text style={styles.applyBtnText}>Aplicar selección</Text>
            </TouchableOpacity>
          </View>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 44,
    paddingBottom: 20,
  },
  card: {
    width: '100%',
    maxWidth: 430,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: Colors.primaryLight,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  formBox: {
    padding: 14,
    backgroundColor: '#FFF7ED',
    borderBottomWidth: 1,
    borderBottomColor: Colors.primaryMid,
    gap: 10,
  },
  formTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  formInput: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 13.5,
    color: Colors.text,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelBtn: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  cancelBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  saveBtn: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: Colors.primary,
  },
  saveBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  listScroll: {
    maxHeight: 340,
  },
  listContent: {
    padding: 14,
    gap: 8,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 12,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: '#FFFFFF',
  },
  itemRowSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#FFF7ED',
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
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  itemPrice: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  selectedCount: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  selectedSum: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  applyBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: Colors.primary,
  },
  applyBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
