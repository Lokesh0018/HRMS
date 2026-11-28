import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../../lib/api';
import { Card, Muted, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

export default function Alerts() {
  const [list, setList] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data: any = await api('/api/security/alerts');
      setList(Array.isArray(data) ? data : data?.alerts || []);
    } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const resolve = (id: string) => {
    Alert.alert('Resolve alert?', 'Mark this security alert as resolved.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Resolve', onPress: async () => {
          setActing(id);
          try { await api(`/api/security/resolve/${id}`, { method: 'POST', body: {} }); await load(); }
          catch (e) { Alert.alert('Could not resolve', e instanceof ApiError ? e.message : 'Try again.'); }
          finally { setActing(null); }
        },
      },
    ]);
  };

  const open = list.filter((a) => !(a.is_resolved || a.resolved));
  const resolved = list.filter((a) => a.is_resolved || a.resolved);

  const Item = ({ a, showResolve }: { a: any; showResolve: boolean }) => (
    <Card style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={styles.type}>{(a.event_type || a.type || 'Alert').replace(/_/g, ' ')}</Text>
        <Pill label={showResolve ? 'Open' : 'Resolved'} color={showResolve ? THEME.danger : THEME.success} />
      </View>
      {!!(a.full_name || a.user_name) && <Muted style={{ marginTop: 4 }}>{a.full_name || a.user_name}</Muted>}
      {!!a.reason && <Muted style={{ marginTop: 2 }}>{a.reason}</Muted>}
      {!!a.created_at && <Muted style={{ marginTop: 2, fontSize: 11 }}>{String(a.created_at).replace('T', ' ').slice(0, 16)}</Muted>}
      {showResolve && (
        acting === a.id ? <ActivityIndicator color={THEME.blue} style={{ marginTop: 10 }} />
          : <Text style={styles.resolveBtn} onPress={() => resolve(a.id)}>Mark resolved</Text>
      )}
    </Card>
  );

  return (
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <Text style={styles.h}>Open ({open.length})</Text>
      {open.length === 0 && <Muted style={{ marginBottom: 14 }}>No open alerts. 🎉</Muted>}
      {open.map((a, i) => <Item key={a.id || i} a={a} showResolve />)}
      {resolved.length > 0 && <Text style={[styles.h, { marginTop: 10 }]}>Resolved</Text>}
      {resolved.slice(0, 20).map((a, i) => <Item key={a.id || `r${i}`} a={a} showResolve={false} />)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  h: { fontSize: 16, fontWeight: '800', color: THEME.text, marginBottom: 10 },
  type: { fontWeight: '800', color: THEME.text, textTransform: 'capitalize', flex: 1, marginRight: 8 },
  resolveBtn: { marginTop: 12, alignSelf: 'flex-start', backgroundColor: THEME.blue, color: '#fff', fontWeight: '800', fontSize: 13, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 10, overflow: 'hidden' },
});
