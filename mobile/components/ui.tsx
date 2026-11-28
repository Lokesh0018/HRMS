import React from 'react';
import {
  View, Text, TouchableOpacity, ActivityIndicator, StyleSheet,
  ViewStyle, TextStyle, StyleProp,
} from 'react-native';
import { THEME } from '../lib/config';

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title, onPress, loading, disabled, variant = 'primary', style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'outline' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const bg = variant === 'primary' ? THEME.blue : variant === 'danger' ? THEME.danger : 'transparent';
  const fg = variant === 'outline' ? THEME.blue : '#fff';
  const isDisabled = disabled || loading;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={isDisabled}
      style={[
        styles.btn,
        { backgroundColor: bg, opacity: isDisabled ? 0.6 : 1 },
        variant === 'outline' && { borderWidth: 1.5, borderColor: THEME.blue },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.btnText, { color: fg }]}>{title}</Text>}
    </TouchableOpacity>
  );
}

export function Pill({ label, color = THEME.blue }: { label: string; color?: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: color + '22' }]}>
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value ?? '—'}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={THEME.blue} />
    </View>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return <Text style={styles.error}>{children}</Text>;
}

export function H1({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.h1, style]}>{children}</Text>;
}
export function Muted({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.card, borderRadius: 16, padding: 16,
    borderWidth: 1, borderColor: THEME.border, marginBottom: 14,
  },
  btn: { height: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { fontSize: 15, fontWeight: '700' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: THEME.border },
  rowLabel: { color: THEME.textMuted, fontSize: 13 },
  rowValue: { color: THEME.text, fontSize: 13, fontWeight: '600', maxWidth: '60%', textAlign: 'right' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  error: { color: THEME.danger, fontSize: 13, marginTop: 6 },
  h1: { fontSize: 24, fontWeight: '800', color: THEME.text },
  muted: { color: THEME.textMuted, fontSize: 13 },
});
