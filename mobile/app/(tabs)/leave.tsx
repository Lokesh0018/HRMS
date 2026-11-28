import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TextInput, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../../lib/api';
import { Card, H1, Muted, Button, Row, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const statusColor = (s: string) =>
  s === 'Approved' ? THEME.success : s === 'Rejected' ? THEME.danger : THEME.warning;

export default function Leave() {
  const [refreshing, setRefreshing] = useState(false);
  const [balance, setBalance] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [reason, setReason] = useState('');
  const [fromDate, setFrom] = useState('');
  const [toDate, setTo] = useState('');
  const [type, setType] = useState('Regular');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [b, m] = await Promise.allSettled([api('/api/requests/leave/balance'), api('/api/requests/my')]);
    if (b.status === 'fulfilled') setBalance((b.value as any)?.summary || b.value);
    if (m.status === 'fulfilled') {
      const v: any = m.value;
      setList(v.leaves || v.leaveRequests || v.requests || (Array.isArray(v) ? v : []));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const apply = async () => {
    if (reason.trim().length < 10 || !fromDate || !toDate) {
      Alert.alert('Incomplete', 'Enter dates (YYYY-MM-DD) and a reason of at least 10 characters.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/requests/leave', { method: 'POST', body: { reason: reason.trim(), fromDate, toDate, leaveType: type, type } });
      setReason(''); setFrom(''); setTo('');
      Alert.alert('Submitted', 'Your leave request has been sent for approval.');
      await load();
    } catch (e) {
      Alert.alert('Could not submit', e instanceof ApiError ? e.message : 'Try again.');
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <H1>Leave</H1>
        <Muted style={{ marginBottom: 16 }}>Apply for leave and track approvals.</Muted>

        <Card>
          <Text style={styles.cardTitle}>Balance</Text>
          <Row label="Available" value={balance?.available ?? '—'} />
          <Row label="This month" value={balance?.currentMonthAllocation ?? '—'} />
          <Row label="Carried forward" value={balance?.carriedForward ?? '—'} />
          <Row label="Used (paid)" value={balance?.paidUsed ?? '—'} />
        </Card>

        <Card>
          <Text style={styles.cardTitle}>Apply for leave</Text>
          <View style={styles.typeRow}>
            {['Regular', 'Emergency', 'Unpaid'].map((t) => (
              <Text key={t} onPress={() => setType(t)} style={[styles.type, type === t && styles.typeActive]}>{t}</Text>
            ))}
          </View>
          <TextInput style={styles.input} placeholder="From (YYYY-MM-DD)" placeholderTextColor={THEME.textMuted} value={fromDate} onChangeText={setFrom} autoCapitalize="none" />
          <TextInput style={styles.input} placeholder="To (YYYY-MM-DD)" placeholderTextColor={THEME.textMuted} value={toDate} onChangeText={setTo} autoCapitalize="none" />
          <TextInput style={[styles.input, { height: 80 }]} placeholder="Reason" placeholderTextColor={THEME.textMuted} value={reason} onChangeText={setReason} multiline />
          <Button title="Submit request" onPress={apply} loading={busy} style={{ marginTop: 6 }} />
        </Card>

        <Text style={[styles.cardTitle, { marginBottom: 8 }]}>My requests</Text>
        {list.length === 0 && <Muted>No leave requests yet.</Muted>}
        {list.map((r, i) => (
          <Card key={r.id || i} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: THEME.text }}>{r.from_date || r.fromDate} → {r.to_date || r.toDate}</Text>
              <Pill label={r.status} color={statusColor(r.status)} />
            </View>
            <Muted style={{ marginTop: 4 }}>{r.leave_type || r.type || 'Leave'} · {r.reason}</Muted>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  cardTitle: { fontWeight: '800', color: THEME.text, fontSize: 15, marginBottom: 10 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border, borderRadius: 10, paddingHorizontal: 12, height: 46, fontSize: 14, color: THEME.text, marginBottom: 10 },
  typeRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  type: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#EEF2F7', color: THEME.textMuted, fontWeight: '700', fontSize: 12, overflow: 'hidden' },
  typeActive: { backgroundColor: THEME.blue, color: '#fff' },
});
