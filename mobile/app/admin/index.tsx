import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Muted } from '../../components/ui';
import { THEME } from '../../lib/config';

export default function AdminHub() {
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [refreshing, setRefreshing] = useState(false);
  const [counts, setCounts] = useState({ leave: 0, att: 0, field: 0, alerts: 0 });

  const load = useCallback(async () => {
    const calls = [
      api('/api/requests/admin/active').catch(() => null),
      api('/api/requests/attendance/admin/active').catch(() => null),
      isAdmin ? api('/api/requests/field-visit/admin/active').catch(() => null) : Promise.resolve(null),
      api('/api/security/alerts').catch(() => null),
    ];
    const [lv, at, fv, al] = await Promise.all(calls);
    const len = (r: any, key = 'activeRequests') => (Array.isArray(r) ? r.length : r?.[key]?.length || 0);
    const openAlerts = (Array.isArray(al) ? al : al?.alerts || []).filter((a: any) => !(a.is_resolved || a.resolved)).length;
    setCounts({ leave: len(lv), att: len(at), field: len(fv), alerts: openAlerts });
  }, [isAdmin]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const pendingApprovals = counts.leave + counts.att + counts.field;

  return (
    <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <Tile
        icon="checkmark-done-circle" color={THEME.blue}
        title="Approvals" subtitle="Leave, attendance & field-visit requests"
        badge={pendingApprovals} onPress={() => router.push('/admin/approvals')}
      />
      <Tile
        icon="people" color={THEME.success}
        title="Employees" subtitle="Directory & details"
        onPress={() => router.push('/admin/directory')}
      />
      <Tile
        icon="briefcase" color={'#7C3AED'}
        title="Job applications" subtitle="Review & move candidates"
        onPress={() => router.push('/admin/applications')}
      />
      <Tile
        icon="trophy" color={THEME.warning}
        title="Performance points" subtitle="Award reward points"
        onPress={() => router.push('/admin/performance')}
      />
      <Tile
        icon="cash" color={THEME.success}
        title="Payroll" subtitle="View generated runs (read-only)"
        onPress={() => router.push('/admin/payroll')}
      />
      <Tile
        icon="shield-checkmark" color={THEME.danger}
        title="Security alerts" subtitle="Lockouts & device changes"
        badge={counts.alerts} onPress={() => router.push('/admin/alerts')}
      />
      <Muted style={{ marginTop: 16, fontSize: 12 }}>
        Payroll generation, onboarding and job-posting editing remain on the web portal.
      </Muted>
    </ScrollView>
  );
}

function Tile({ icon, color, title, subtitle, badge, onPress }: any) {
  return (
    <TouchableOpacity style={styles.tile} onPress={onPress} activeOpacity={0.85}>
      <View style={[styles.iconBox, { backgroundColor: color + '18' }]}>
        <Ionicons name={icon} size={24} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.tileTitle}>{title}</Text>
        <Text style={styles.tileSub}>{subtitle}</Text>
      </View>
      {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null}
      <Ionicons name="chevron-forward" size={18} color={THEME.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  tile: { flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.card, borderRadius: 16, borderWidth: 1, borderColor: THEME.border, padding: 16, marginBottom: 12, gap: 14 },
  iconBox: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: 15, fontWeight: '800', color: THEME.text },
  tileSub: { fontSize: 12, color: THEME.textMuted, marginTop: 2 },
  badge: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: THEME.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 },
  badgeText: { color: '#fff', fontWeight: '800', fontSize: 12 },
});
