import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Stack } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, Muted } from '../components/ui';
import { THEME } from '../lib/config';

const BOARDS = [
  { key: 'global', label: 'Global', path: '/api/rewards/leaderboard/global' },
  { key: 'staff', label: 'Staff', path: '/api/rewards/leaderboard/staff' },
  { key: 'intern', label: 'Interns', path: '/api/rewards/leaderboard/intern' },
];

export default function Rewards() {
  const { user } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [board, setBoard] = useState('global');
  const [rows, setRows] = useState<any[]>([]);

  const load = useCallback(async (b: string) => {
    const [s, lb] = await Promise.all([
      api('/api/rewards/summary').catch(() => null),
      api(BOARDS.find((x) => x.key === b)!.path).catch(() => null),
    ]);
    if (s) setSummary(s);
    setRows((lb as any)?.leaderboard || (Array.isArray(lb) ? lb : []));
  }, []);
  useFocusEffect(useCallback(() => { load(board); }, [load, board]));
  const onRefresh = async () => { setRefreshing(true); await load(board); setRefreshing(false); };

  const medal = (i: number) => (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}`);

  return (
    <>
      <Stack.Screen options={{ title: 'Rewards' }} />
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Card>
          <View style={{ alignItems: 'center' }}>
            <Ionicons name="trophy" size={30} color={THEME.warning} />
            <Text style={styles.points}>{summary?.points ?? user?.reward_points ?? 0}</Text>
            <Muted>Your reward points</Muted>
          </View>
        </Card>

        <View style={styles.tabs}>
          {BOARDS.map((b) => (
            <Text key={b.key} onPress={() => setBoard(b.key)} style={[styles.tab, board === b.key && styles.tabActive]}>{b.label}</Text>
          ))}
        </View>

        {rows.length === 0 && <Muted>No leaderboard data.</Muted>}
        {rows.map((r, i) => {
          const me = r.id === user?.id;
          return (
            <View key={r.id || i} style={[styles.row, me && styles.rowMe]}>
              <Text style={styles.rank}>{medal(i)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, me && { color: THEME.blue }]}>{r.full_name}{me ? ' (you)' : ''}</Text>
                <Muted style={{ fontSize: 11 }}>{r.designation || r.role} · {r.completed_tasks ?? 0} tasks</Muted>
              </View>
              <Text style={styles.pts}>{r.reward_points ?? 0}</Text>
            </View>
          );
        })}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  points: { fontSize: 40, fontWeight: '900', color: THEME.text, marginTop: 6 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#EEF2F7', color: THEME.textMuted, fontWeight: '700', fontSize: 13, overflow: 'hidden' },
  tabActive: { backgroundColor: THEME.blue, color: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.card, borderRadius: 12, borderWidth: 1, borderColor: THEME.border, padding: 12, marginBottom: 8 },
  rowMe: { borderColor: THEME.blue, backgroundColor: '#EFF5FF' },
  rank: { width: 28, textAlign: 'center', fontSize: 16, fontWeight: '800', color: THEME.text },
  name: { fontWeight: '800', color: THEME.text, fontSize: 14 },
  pts: { fontWeight: '900', color: THEME.warning, fontSize: 16 },
});
