import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../../lib/api';
import { Card, H1, Muted, Row, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const inr = (v: any) => {
  const n = Number(v);
  return isNaN(n) ? '—' : '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
};
const thisMonth = () => {
  const d = new Date(Date.now() + 5.5 * 3600e3);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const prevMonth = () => {
  const d = new Date(Date.now() + 5.5 * 3600e3);
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export default function Pay() {
  const [refreshing, setRefreshing] = useState(false);
  const [slip, setSlip] = useState<any>(null);
  const [month, setMonth] = useState(prevMonth());
  const [err, setErr] = useState('');

  const load = useCallback(async (m: string) => {
    setErr('');
    try {
      const data: any = await api(`/api/payroll/my-payslip?month=${m}`);
      setSlip(data?.payslip || data);
    } catch {
      setSlip(null);
      setErr('No payslip for this month.');
    }
  }, []);
  useFocusEffect(useCallback(() => { load(month); }, [load, month]));
  const onRefresh = async () => { setRefreshing(true); await load(month); setRefreshing(false); };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <H1>Payslips</H1>
        <Muted style={{ marginBottom: 16 }}>Your salary statements.</Muted>

        <View style={styles.monthRow}>
          {[prevMonth(), thisMonth()].map((m) => (
            <Text key={m} onPress={() => setMonth(m)} style={[styles.month, month === m && styles.monthActive]}>{m}</Text>
          ))}
        </View>

        {slip ? (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
              <Text style={styles.cardTitle}>{slip.month || month}</Text>
              <Pill label={slip.status || 'Generated'} color={THEME.success} />
            </View>
            <Row label="Gross" value={inr(slip.gross_salary ?? slip.gross ?? slip.result?.gross)} />
            <Row label="Deductions" value={inr(slip.total_deductions ?? slip.deductions)} />
            <Row label="Net pay" value={inr(slip.net_salary ?? slip.net_pay ?? slip.net ?? slip.result?.net)} />
            <Row label="Paid days" value={slip.present_days ?? slip.paid_days ?? '—'} />
          </Card>
        ) : (
          <Muted>{err || 'Select a month.'}</Muted>
        )}

        <Muted style={{ marginTop: 16, fontSize: 12 }}>
          For the full itemized payslip PDF, open the web portal.
        </Muted>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  cardTitle: { fontWeight: '800', color: THEME.text, fontSize: 15 },
  monthRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  month: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#EEF2F7', color: THEME.textMuted, fontWeight: '700', fontSize: 13, overflow: 'hidden' },
  monthActive: { backgroundColor: THEME.blue, color: '#fff' },
});
