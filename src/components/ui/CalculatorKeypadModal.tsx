import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { Colors } from '../../theme';
import { FormatMoney } from '../../utils/format';

interface CalculatorKeypadModalProps {
  visible: boolean;
  initialAmount?: number;
  onClose: () => void;
  onApply: (amount: number) => void;
}

const OPS = new Set(['+', '-', '×', '÷']);

function evaluateExpression(expr: string): number {
  const cleaned = expr.replace(/×/g, '*').replace(/÷/g, '/').trim();
  if (!cleaned) return 0;

  const tokens: string[] = [];
  let numBuf = '';
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      numBuf += ch;
    } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      if (numBuf) {
        tokens.push(numBuf);
        numBuf = '';
      }
      if (tokens.length > 0 && !['+', '-', '*', '/'].includes(tokens[tokens.length - 1])) {
        tokens.push(ch);
      }
    }
  }
  if (numBuf) tokens.push(numBuf);

  while (tokens.length > 0 && ['+', '-', '*', '/'].includes(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  if (tokens.length === 0) return 0;

  const pass1: (number | string)[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === '*' || t === '/') {
      const prev = Number(pass1.pop() ?? 0);
      const next = Number(tokens[i + 1] ?? 0);
      if (t === '*') {
        pass1.push(prev * next);
      } else {
        pass1.push(next === 0 ? 0 : prev / next);
      }
      i += 2;
    } else if (t === '+' || t === '-') {
      pass1.push(t);
      i += 1;
    } else {
      pass1.push(Number(t) || 0);
      i += 1;
    }
  }

  let total = Number(pass1[0] ?? 0);
  for (let j = 1; j < pass1.length; j += 2) {
    const op = pass1[j];
    const val = Number(pass1[j + 1] ?? 0);
    if (op === '+') total += val;
    else if (op === '-') total -= val;
  }

  if (!Number.isFinite(total) || total < 0) return 0;
  return Math.round(total);
}

const KEYS: string[][] = [
  ['1', '2', '3', '÷'],
  ['4', '5', '6', '×'],
  ['7', '8', '9', '-'],
  ['.', '0', 'BACKSPACE', '+'],
];

export function CalculatorKeypadModal({
  visible,
  initialAmount = 0,
  onClose,
  onApply,
}: CalculatorKeypadModalProps) {
  const [expr, setExpr] = useState('');

  useEffect(() => {
    if (visible) {
      setExpr(initialAmount > 0 ? String(Math.round(initialAmount)) : '');
    }
  }, [visible, initialAmount]);

  const result = useMemo(() => evaluateExpression(expr), [expr]);

  const handlePress = (key: string) => {
    if (key === 'BACKSPACE') {
      setExpr(prev => prev.slice(0, -1));
      return;
    }
    if (OPS.has(key)) {
      setExpr(prev => {
        if (!prev) return '';
        const last = prev[prev.length - 1];
        if (OPS.has(last)) {
          return prev.slice(0, -1) + key;
        }
        if (last === '.') return prev.slice(0, -1) + key;
        return prev + key;
      });
      return;
    }
    if (key === '.') {
      setExpr(prev => {
        const parts = prev.split(/[+\-×÷]/);
        const currentNum = parts[parts.length - 1] || '';
        if (currentNum.includes('.')) return prev;
        return currentNum === '' ? prev + '0.' : prev + '.';
      });
      return;
    }
    setExpr(prev => (prev === '0' ? key : prev + key));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="calculator-outline" size={20} color={Colors.primary} />
              <Text style={styles.title}>Calculadora de monto</Text>
            </View>
            <View style={styles.headerRight}>
              <TouchableOpacity onPress={() => setExpr('')} style={styles.clearBtn}>
                <Text style={styles.clearBtnText}>Limpiar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} hitSlop={8}>
                <Ionicons name="close" size={22} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Display */}
          <View style={styles.display}>
            <Text style={styles.exprText} numberOfLines={1}>
              {expr || '0'}
            </Text>
            <Text style={styles.resultText}>{FormatMoney(Math.round(result))}</Text>
          </View>

          {/* Teclado 4x4 */}
          <View style={styles.grid}>
            {KEYS.map((row, rIdx) => (
              <View key={rIdx} style={styles.row}>
                {row.map(key => {
                  const isOp = OPS.has(key);
                  return (
                    <TouchableOpacity
                      key={key}
                      activeOpacity={0.7}
                      onPress={() => handlePress(key)}
                      style={[styles.keyBtn, isOp && styles.keyBtnOp]}>
                      {key === 'BACKSPACE' ? (
                        <Ionicons name="backspace-outline" size={22} color="#FFFFFF" />
                      ) : (
                        <Text style={[styles.keyText, isOp && styles.keyTextOp]}>{key}</Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>

          {/* Aplicar */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              onApply(result);
              onClose();
            }}
            style={styles.applyBtn}>
            <Text style={styles.applyBtnText}>Aplicar {FormatMoney(Math.round(result))}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheet: {
    backgroundColor: '#14171D',
    borderRadius: 24,
    padding: 18,
    gap: 14,
  },
  header: {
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
    color: '#FFFFFF',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  clearBtn: {
    backgroundColor: '#232833',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  clearBtnText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  display: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#262B36',
  },
  exprText: {
    flex: 1,
    fontSize: 16,
    color: '#94A3B8',
    fontWeight: '600',
  },
  resultText: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  grid: {
    backgroundColor: '#1E222B',
    borderRadius: 18,
    padding: 10,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  keyBtn: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    backgroundColor: '#252A35',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyBtnOp: {
    backgroundColor: '#2B313E',
  },
  keyText: {
    fontSize: 21,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  keyTextOp: {
    color: Colors.primary,
  },
  applyBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
