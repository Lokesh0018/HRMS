import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { Card, H1, Muted, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

export default function Home() {
  const { user } = useAuth();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [today, setToday] = useState<any>(null);
  const [balance, setBalance] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);

  const load = useCallback(async () => {
    const [t, b, tk] = await Promise.allSettled([
      api('/api/attendance/today'),
      api('/api/requests/leave/balance'),
      api('/api/tasks/my'),
    ]);
    if (t.status === 'fulfilled') setToday(t.value);
    if (b.status === 'fulfilled') setBalance((b.value as any)?.summary || b.value);
    if (tk.status === 'fulfilled') {
      const arr = Array.isArray(tk.value) ? tk.value : (tk.value as any)?.tasks || [];
      setTasks(arr);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const isAdminHr = user?.role === 'Admin' || user?.role === 'HR';
  const name = (user?.full_name || user?.fullName || 'there').split(' ')[0];
  const checkedIn = today?.checkInTime || today?.check_in_time;
  const checkedOut = today?.checkOutTime || today?.check_out_time;
  const openTasks = tasks.filter((t) => !['Approved', 'Completed'].includes(t.status)).length;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.header}>
          <View>
            <Muted>Welcome back</Muted>
            <H1>{name} 👋</H1>
            <Pill label={user?.role || ''} />
          </View>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
          </View>
        </View>

        <Card>
          <Text style={styles.cardTitle}>Today's attendance</Text>
          <View style={styles.statusRow}>
            <Ionicons
              name={checkedOut ? 'checkmark-done-circle' : checkedIn ? 'time' : 'ellipse-outline'}
              size={22}
              color={checkedOut ? THEME.success : checkedIn ? THEME.warning : THEME.textMuted}
            />
            <Text style={styles.statusText}>
              {checkedOut ? 'Completed for today' : checkedIn ? `Checked in at ${fmtTime(checkedIn)}` : 'Not checked in yet'}
            </Text>
          </View>
          <TouchableOpacity style={styles.action} onPress={() => router.push('/(tabs)/attendance')}>
            <Text style={styles.actionText}>{checkedIn && !checkedOut ? 'Punch out' : 'Go to attendance'}</Text>
            <Ionicons name="arrow-forward" size={16} color={THEME.blue} />
          </TouchableOpacity>
        </Card>

        <View style={styles.statRow}>
          <StatCard icon="calendar" label="Leave balance" value={balance?.available ?? '—'} onPress={() => router.push('/(tabs)/leave')} />
          <StatCard icon="checkbox" label="Open tasks" value={openTasks} onPress={() => router.push('/(tabs)/tasks')} />
        </View>
        <View style={styles.statRow}>
          <StatCard icon="trophy" label="Reward points" value={user?.reward_points ?? 0} onPress={() => router.push('/(tabs)/profile')} />
          <StatCard icon="cash" label="Payslips" value="View" onPress={() => router.push('/(tabs)/pay')} />
        </View>

        {isAdminHr && (
          <TouchableOpacity style={styles.adminBtn} onPress={() => router.push('/admin')} activeOpacity={0.85}>
            <Ionicons name="shield-checkmark" size={22} color="#fff" />
            <Text style={styles.adminText}>Admin tools</Text>
            <Ionicons name="arrow-forward" size={18} color="#fff" />
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ icon, label, value, onPress }: { icon: any; label: string; value: any; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.stat} onPress={onPress} activeOpacity={0.8}>
      <Ionicons name={icon} size={20} color={THEME.blue} />
      <Text style={styles.statValue}>{String(value)}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function fmtTime(v: string) {
  try { return new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }); }
  catch { return v; }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: THEME.navy, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 18 },
  cardTitle: { fontWeight: '800', color: THEME.text, fontSize: 15, marginBottom: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { color: THEME.text, fontSize: 14, fontWeight: '600' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.border },
  actionText: { color: THEME.blue, fontWeight: '700', fontSize: 14 },
  statRow: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, backgroundColor: THEME.card, borderRadius: 16, borderWidth: 1, borderColor: THEME.border, padding: 16, marginBottom: 12 },
  statValue: { fontSize: 22, fontWeight: '800', color: THEME.text, marginTop: 8 },
  statLabel: { fontSize: 12, color: THEME.textMuted, marginTop: 2 },
  adminBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.navy, borderRadius: 16, padding: 16, marginTop: 2 },
  adminText: { color: '#fff', fontWeight: '800', fontSize: 15, flex: 1 },
});
