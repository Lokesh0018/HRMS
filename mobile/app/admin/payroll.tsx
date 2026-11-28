import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../../lib/api';
import { Card, Muted, Pill, Row } from '../../components/ui';
import { THEME } from '../../lib/config';

const inr = (v: any) => {
  const n = Number(v);
  return isNaN(n) ? '—' : '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
};
const monthsBack = (n: number) => {
  const d = new Date(Date.now() + 5.5 * 3600e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export default function Payroll() {
  const [month, setMonth] = useState(monthsBack(1));
  const [run, setRun] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async (m: string) => {
    setMsg('');
    try {
      const data: any = await api(`/api/payroll/runs/${m}`);
      setRun(data?.run || null);
      setItems(data?.items || []);
      if (!data?.run) setMsg('No payroll generated for this month yet.');
    } catch {
      setRun(null); setItems([]); setMsg('No payroll for this month.');
    }
  }, []);
  useFocusEffect(useCallback(() => { load(month); }, [load, month]));
  const onRefresh = async () => { setRefreshing(true); await load(month); setRefreshing(false); };

  const total = items.reduce((s, it) => s + Number(it.net ?? it.net_pay ?? it.result?.net ?? 0), 0);

  return (
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <View style={styles.tabs}>
        {[monthsBack(2), monthsBack(1), monthsBack(0)].map((m) => (
          <Text key={m} onPress={() => setMonth(m)} style={[styles.tab, month === m && styles.tabActive]}>{m}</Text>
        ))}
      </View>

      {run ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.title}>{month}</Text>
            <Pill label={run.status || 'Generated'} color={THEME.success} />
          </View>
          <Row label="Employees" value={items.length} />
          <Row label="Total net" value={inr(total)} />
        </Card>
      ) : <Muted>{msg}</Muted>}

      {items.map((it, i) => (
        <Card key={it.user_id || it.id || i} style={{ marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{it.employee?.full_name || it.full_name || 'Employee'}</Text>
              <Muted style={{ fontSize: 12 }}>{it.employee?.employee_id || it.employee_id || ''}</Muted>
            </View>
            <Text style={styles.net}>{inr(it.net ?? it.net_pay ?? it.result?.net)}</Text>
          </View>
        </Card>
      ))}

      <Muted style={{ marginTop: 14, fontSize: 12 }}>
        View-only. Generate or edit payroll on the web portal.
      </Muted>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#EEF2F7', color: THEME.textMuted, fontWeight: '700', fontSize: 13, overflow: 'hidden' },
  tabActive: { backgroundColor: THEME.blue, color: '#fff' },
  title: { fontWeight: '800', color: THEME.text, fontSize: 15 },
  name: { fontWeight: '700', color: THEME.text, fontSize: 14 },
  net: { fontWeight: '800', color: THEME.text, fontSize: 15 },
});
