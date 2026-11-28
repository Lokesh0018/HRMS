import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Card, Muted, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

type Kind = 'leave' | 'attendance' | 'field';

export default function Approvals() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [refreshing, setRefreshing] = useState(false);
  const [leave, setLeave] = useState<any[]>([]);
  const [att, setAtt] = useState<any[]>([]);
  const [field, setField] = useState<any[]>([]);
  const [acting, setActing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [lv, at, fv] = await Promise.all([
      api('/api/requests/admin/active').catch(() => null),
      api('/api/requests/attendance/admin/active').catch(() => null),
      isAdmin ? api('/api/requests/field-visit/admin/active').catch(() => null) : Promise.resolve(null),
    ]);
    setLeave((lv as any)?.activeRequests || []);
    setAtt((at as any)?.activeRequests || []);
    setField((fv as any)?.activeRequests || []);
  }, [isAdmin]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const decide = (kind: Kind, id: string, status: 'Approved' | 'Rejected') => {
    const path =
      kind === 'leave' ? `/api/requests/leave/${id}/decision`
        : kind === 'attendance' ? `/api/requests/attendance/${id}/decision`
          : `/api/requests/field-visit/${id}/decision`;
    const body = kind === 'leave' ? { status, hrRemark: '' } : { status, adminRemarks: '' };
    Alert.alert(`${status} request?`, 'This decision will notify the employee.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status, style: status === 'Rejected' ? 'destructive' : 'default',
        onPress: async () => {
          setActing(`${kind}:${id}`);
          try {
            await api(path, { method: 'PUT', body });
            await load();
          } catch (e) {
            Alert.alert('Could not update', e instanceof ApiError ? e.message : 'Try again.');
          } finally { setActing(null); }
        },
      },
    ]);
  };

  const Section = ({ title, kind, items, render }: { title: string; kind: Kind; items: any[]; render: (r: any) => React.ReactNode }) => (
    <>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Pill label={String(items.length)} color={items.length ? THEME.blue : THEME.textMuted} />
      </View>
      {items.length === 0 && <Muted style={{ marginBottom: 14 }}>Nothing pending.</Muted>}
      {items.map((r, i) => (
        <Card key={r.id || i} style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.emp}>{r.employee_name || r.full_name || 'Employee'}</Text>
            <Muted>{r.employee_id || ''}</Muted>
          </View>
          {render(r)}
          <View style={styles.actions}>
            {acting === `${kind}:${r.id}` ? (
              <ActivityIndicator color={THEME.blue} />
            ) : (
              <>
                <Text style={[styles.btn, styles.reject]} onPress={() => decide(kind, r.id, 'Rejected')}>Reject</Text>
                <Text style={[styles.btn, styles.approve]} onPress={() => decide(kind, r.id, 'Approved')}>Approve</Text>
              </>
            )}
          </View>
        </Card>
      ))}
    </>
  );

  return (
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <Section title="Leave requests" kind="leave" items={leave} render={(r) => (
        <Muted style={{ marginTop: 4 }}>{(r.from_date || r.fromDate)} → {(r.to_date || r.toDate)} · {r.leave_type || r.type || 'Leave'}{r.reason ? ` · ${r.reason}` : ''}</Muted>
      )} />
      <Section title="Attendance requests" kind="attendance" items={att} render={(r) => (
        <Muted style={{ marginTop: 4 }}>{r.type || 'Attendance'} · {(r.date || '').slice(0, 10)}{r.reason ? ` · ${r.reason}` : ''}</Muted>
      )} />
      {isAdmin && (
        <Section title="Field-visit requests" kind="field" items={field} render={(r) => (
          <Muted style={{ marginTop: 4 }}>{r.client_name || r.clientName || 'Client'}{r.reason ? ` · ${r.reason}` : ''}</Muted>
        )} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: THEME.text },
  emp: { fontWeight: '800', color: THEME.text },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 },
  btn: { paddingVertical: 8, paddingHorizontal: 18, borderRadius: 10, fontWeight: '800', fontSize: 13, overflow: 'hidden' },
  approve: { backgroundColor: THEME.success, color: '#fff' },
  reject: { backgroundColor: '#FEE2E2', color: THEME.danger },
});
