import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../../lib/api';
import { Card, Muted, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const STATUSES = ['New', 'Shortlisted', 'Hired', 'Rejected'];
const statusColor = (s: string) =>
  s === 'Hired' ? THEME.success : s === 'Rejected' ? THEME.danger : s === 'Shortlisted' ? THEME.blue : THEME.warning;

export default function Applications() {
  const [list, setList] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data: any = await api('/api/careers/applications');
      setList(data?.allApplications || data?.applications || []);
    } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const setStatus = (id: string, status: string) => {
    Alert.alert(`Mark as ${status}?`, 'The referrer (if any) will be notified.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status, style: status === 'Rejected' ? 'destructive' : 'default',
        onPress: async () => {
          setActing(id);
          try { await api(`/api/careers/applications/${id}/status`, { method: 'PUT', body: { status } }); await load(); }
          catch (e) { Alert.alert('Could not update', e instanceof ApiError ? e.message : 'Try again.'); }
          finally { setActing(null); }
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      {list.length === 0 && <Muted>No applications yet.</Muted>}
      {list.map((a, i) => (
        <Card key={a.id || i} style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.name}>{a.candidate_name || a.candidateName}</Text>
            <Pill label={a.status || 'New'} color={statusColor(a.status)} />
          </View>
          <Muted style={{ marginTop: 2 }}>{a.title || a.job_title || 'Position'}{a.referred_by_name ? ` · referred by ${a.referred_by_name}` : ''}</Muted>
          {!!a.email && <Muted style={{ marginTop: 2, fontSize: 12 }}>{a.email}{a.phone ? ` · ${a.phone}` : ''}</Muted>}
          {acting === a.id ? (
            <ActivityIndicator color={THEME.blue} style={{ marginTop: 10 }} />
          ) : (
            <View style={styles.chips}>
              {STATUSES.filter((s) => s !== a.status).map((s) => (
                <Text key={s} onPress={() => setStatus(a.id, s)} style={[styles.chip, { color: statusColor(s), borderColor: statusColor(s) }]}>{s}</Text>
              ))}
            </View>
          )}
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  name: { fontWeight: '800', color: THEME.text, fontSize: 15, flex: 1, marginRight: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1.5, fontWeight: '800', fontSize: 12, overflow: 'hidden' },
});
