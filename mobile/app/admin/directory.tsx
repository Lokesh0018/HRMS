import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TextInput, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../lib/api';
import { Muted, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const roleColor = (r: string) =>
  r === 'Admin' ? THEME.danger : r === 'HR' ? THEME.blue : r === 'Accountant' ? THEME.warning : THEME.textMuted;

export default function Directory() {
  const [all, setAll] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data: any = await api('/api/employees');
      setAll(data?.employees || data?.users || (Array.isArray(data) ? data : []));
    } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return all;
    return all.filter((e) =>
      [e.full_name, e.employee_id, e.email, e.designation, e.role]
        .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(t))
    );
  }, [all, q]);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={THEME.textMuted} />
        <TextInput
          style={styles.search} placeholder="Search name, ID, role…" placeholderTextColor={THEME.textMuted}
          value={q} onChangeText={setQ} autoCapitalize="none"
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(e, i) => String(e.id || e.employee_id || i)}
        contentContainerStyle={{ padding: 16, paddingTop: 4 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={<Muted style={{ padding: 20 }}>No employees found.</Muted>}
        renderItem={({ item }) => (
          <View style={styles.rowCard}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{String(item.full_name || '?').slice(0, 1).toUpperCase()}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.full_name}</Text>
              <Muted>{item.designation || item.email} · {item.employee_id}</Muted>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Pill label={item.role} color={roleColor(item.role)} />
              {item.status && item.status !== 'Active' ? <Muted style={{ fontSize: 11 }}>{item.status}</Muted> : null}
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.card, margin: 16, marginBottom: 4, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: THEME.border },
  search: { flex: 1, height: 46, fontSize: 14, color: THEME.text },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.card, borderRadius: 14, borderWidth: 1, borderColor: THEME.border, padding: 12, marginBottom: 10 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: THEME.navy, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800' },
  name: { fontWeight: '800', color: THEME.text, fontSize: 14 },
});
